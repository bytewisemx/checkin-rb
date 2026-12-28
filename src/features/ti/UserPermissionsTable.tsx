import { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Plus,
  X,
  Check,
  Sliders,
  Users,
  Pencil,
  ShieldCheck,
} from 'lucide-react';
import { useCheckinStore, type ManagedUserPermissionEntry } from '../../store/useCheckinStore';
import { useRayonerStore } from '../../store/useRayonerStore';
import { useTeamStore } from '../../store/useTeamStore';
import { syncUserMultiTeamAssignment } from '../../services/teamService';
import {
  resolveFixedDemoId,
  buildCleanDisplayName,
  updateUserHourlyCostInFirestore,
} from '../../services/userService';
import { logSystemMovement } from '../../services/auditLogger';
import type { Team } from '../../types/team';
import { UserAvatar } from '../../components/common/UserAvatar';
import {
  normalizeRole,
  getRoleDisplayName,
  getDefaultPermissionsForRole,
  getEffectivePermissions,
  canEditHourlyCost,
  type CanonicalRole,
  type UserGranularPermissions,
} from '../../services/rbac';

export interface UserPermissionsTableProps {
  onNewUser?: () => void;
  onDirectCreateUser?: () => void;
  onCreateTeam?: () => void;
  onEditTeam?: (team: Team) => void;
}

/**
 * Resuelve la lista completa de equipos asignados a un usuario cruzando `teamIds`,
 * `assignedTeams`, `teamId`, `memberIds` y nombre de equipo contra `teamsList`.
 */
export function getResolvedUserTeams(
  user: {
    id?: string;
    role?: string;
    teamId?: string | null;
    teamIds?: string[];
    teamName?: string | null;
    team?: string | null;
    assignedTeams?: string[];
  },
  teamsList: Team[]
): Team[] {
  const normRole = normalizeRole(user.role);
  if (normRole === 'TI') return [];

  const matched = new Map<string, Team>();

  const tryMatch = (ref?: string | null) => {
    const clean = (ref || '').trim();
    if (
      !clean ||
      clean === 'Sin equipo asignado' ||
      clean === 'Sin equipo' ||
      clean === 'Sin equipo disponible'
    ) {
      return;
    }
    const found = teamsList.find(
      (t) =>
        t.id === clean ||
        t.code.toLowerCase() === clean.toLowerCase() ||
        t.name.toLowerCase() === clean.toLowerCase()
    );
    if (found) matched.set(found.id, found);
  };

  if (Array.isArray(user.teamIds)) user.teamIds.forEach(tryMatch);
  if (Array.isArray(user.assignedTeams)) user.assignedTeams.forEach(tryMatch);
  tryMatch(user.teamId);
  tryMatch(user.teamName);
  tryMatch(user.team);

  if (user.id && matched.size === 0) {
    teamsList.forEach((t) => {
      if (
        (Array.isArray(t.memberIds) && t.memberIds.includes(user.id!)) ||
        t.leaderId === user.id ||
        t.supervisorId === user.id ||
        t.gerenteId === user.id
      ) {
        matched.set(t.id, t);
      }
    });
  }

  return Array.from(matched.values());
}

/**
 * Helper para resolver el nombre actualizado del equipo principal (o lista separada por coma).
 */
export const getResolvedTeamName = (
  user: {
    id?: string;
    role?: string;
    teamId?: string | null;
    teamIds?: string[];
    teamName?: string | null;
    team?: string | null;
    assignedTeams?: string[];
  },
  teamsList: Team[]
): string => {
  const normRole = (user.role || '').toLowerCase();
  if (normRole === 'ti' || normRole === 'root') {
    return `Acceso Global · ${teamsList.filter((t) => t.status !== 'inactive').length} equipos`;
  }

  const resolvedTeams = getResolvedUserTeams(user, teamsList);
  if (resolvedTeams.length > 0) {
    return resolvedTeams.map((t) => t.name).join(', ');
  }

  const rawName = (user.teamName || user.team || '').trim();
  if (
    rawName &&
    rawName !== 'Sin equipo asignado' &&
    rawName !== 'Sin equipo' &&
    rawName !== 'Sin equipo disponible'
  ) {
    return rawName;
  }

  return 'Sin equipo asignado';
};

export const GRANULAR_PERMISSION_DEFINITIONS: Array<{
  key: keyof UserGranularPermissions;
  label: string;
  category: 'operativo' | 'gestion' | 'ejecutivo';
  description: string;
}> = [
  {
    key: 'canCheckIn',
    label: 'Check-in y Cronómetro',
    category: 'operativo',
    description: 'Permite registrar entradas, salidas y cronometrar jornadas.',
  },
  {
    key: 'canAccessMyTasks',
    label: 'Tablero Mis Tareas',
    category: 'operativo',
    description: 'Permite acceder al módulo personal Mis Tareas para ejecutar y supervisar actividades asignadas.',
  },
  {
    key: 'canCreateTasks',
    label: 'Crear Tareas en Proyecto',
    category: 'operativo',
    description: 'Crear nuevas tareas dentro de proyectos asignados.',
  },
  {
    key: 'canAdjustTeamTimes',
    label: 'Supervisar y Ajustar Horas',
    category: 'gestion',
    description: 'Supervisar cronómetros y ajustar registros de tiempo de su equipo.',
  },
  {
    key: 'canManageClientsAndProjects',
    label: 'Clientes y Proyectos',
    category: 'gestion',
    description: 'Creación y configuración de clientes, empresas y servicios.',
  },
  {
    key: 'canAssignProjectMembers',
    label: 'Asignar Personal a Proyectos',
    category: 'gestion',
    description: 'Vincular y desvincular colaboradores de los proyectos.',
  },
  {
    key: 'canViewFinancials',
    label: 'Costos y Presupuestos',
    category: 'gestion',
    description: 'Visualizar finanzas, tarifas por hora y costos acumulados.',
  },
  {
    key: 'canExportReports',
    label: 'Descargar Informes (Excel/PDF)',
    category: 'gestion',
    description: 'Exportar Kardex laboral, sábana y reportes ejecutivos.',
  },
  {
    key: 'canInviteUsers',
    label: 'Emitir Invitaciones',
    category: 'gestion',
    description: 'Generar solicitudes o enlaces de invitación a nuevos usuarios.',
  },
  {
    key: 'canAdjustAttendanceRH',
    label: 'Ajuste de Asistencias e Incidencias',
    category: 'ejecutivo',
    description: 'Modificar retardos, justificar faltas y ajustar checadas RH.',
  },
  {
    key: 'canViewExecutiveAuditLogs',
    label: 'Bitácora de Auditoría Ejecutiva',
    category: 'ejecutivo',
    description: 'Ver historial de movimientos, descargas de reportes y presupuestos.',
  },
  {
    key: 'canManageSystemRBAC',
    label: 'Consola Central TI (Root)',
    category: 'ejecutivo',
    description: 'Administración total de roles, equipos y políticas de acceso.',
  },
];

function getRolePillClass(role: CanonicalRole): string {
  switch (role) {
    case 'TI':
      return 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300';
    case 'Socio':
      return 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300';
    case 'Gerente':
      return 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200';
    case 'Supervisor':
      return 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300';
    case 'RH':
      return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
    default:
      return 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';
  }
}

export function UserPermissionsTable({
  onDirectCreateUser,
  onCreateTeam,
  onEditTeam,
}: UserPermissionsTableProps) {
  const {
    user: currentAuthUser,
    userPermissionsDirectory,
    mockEmployeesData,
    updateUserPermissions,
    changeUserRole,
    toggleUserAccessRevoked,
    addToast,
  } = useCheckinStore();

  const canManageCost = canEditHourlyCost(currentAuthUser?.role);
  const { teamMembers } = useRayonerStore();
  const { teams, fetchTeams } = useTeamStore();

  useEffect(() => {
    void fetchTeams();
  }, [fetchTeams]);

  const activeTeams = useMemo(
    () => teams.filter((t) => t.status !== 'inactive'),
    [teams]
  );

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | CanonicalRole>('ALL');
  const [teamFilterId, setTeamFilterId] = useState<string>('ALL');

  // Estado del Drawer RBAC
  const [editingUser, setEditingUser] = useState<ManagedUserPermissionEntry | null>(null);
  const [draftRole, setDraftRole] = useState<CanonicalRole>('Colaborador');
  const [draftPermissions, setDraftPermissions] = useState<UserGranularPermissions>(
    getDefaultPermissionsForRole('Colaborador')
  );
  const [draftTeamIds, setDraftTeamIds] = useState<string[]>([]);
  const [draftHourlyCost, setDraftHourlyCost] = useState<string>('');
  const [draftRevoked, setDraftRevoked] = useState<boolean>(false);
  const [isConfirmingSave, setIsConfirmingSave] = useState<boolean>(false);
  const [isSavingModal, setIsSavingModal] = useState<boolean>(false);

  // Unificación de usuarios deduplicada por correo electrónico (priorizando IDs `demo_*`)
  const mergedUsers = useMemo<ManagedUserPermissionEntry[]>(() => {
    const byEmail = new Map<string, ManagedUserPermissionEntry>();

    const upsert = (entry: ManagedUserPermissionEntry) => {
      const emailKey = (entry.email || '').trim().toLowerCase();
      if (!emailKey) return;
      const fixedId = resolveFixedDemoId(emailKey);
      const existing = byEmail.get(emailKey);
      if (existing && fixedId && existing.id === fixedId && entry.id !== fixedId) {
        return;
      }
      const role = normalizeRole(entry.role);
      const effectivePerms = getEffectivePermissions(entry);
      const cleanName = buildCleanDisplayName(entry.name, (entry as any).lastName);

      const combinedTeamIds = Array.from(
        new Set([
          ...(Array.isArray(entry.teamIds) ? entry.teamIds : []),
          ...(Array.isArray(existing?.teamIds) ? existing.teamIds : []),
          ...(Array.isArray(entry.assignedTeams) ? entry.assignedTeams : []),
          ...(Array.isArray(existing?.assignedTeams) ? existing.assignedTeams : []),
          ...(entry.teamId ? [entry.teamId] : []),
          ...(existing?.teamId ? [existing.teamId] : []),
        ].filter(Boolean))
      );

      byEmail.set(emailKey, {
        ...existing,
        ...entry,
        id: fixedId || entry.id,
        name: cleanName || existing?.name || entry.name,
        email: emailKey,
        role,
        team: (entry.team || entry.teamName || existing?.team) ?? undefined,
        teamName: (entry.teamName || entry.team || existing?.teamName) ?? undefined,
        teamId: entry.teamId !== undefined ? entry.teamId : existing?.teamId,
        teamIds: combinedTeamIds,
        assignedTeams:
          entry.assignedTeams || existing?.assignedTeams || combinedTeamIds,
        permissions: effectivePerms,
      });
    };

    Object.values(userPermissionsDirectory).forEach(upsert);

    teamMembers.forEach((tm) => {
      const role = normalizeRole(tm.role);
      const perms = getDefaultPermissionsForRole(role);
      upsert({
        id: tm.id,
        name: tm.name,
        email: tm.email,
        role,
        team: tm.team,
        teamName: (tm as any).teamName || tm.team,
        teamId: (tm as any).teamId || undefined,
        assignedTeams: tm.assignedTeams,
        hourlyCost: canManageCost ? tm.hourlyCost : undefined,
        permissions: perms,
        modules: {
          checkIn: perms.canCheckIn,
          facialCheckIn: false,
          tasks: perms.canCreateTasks,
          reports: perms.canExportReports,
          clients: perms.canManageClientsAndProjects,
        },
      });
    });

    mockEmployeesData.forEach((emp) => {
      const role = normalizeRole(emp.role);
      const perms = getDefaultPermissionsForRole(role);
      upsert({
        id: emp.id,
        name: emp.name,
        email: emp.email,
        role,
        team: emp.team,
        teamName: emp.team,
        teamId: emp.teamId || undefined,
        assignedTeams: emp.assignedTeams,
        supervisor_id: emp.supervisor_id || 'demo_supervisor',
        permissions: perms,
        modules: {
          checkIn: perms.canCheckIn,
          facialCheckIn: false,
          tasks: perms.canCreateTasks,
          reports: perms.canExportReports,
          clients: perms.canManageClientsAndProjects,
        },
      });
    });

    return Array.from(byEmail.values());
  }, [userPermissionsDirectory, teamMembers, mockEmployeesData, canManageCost]);

  // Conteo real de integrantes por equipo (cruzando `memberIds` y usuarios resueltos)
  const teamMemberCountMap = useMemo(() => {
    const counts = new Map<string, Set<string>>();
    activeTeams.forEach((t) => {
      const set = new Set<string>(Array.isArray(t.memberIds) ? t.memberIds : []);
      counts.set(t.id, set);
    });

    mergedUsers.forEach((u) => {
      if (normalizeRole(u.role) === 'TI') return;
      const resolved = getResolvedUserTeams(u, activeTeams);
      resolved.forEach((t) => {
        if (!counts.has(t.id)) counts.set(t.id, new Set());
        counts.get(t.id)!.add(u.id);
      });
    });

    const result: Record<string, number> = {};
    counts.forEach((set, id) => {
      result[id] = set.size;
    });
    return result;
  }, [activeTeams, mergedUsers]);

  // Filtro por rol, equipo y búsqueda en tiempo real
  const filteredUsers = useMemo(() => {
    return mergedUsers.filter((u) => {
      const uRole = normalizeRole(u.role);
      if (roleFilter !== 'ALL' && uRole !== roleFilter) return false;

      if (teamFilterId !== 'ALL') {
        if (uRole === 'TI') return false;
        const userTeams = getResolvedUserTeams(u, activeTeams);
        if (!userTeams.some((t) => t.id === teamFilterId)) return false;
      }

      if (search.trim()) {
        const q = search.toLowerCase();
        const resolvedTeamText = getResolvedTeamName(u, activeTeams).toLowerCase();
        return (
          u.name.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.id.toLowerCase().includes(q) ||
          resolvedTeamText.includes(q)
        );
      }
      return true;
    });
  }, [mergedUsers, roleFilter, teamFilterId, search, activeTeams]);

  // Abrir drawer de configuración RBAC y multi-equipo
  const handleOpenEditModal = (userEntry: ManagedUserPermissionEntry) => {
    const norm = normalizeRole(userEntry.role);
    setEditingUser(userEntry);
    setDraftRole(norm);
    setDraftPermissions(userEntry.permissions || getDefaultPermissionsForRole(norm));

    const resolvedTeams = getResolvedUserTeams(userEntry, activeTeams);
    setDraftTeamIds(resolvedTeams.map((t) => t.id));

    const existingCost =
      userEntry.hourlyCost ??
      teamMembers.find((tm) => tm.id === userEntry.id)?.hourlyCost;
    setDraftHourlyCost(
      existingCost !== undefined && existingCost !== null && existingCost > 0
        ? String(existingCost)
        : ''
    );
    setDraftRevoked(Boolean(userEntry.accessRevoked));
    setIsConfirmingSave(false);
  };

  // Cambio de rol en el drawer: preselecciona permisos base del nuevo rol
  const handleModalRoleChange = (newRole: CanonicalRole) => {
    setDraftRole(newRole);
    setDraftPermissions(getDefaultPermissionsForRole(newRole));
    if (newRole === 'RH' && draftTeamIds.length === 0) {
      setDraftTeamIds(activeTeams.map((t) => t.id));
    }
  };

  const handleToggleTeamInDraft = (teamId: string) => {
    setDraftTeamIds((prev) =>
      prev.includes(teamId)
        ? prev.filter((id) => id !== teamId)
        : [...prev, teamId]
    );
  };

  // Guardar cambios tras confirmación explícita
  const handleConfirmSaveModal = async () => {
    if (!editingUser || isSavingModal) return;

    setIsSavingModal(true);
    try {
      const prevRole = normalizeRole(editingUser.role);
      const prevTeam = getResolvedTeamName(editingUser, activeTeams);

      // 1. Actualizar rol si cambió
      if (prevRole !== draftRole) {
        changeUserRole(editingUser.id, draftRole);
      }

      // 2. Actualizar permisos granulares
      updateUserPermissions(editingUser.id, draftPermissions);

      // 3. Actualizar estado de suspensión si cambió
      if (draftRole !== 'TI' && Boolean(editingUser.accessRevoked) !== draftRevoked) {
        toggleUserAccessRevoked(editingUser.id);
      }

      // 4. Sincronización Multi-Equipo (todos los roles excepto TI)
      let nextTeamLabel = `Acceso Global · ${activeTeams.length} equipos`;
      if (draftRole !== 'TI') {
        const selectedTeamObjects = activeTeams.filter((t) =>
          draftTeamIds.includes(t.id)
        );
        await syncUserMultiTeamAssignment(
          editingUser.id,
          selectedTeamObjects,
          teams
        );
        nextTeamLabel =
          selectedTeamObjects.length > 0
            ? selectedTeamObjects.map((t) => t.name).join(', ')
            : 'Sin equipo asignado';
      }

      // 5. Persistir Costo por Hora (MXN) si el actor tiene permiso
      if (canManageCost) {
        const parsedCost =
          draftHourlyCost.trim() === '' ? 0 : parseFloat(draftHourlyCost);
        if (!Number.isNaN(parsedCost) && parsedCost >= 0) {
          await updateUserHourlyCostInFirestore(
            editingUser.id,
            parsedCost,
            currentAuthUser || undefined
          );
        }
      }

      // 6. Registrar auditoría RBAC en `audit_logs`
      await logSystemMovement({
        eventType: 'RBAC_UPDATE',
        module: 'Consola TI y Accesos',
        actorId: currentAuthUser?.id || 'demo_ti',
        actorName: currentAuthUser?.name || 'Admin TI Root',
        actorEmail: currentAuthUser?.email || 'ti.root@russellbedford.mx',
        actorRole: normalizeRole(currentAuthUser?.role || 'TI'),
        targetResource: `Usuario: ${editingUser.name} (${editingUser.email})`,
        targetUserId: editingUser.id,
        targetUserName: editingUser.name,
        previousValue: `Rol: ${prevRole} • Equipos: ${prevTeam}`,
        newValue: `Rol: ${draftRole} • Equipos: ${nextTeamLabel}`,
        details: `Actualización confirmada de rol, permisos RBAC y asignación de equipos para ${editingUser.name}.`,
        metadata: {
          previousRole: prevRole,
          newRole: draftRole,
          previousTeam: prevTeam,
          newTeamIds: draftRole === 'TI' ? [] : draftTeamIds,
          permissions: draftPermissions,
        },
      });

      await fetchTeams();
      addToast(`Permisos RBAC y equipos guardados para ${editingUser.name}.`, 'success');
      setEditingUser(null);
      setIsConfirmingSave(false);
    } catch (err) {
      console.error('[UserPermissionsTable] Error al guardar cambios RBAC:', err);
      addToast('Ocurrió un error al guardar los permisos RBAC.', 'error');
    } finally {
      setIsSavingModal(false);
    }
  };

  const handleResetToRoleDefaults = () => {
    setDraftPermissions(getDefaultPermissionsForRole(draftRole));
    addToast(
      `Permisos restablecidos a la plantilla base de ${getRoleDisplayName(draftRole)}.`,
      'info'
    );
  };

  return (
    <div className="w-full space-y-4 animate-fade-in font-sans antialiased">
      {/* 1. Resumen Compacto de Equipos de la Firma */}
      <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="h-[3px] w-full bg-gradient-to-r from-blue-500 to-indigo-400" />
        <div className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    Equipos de la Firma
                  </h3>
                  <span className="bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-300 text-[10px] font-semibold px-2 py-0.5 rounded-full tabular-nums">
                    {activeTeams.length}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  TI supervisa todos los equipos de forma global; selecciona un equipo para filtrar usuarios.
                </p>
              </div>
            </div>

            {onCreateTeam && (
              <button
                type="button"
                onClick={onCreateTeam}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-blue-300 text-slate-700 dark:text-slate-200 text-xs font-medium px-3.5 py-2 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Nuevo Equipo</span>
              </button>
            )}
          </div>

          {/* Tarjetas / pills compactas de equipos */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setTeamFilterId('ALL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                teamFilterId === 'ALL'
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 font-semibold border border-blue-200 dark:border-blue-800'
                  : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-800 hover:border-blue-300'
              }`}
            >
              Todos ({mergedUsers.length})
            </button>

            {activeTeams.map((team) => {
              const isSelected = teamFilterId === team.id;
              const memberCount = teamMemberCountMap[team.id] ?? 0;

              return (
                <div
                  key={team.id}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border transition-colors ${
                    isSelected
                      ? 'bg-blue-50 border-blue-300 text-blue-800 dark:bg-blue-950/60 dark:border-blue-700 dark:text-blue-200'
                      : 'bg-slate-50/70 dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-blue-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setTeamFilterId((prev) => (prev === team.id ? 'ALL' : team.id))
                    }
                    className="inline-flex items-center gap-2 text-left cursor-pointer"
                  >
                    <span className="text-xs font-semibold">{team.name}</span>
                    <span className="text-[10px] font-mono text-slate-400">
                      {team.code || team.id}
                    </span>
                    <span className="text-[10px] font-medium px-1.5 py-0.2 rounded-full bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-300 tabular-nums">
                      {memberCount}
                    </span>
                  </button>

                  {onEditTeam && (
                    <button
                      type="button"
                      onClick={() => onEditTeam(team)}
                      title={`Editar equipo ${team.name}`}
                      aria-label={`Editar equipo ${team.name}`}
                      className="p-0.5 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 2. Barra de Búsqueda, Filtro por Rol y Botón Primario Único */}
      <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-3 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar usuario, correo o equipo..."
              className="w-full pl-8.5 pr-8 py-2 text-xs rounded-lg bg-slate-50/80 dark:bg-slate-900 border border-transparent focus:bg-white dark:focus:bg-slate-900 focus:border-blue-400 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center flex-wrap gap-1 bg-slate-50/80 dark:bg-slate-900 p-1 rounded-lg">
            {(
              [
                ['ALL', 'Todos'],
                ['Colaborador', 'Colaborador'],
                ['Supervisor', 'Supervisor'],
                ['Gerente', 'Gerente'],
                ['Socio', 'Socio'],
                ['RH', 'RH'],
                ['TI', 'TI Root'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setRoleFilter(val as 'ALL' | CanonicalRole)}
                className={`px-2.5 py-1 rounded-md text-xs transition-colors cursor-pointer ${
                  roleFilter === val
                    ? 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-semibold shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 font-medium'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Único botón primario: Crear Usuario Directo */}
        {onDirectCreateUser && (
          <button
            type="button"
            onClick={onDirectCreateUser}
            className="bg-blue-500 hover:bg-blue-600 text-white text-xs font-semibold px-3.5 py-2 rounded-lg shadow-sm inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Crear Usuario Directo</span>
          </button>
        )}
      </div>

      {/* 3. Lista Limpia en Filas-Tarjeta Elevadas (Sin columna Switches) */}
      <div className="space-y-2.5">
        <div className="hidden lg:grid lg:grid-cols-[minmax(230px,1.7fr)_minmax(120px,0.8fr)_minmax(210px,1.5fr)_minmax(100px,0.7fr)_auto] gap-4 px-4 pb-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          <span>Usuario / Correo</span>
          <span>Rol Asignado</span>
          <span>Equipo(s) / Visibilidad</span>
          <span>Estado</span>
          <span className="text-right">Personalizar</span>
        </div>

        {filteredUsers.length === 0 ? (
          <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] py-12 text-center text-xs text-slate-400">
            No se encontraron usuarios bajo los criterios seleccionados.
          </div>
        ) : (
          filteredUsers.map((u) => {
            const normRole = normalizeRole(u.role);
            const isRevoked = Boolean(u.accessRevoked);
            const isTiRoot = normRole === 'TI';
            const userTeams = getResolvedUserTeams(u, activeTeams);
            const isInactiveByPolicy =
              !isTiRoot &&
              ((u as any).status === 'inactive' ||
                (u as any).isActive === false ||
                userTeams.length === 0);
            const isActiveUser = isTiRoot ? true : !isRevoked && !isInactiveByPolicy;

            return (
              <div
                key={u.id}
                className={`bg-white dark:bg-[#121826] rounded-xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] hover:shadow-md border border-slate-200/70 dark:border-white/[0.06] px-4 py-3.5 grid grid-cols-1 lg:grid-cols-[minmax(230px,1.7fr)_minmax(120px,0.8fr)_minmax(210px,1.5fr)_minmax(100px,0.7fr)_auto] items-center gap-3 transition-all ${
                  !isActiveUser && !isTiRoot ? 'opacity-75' : ''
                }`}
              >
                {/* Usuario / Correo */}
                <div className="flex items-center gap-3 min-w-0">
                  <UserAvatar
                    photoURL={u.photoURL}
                    name={u.name}
                    size="md"
                    shape="circle"
                  />
                  <div className="min-w-0">
                    <div
                      className={`text-[13px] font-semibold text-slate-800 dark:text-slate-100 truncate ${
                        isRevoked ? 'line-through text-slate-400' : ''
                      }`}
                    >
                      {u.name}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 truncate">
                      {u.email}
                    </div>
                  </div>
                </div>

                {/* Rol Asignado */}
                <div>
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium ${getRolePillClass(
                      normRole
                    )}`}
                  >
                    {getRoleDisplayName(normRole)}
                  </span>
                </div>

                {/* Equipo(s) / Visibilidad */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {isTiRoot ? (
                    <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 tabular-nums">
                      Acceso Global · {activeTeams.length}{' '}
                      {activeTeams.length === 1 ? 'equipo' : 'equipos'}
                    </span>
                  ) : userTeams.length > 0 ? (
                    userTeams.map((team) => (
                      <span
                        key={team.id}
                        className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                      >
                        {team.name}
                      </span>
                    ))
                  ) : (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-400">
                      Sin equipo asignado
                    </span>
                  )}
                </div>

                {/* Estado */}
                <div>
                  {isActiveUser ? (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                      Activo
                    </span>
                  ) : (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                      {isRevoked ? 'Suspendido' : 'Inactivo'}
                    </span>
                  )}
                </div>

                {/* Personalizar (Único punto de entrada para editar permisos y equipos) */}
                <div className="flex justify-start lg:justify-end">
                  <button
                    type="button"
                    data-tour="ti-btn-edit-user"
                    onClick={() => handleOpenEditModal(u)}
                    className="bg-slate-100 hover:bg-blue-50 hover:text-blue-700 dark:bg-white/[0.06] dark:hover:bg-blue-500/20 text-slate-700 dark:text-slate-200 dark:hover:text-blue-300 text-xs font-medium px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Sliders className="w-3.5 h-3.5" />
                    <span>Permisos RBAC</span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 4. Drawer Lateral "Permisos RBAC" (Único lugar donde viven los switches y multi-equipo) */}
      {editingUser && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-[1px] animate-fade-in font-sans antialiased"
          onClick={() => !isSavingModal && setEditingUser(null)}
        >
          <div
            className="bg-[#F4F6FA] dark:bg-slate-950 w-full max-w-xl h-full flex flex-col shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Acento superior azul 3px */}
            <div className="h-[3px] w-full bg-gradient-to-r from-blue-500 to-indigo-400 shrink-0" />

            {/* Cabecera blanca fija */}
            <div className="bg-white dark:bg-[#121826] border-b border-slate-100 dark:border-slate-800 px-6 py-4 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <UserAvatar
                  photoURL={editingUser.photoURL}
                  name={editingUser.name}
                  size="md"
                  shape="circle"
                />
                <div className="min-w-0">
                  <h3 className="text-[15px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                    Permisos RBAC · {editingUser.name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                    {editingUser.email}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={isSavingModal}
                onClick={() => setEditingUser(null)}
                aria-label="Cerrar"
                className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 inline-flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Cuerpo scrollable */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Tarjeta 1: Rol y Estado */}
              <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-5 space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Rol jerárquico corporativo
                    </label>
                    <button
                      type="button"
                      onClick={handleResetToRoleDefaults}
                      className="text-[11px] font-medium text-blue-600 hover:underline cursor-pointer"
                    >
                      Restablecer a plantilla base
                    </button>
                  </div>
                  <select
                    value={draftRole}
                    onChange={(e) =>
                      handleModalRoleChange(e.target.value as CanonicalRole)
                    }
                    className="w-full h-9.5 px-3 bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-blue-400 focus:outline-none cursor-pointer"
                  >
                    <option value="Colaborador">1. Colaborador (Operativo)</option>
                    <option value="Supervisor">2. Supervisor (Gestión de Equipo)</option>
                    <option value="Gerente">3. Gerente (Clientes, Proyectos e Informes)</option>
                    <option value="Socio">4. Socio / Jefatura (Acceso Ejecutivo)</option>
                    <option value="RH">5. Recursos Humanos (Asistencias e Incidencias)</option>
                    <option value="TI">6. Administrador TI Root (Supervisión Global)</option>
                  </select>
                </div>

                {draftRole !== 'TI' && (
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div>
                      <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                        Cuenta activa en el sistema
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Desactiva este switch para suspender el acceso temporalmente.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={!draftRevoked}
                      onClick={() => setDraftRevoked((prev) => !prev)}
                      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                        !draftRevoked
                          ? 'bg-emerald-500'
                          : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                          !draftRevoked ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                )}
              </div>

              {/* Tarjeta 2: Asignación Multi-Equipo */}
              <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    Asignación de equipos
                  </span>
                  {draftRole !== 'TI' && (
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {draftTeamIds.length} seleccionados
                    </span>
                  )}
                </div>

                {draftRole === 'TI' ? (
                  <div className="bg-blue-50/70 dark:bg-blue-950/40 rounded-lg px-3.5 py-2.5 text-xs text-blue-800 dark:text-blue-300 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>
                      Acceso Global · {activeTeams.length}{' '}
                      {activeTeams.length === 1 ? 'equipo activo' : 'equipos activos'} bajo supervisión de TI.
                    </span>
                  </div>
                ) : activeTeams.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Aún no hay equipos creados. Crea un equipo desde "Nuevo Equipo" para vincular usuarios.
                  </p>
                ) : (
                  <div className="space-y-2">
                    <p className="text-[11px] text-slate-400">
                      Selecciona uno o múltiples equipos (`idsEquipos` / `assignedTeams`). El primero marcado actuará como equipo principal.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {activeTeams.map((team) => {
                        const isSelected = draftTeamIds.includes(team.id);
                        const isPrimary = draftTeamIds[0] === team.id;

                        return (
                          <button
                            key={team.id}
                            type="button"
                            onClick={() => handleToggleTeamInDraft(team.id)}
                            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-blue-50/80 border-blue-400 text-blue-900 dark:bg-blue-950/50 dark:border-blue-600 dark:text-blue-200'
                                : 'bg-slate-50/70 dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-blue-300'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold truncate">
                                {team.name}
                              </div>
                              <div className="text-[10px] font-mono text-slate-400 truncate">
                                {team.code || team.id}
                                {isPrimary ? ' · Principal' : ''}
                              </div>
                            </div>
                            <span
                              className={`w-4 h-4 rounded flex items-center justify-center shrink-0 ${
                                isSelected
                                  ? 'bg-blue-600 text-white'
                                  : 'border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950'
                              }`}
                            >
                              {isSelected && <Check className="w-3 h-3" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Tarjeta 3: Costo por Hora (Privado) */}
              {canManageCost && (
                <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                      Costo por hora (MXN)
                    </label>
                    <span className="text-[10px] font-medium text-slate-400">
                      Privado · Socio / Gerente
                    </span>
                  </div>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                      $
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="350.00"
                      value={draftHourlyCost}
                      onChange={(e) => setDraftHourlyCost(e.target.value)}
                      className="w-full h-9.5 pl-7 pr-14 bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-400 rounded-lg text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-100 focus:outline-none"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-medium text-slate-400">
                      MXN/h
                    </span>
                  </div>
                </div>
              )}

              {/* Tarjeta 4: Matriz de Switches de Permisos (Exclusivo dentro del drawer RBAC) */}
              <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-5 space-y-3">
                <div>
                  <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    Switches de acceso granular
                  </h4>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Activa o revoca permisos individuales antes de confirmar los cambios.
                  </p>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {GRANULAR_PERMISSION_DEFINITIONS.map((def) => {
                    const isChecked = Boolean(draftPermissions[def.key]);
                    const isLocked =
                      draftRole === 'TI' && def.key === 'canManageSystemRBAC';

                    return (
                      <div
                        key={def.key}
                        className="py-3 flex items-center justify-between gap-4"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-800 dark:text-slate-100">
                            {def.label}
                          </p>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            {def.description}
                          </p>
                        </div>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={isChecked}
                          disabled={isLocked}
                          onClick={() =>
                            setDraftPermissions((prev) => ({
                              ...prev,
                              [def.key]: !prev[def.key],
                            }))
                          }
                          className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors ${
                            isLocked
                              ? 'opacity-50 cursor-not-allowed'
                              : 'cursor-pointer'
                          } ${
                            isChecked
                              ? 'bg-blue-500'
                              : 'bg-slate-200 dark:bg-slate-700'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                              isChecked ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Pie fijo con confirmación explícita antes de guardar en Firestore */}
            <div className="bg-white dark:bg-[#121826] border-t border-slate-100 dark:border-slate-800 px-6 py-3.5 shrink-0">
              {isConfirmingSave ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                    ¿Confirmar actualización RBAC para{' '}
                    <strong>{editingUser.name}</strong>?
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isSavingModal}
                      onClick={() => setIsConfirmingSave(false)}
                      className="px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                    >
                      Volver
                    </button>
                    <button
                      type="button"
                      disabled={isSavingModal}
                      onClick={handleConfirmSaveModal}
                      className="bg-blue-500 hover:bg-blue-600 disabled:opacity-50 text-white text-xs font-semibold px-4 py-2 rounded-lg shadow-sm cursor-pointer"
                    >
                      {isSavingModal ? 'Guardando...' : 'Confirmar y guardar'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingUser(null)}
                    className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsConfirmingSave(true)}
                    className="bg-blue-500 hover:bg-blue-600 text-white text-xs font-semibold px-4 py-2 rounded-lg shadow-sm cursor-pointer"
                  >
                    Guardar Permisos RBAC
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
