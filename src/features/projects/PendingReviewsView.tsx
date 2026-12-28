import { useState, useMemo } from 'react';
import {
  Search,
  X,
  Eye,
  RotateCcw,
  CheckCircle2,
  Clock,
  ClipboardCheck,
} from 'lucide-react';
import type { Client, Project, TaskNode, TeamMember } from '../../types/rayoner';
import type { Team } from '../../types/team';
import type { ManagedUserPermissionEntry, User } from '../../store/useCheckinStore';
import { normalizeRole } from '../../services/rbac';
import { formatMinutesSexagesimal } from '../../services/attendanceService';
import { isTaskSupervisedByUser, isUserServiceLead } from '../../services/projectService';

export interface FilterPendingReviewsParams {
  tasks: TaskNode[];
  projects: Project[];
  teams: Team[];
  teamMembers: TeamMember[];
  userPermissionsDirectory: Record<string, ManagedUserPermissionEntry>;
  currentUser: User | null;
  authUid?: string | null;
}

function getInitials(name: string): string {
  const parts = (name || 'U').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function getAvatarTone(seed: string): string {
  const tones = [
    'bg-blue-700/90 text-slate-100 dark:bg-blue-500/20 dark:text-blue-300',
    'bg-blue-100 text-blue-900 dark:bg-white/[0.07] dark:text-slate-300',
    'bg-slate-800 text-slate-100 dark:bg-white/[0.08] dark:text-slate-200',
    'bg-sky-100 text-sky-900 dark:bg-sky-500/15 dark:text-sky-300/90',
    'bg-slate-200 text-slate-800 dark:bg-white/[0.06] dark:text-slate-300',
  ];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) % tones.length;
  }
  return tones[Math.abs(hash) % tones.length];
}

function getPriorityPillMeta(priority?: string): { label: string; badgeClass: string } {
  switch ((priority || 'medium').toLowerCase()) {
    case 'urgent':
      return {
        label: 'Urgente',
        badgeClass:
          'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
      };
    case 'high':
      return {
        label: 'Alta',
        badgeClass:
          'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
      };
    case 'low':
      return {
        label: 'Baja',
        badgeClass:
          'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
      };
    default:
      return {
        label: 'Media',
        badgeClass:
          'bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300',
      };
  }
}

/**
 * Filtra sin duplicados ni datos ajenos las actividades en estatus `En Revisión` (`review`)
 * correspondientes a la jerarquía del usuario autenticado (`Supervisor`, `Gerente` o `Socio`).
 * Colaboradores y RH siempre reciben `[]`.
 */
export function filterPendingReviewsForReviewer({
  tasks,
  projects,
  teams,
  teamMembers,
  userPermissionsDirectory,
  currentUser,
  authUid,
}: FilterPendingReviewsParams): TaskNode[] {
  if (!currentUser) return [];
  const normRole = normalizeRole(currentUser.role);
  if (normRole !== 'Supervisor' && normRole !== 'Gerente' && normRole !== 'Socio') {
    return [];
  }

  const matchedMember = teamMembers.find(
    (m) =>
      m.id === currentUser.id ||
      (currentUser.email && m.email.toLowerCase() === currentUser.email.toLowerCase())
  );

  const myIds = new Set<string>(
    [currentUser.id, matchedMember?.id, authUid]
      .filter((v): v is string => Boolean(v && v.trim()))
  );

  // Equipos pertenecientes al revisor
  const myTeamIds = new Set<string>();
  const myTeamNamesLower = new Set<string>();

  const registerTeamNameOrId = (raw?: string | null) => {
    const clean = (raw || '').trim();
    if (
      !clean ||
      clean === 'Sin equipo' ||
      clean === 'Sin equipo asignado' ||
      clean === 'Sin equipo disponible'
    ) {
      return;
    }
    const found = teams.find(
      (t) => t.id === clean || t.name.toLowerCase() === clean.toLowerCase()
    );
    if (found) {
      myTeamIds.add(found.id);
      myTeamNamesLower.add(found.name.toLowerCase());
    } else {
      myTeamIds.add(clean);
      myTeamNamesLower.add(clean.toLowerCase());
    }
  };

  registerTeamNameOrId(currentUser.teamId);
  registerTeamNameOrId(currentUser.team);
  registerTeamNameOrId(currentUser.teamName);
  (currentUser.assignedTeams || []).forEach(registerTeamNameOrId);
  if (Array.isArray((currentUser as any).teamIds)) {
    ((currentUser as any).teamIds as string[]).forEach(registerTeamNameOrId);
  }

  teams.forEach((team) => {
    if (team.status === 'inactive') return;
    const isSupLeader =
      (team.supervisorId && myIds.has(team.supervisorId)) ||
      (team.leaderId && myIds.has(team.leaderId));
    const isGerLeader =
      (team.gerenteId && myIds.has(team.gerenteId)) ||
      (team.parentLeaderId && myIds.has(team.parentLeaderId));
    const isMember =
      Array.isArray(team.memberIds) && team.memberIds.some((id) => myIds.has(id));

    if (
      (normRole === 'Supervisor' && (isSupLeader || isMember)) ||
      (normRole === 'Gerente' && (isGerLeader || isMember))
    ) {
      myTeamIds.add(team.id);
      myTeamNamesLower.add(team.name.toLowerCase());
    }
  });

  // Catálogo unificado de usuarios para resolver subordinados y roles
  const userEntries = new Map<
    string,
    {
      id: string;
      role: string;
      teamId?: string;
      team?: string;
      supervisorId?: string | null;
      gerenteId?: string | null;
      reportsTo?: string | null;
    }
  >();

  Object.values(userPermissionsDirectory).forEach((entry) => {
    userEntries.set(entry.id, {
      id: entry.id,
      role: normalizeRole(entry.role),
      teamId: entry.teamId,
      team: entry.team,
      supervisorId: entry.supervisorId || entry.supervisor_id || null,
      gerenteId: entry.gerenteId || entry.managerId || null,
      reportsTo: entry.reportsTo || null,
    });
  });

  teamMembers.forEach((m) => {
    if (!userEntries.has(m.id)) {
      userEntries.set(m.id, {
        id: m.id,
        role: normalizeRole(m.role),
        teamId: m.teamId || undefined,
        team: m.team,
        supervisorId: m.supervisorId || null,
        gerenteId: (m as any).gerenteId || null,
        reportsTo: (m as any).reportsTo || null,
      });
    }
  });

  const sharesReviewerTeam = (candidate?: { teamId?: string; team?: string } | null): boolean => {
    if (!candidate) return false;
    if (candidate.teamId && myTeamIds.has(candidate.teamId)) return true;
    if (candidate.team && myTeamNamesLower.has(candidate.team.trim().toLowerCase())) {
      return true;
    }
    return false;
  };

  // Identificar supervisores bajo el gerente (para incluir entregas escaladas de sus equipos)
  const managedSupervisorIds = new Set<string>();
  if (normRole === 'Gerente') {
    userEntries.forEach((u) => {
      if (u.role === 'Supervisor') {
        const directGerente =
          (u.gerenteId && myIds.has(u.gerenteId)) ||
          (u.reportsTo && myIds.has(u.reportsTo)) ||
          sharesReviewerTeam(u);
        if (directGerente) managedSupervisorIds.add(u.id);
      }
    });
  }

  // Identificar colaboradores/subordinados bajo revisión del usuario autenticado
  const subordinateUserIds = new Set<string>();
  userEntries.forEach((u) => {
    if (u.role === 'TI' || u.role === 'RH') return;
    if (normRole === 'Supervisor') {
      if (u.role === 'Gerente' || u.role === 'Socio') return;
      const reportsToMe =
        (u.supervisorId && myIds.has(u.supervisorId)) ||
        (u.reportsTo && myIds.has(u.reportsTo));
      if (reportsToMe || sharesReviewerTeam(u)) {
        subordinateUserIds.add(u.id);
      }
    } else if (normRole === 'Gerente') {
      if (u.role === 'Socio') return;
      const directToMe =
        (u.gerenteId && myIds.has(u.gerenteId)) ||
        (u.reportsTo && myIds.has(u.reportsTo));
      const viaMySupervisor =
        (u.supervisorId && managedSupervisorIds.has(u.supervisorId)) ||
        (u.reportsTo && managedSupervisorIds.has(u.reportsTo));
      if (directToMe || viaMySupervisor || sharesReviewerTeam(u)) {
        subordinateUserIds.add(u.id);
      }
    }
  });

  const deduplicated = new Map<string, TaskNode>();

  tasks.forEach((task) => {
    if (task.isActive === false || task.isApplicable === false) return;
    if (task.status !== 'review' || task.reviewStatus === 'lead_reviewed') return;
    if (deduplicated.has(task.id)) return;

    const proj = projects.find((p) => p.id === task.projectId);
    const ownerIds = [
      task.leadUserId,
      task.assignedToId,
      task.assigned_to,
      ...(Array.isArray(task.assignedUserIds) ? task.assignedUserIds : []),
      ...(Array.isArray(task.assignedToIds) ? task.assignedToIds : []),
    ].filter((v): v is string => Boolean(v && v.trim()));

    if (normRole === 'Socio') {
      const explicitPartnerId = proj?.partnerId || (proj as any)?.socioId;
      const belongsToOtherPartner =
        explicitPartnerId &&
        !myIds.has(explicitPartnerId) &&
        !(proj?.leadUserId && myIds.has(proj.leadUserId));
      if (!belongsToOtherPartner) {
        deduplicated.set(task.id, task);
      }
      return;
    }

    if (normRole === 'Gerente') {
      const taskGerente = (task as any).idGerente || task.gerenteId;
      const projGerente = proj?.gerenteId || proj?.managerId;
      const matchesGerenteDirect =
        (taskGerente && myIds.has(taskGerente)) ||
        (projGerente && myIds.has(projGerente)) ||
        (proj?.leadUserId && myIds.has(proj.leadUserId)) ||
        (proj?.createdBy && myIds.has(proj.createdBy));

      const taskTeams = [
        task.teamId,
        ...(Array.isArray(task.teamIds) ? task.teamIds : []),
        proj?.teamId,
        ...(Array.isArray(proj?.teamIds) ? proj.teamIds : []),
      ].filter((v): v is string => Boolean(v));
      const matchesTeam = taskTeams.some((tid) => myTeamIds.has(tid));

      const taskSup = (task as any).idSupervisor || task.supervisorId;
      const matchesEscalated =
        (taskSup && (myIds.has(taskSup) || managedSupervisorIds.has(taskSup))) ||
        ownerIds.some((oid) => subordinateUserIds.has(oid) || managedSupervisorIds.has(oid));

      if (matchesGerenteDirect || matchesTeam || matchesEscalated) {
        deduplicated.set(task.id, task);
      }
      return;
    }

    // Supervisor
    const taskSup = (task as any).idSupervisor || task.supervisorId || (task as any).supervisor_id;
    const matchesSupDirect =
      (taskSup && myIds.has(taskSup)) ||
      (proj?.supervisorId && myIds.has(proj.supervisorId)) ||
      (proj?.leadUserId && myIds.has(proj.leadUserId)) ||
      (proj?.createdBy && myIds.has(proj.createdBy));

    const matchesServiceLead =
      proj &&
      Array.from(myIds).some(
        (uid) => isUserServiceLead(proj, uid) && isTaskSupervisedByUser(proj, task, uid)
      );

    const taskTeams = [
      task.teamId,
      ...(Array.isArray(task.teamIds) ? task.teamIds : []),
      proj?.teamId,
      ...(Array.isArray(proj?.teamIds) ? proj.teamIds : []),
    ].filter((v): v is string => Boolean(v));
    const hasOwnerManagerOrPartner =
      ownerIds.length > 0 &&
      ownerIds.every((oid) => {
        const entry = userEntries.get(oid);
        return entry && (entry.role === 'Gerente' || entry.role === 'Socio');
      });

    const matchesTeam = !hasOwnerManagerOrPartner && taskTeams.some((tid) => myTeamIds.has(tid));
    const matchesSubordinate = ownerIds.some((oid) => subordinateUserIds.has(oid));

    if (matchesSupDirect || matchesServiceLead || matchesTeam || matchesSubordinate) {
      deduplicated.set(task.id, task);
    }
  });

  return Array.from(deduplicated.values());
}

export interface PendingReviewsViewProps {
  reviews: TaskNode[];
  projects: Project[];
  clients: Client[];
  teamMembers: TeamMember[];
  userPermissionsDirectory: Record<string, ManagedUserPermissionEntry>;
  taskActualHours: Record<string, number>;
  userTaskActualHours: Record<string, number>;
  onViewDetail: (task: TaskNode) => void;
  onReturnWithNotes: (task: TaskNode) => void;
  onApproveAndFinalize: (
    task: TaskNode,
    projectName?: string,
    companyName?: string
  ) => Promise<void>;
  approvingTaskId?: string | null;
}

export function PendingReviewsView({
  reviews,
  projects,
  clients,
  teamMembers,
  userPermissionsDirectory,
  taskActualHours,
  userTaskActualHours,
  onViewDetail,
  onReturnWithNotes,
  onApproveAndFinalize,
  approvingTaskId,
}: PendingReviewsViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [memberFilter, setMemberFilter] = useState<string>('all');

  // Helper interno para resolver datos del responsable y tiempos reales
  const enrichedReviews = useMemo(() => {
    return reviews.map((task) => {
      const proj = projects.find((p) => p.id === task.projectId);
      const cli = clients.find((c) => c.id === (proj?.clientId || task.companyId));
      const companyName =
        cli?.commercialName || cli?.name || task.companyName || 'Empresa';
      const projectName = proj?.name || task.projectName || 'Servicio';

      const ownerId =
        task.leadUserId ||
        task.assignedToId ||
        task.assigned_to ||
        (task.assignedUserIds && task.assignedUserIds[0]) ||
        '';

      const memberObj = ownerId
        ? teamMembers.find((m) => m.id === ownerId)
        : undefined;
      const dirObj = ownerId ? userPermissionsDirectory[ownerId] : undefined;

      const ownerName =
        task.leadUserName ||
        task.assignedToName ||
        memberObj?.name ||
        dirObj?.name ||
        'Colaborador';
      const ownerPhoto =
        memberObj?.photoURL ||
        (memberObj as any)?.avatarUrl ||
        dirObj?.photoURL ||
        null;

      // Tiempo invertido real (en minutos enteros)
      let investedMinutes =
        typeof task.loggedMinutes === 'number' && task.loggedMinutes > 0
          ? Math.round(task.loggedMinutes)
          : Math.round((taskActualHours[task.id] || 0) * 60);

      if (investedMinutes === 0 && ownerId) {
        const ownerHours = userTaskActualHours[`${task.id}_${ownerId}`] || 0;
        if (ownerHours > 0) {
          investedMinutes = Math.round(ownerHours * 60);
        }
      }

      const budgetMinutes =
        typeof task.plannedMinutes === 'number' && task.plannedMinutes > 0
          ? Math.round(task.plannedMinutes)
          : Math.round((task.plannedHours || 0) * 60);

      // Último comentario de entrega si existe
      let deliveryComment = '';
      if (Array.isArray(task.notes) && task.notes.length > 0) {
        const sortedNotes = [...task.notes].sort((a, b) =>
          String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
        );
        deliveryComment = (sortedNotes[0]?.text || '').trim();
      } else if (task.reviewNotes && task.reviewNotes.trim()) {
        deliveryComment = task.reviewNotes.trim();
      }

      return {
        task,
        companyName,
        projectName,
        projectId: task.projectId || 'general',
        ownerId: ownerId || ownerName,
        ownerName,
        ownerPhoto,
        investedMinutes,
        budgetMinutes,
        deliveryComment,
      };
    });
  }, [
    reviews,
    projects,
    clients,
    teamMembers,
    userPermissionsDirectory,
    taskActualHours,
    userTaskActualHours,
  ]);

  // Opciones dinámicas de filtros
  const projectOptions = useMemo(() => {
    const map = new Map<string, string>();
    enrichedReviews.forEach((item) => {
      if (!map.has(item.projectId)) {
        map.set(item.projectId, `${item.companyName} · ${item.projectName}`);
      }
    });
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  }, [enrichedReviews]);

  const memberOptions = useMemo(() => {
    const map = new Map<string, string>();
    enrichedReviews.forEach((item) => {
      if (!map.has(item.ownerId)) {
        map.set(item.ownerId, item.ownerName);
      }
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [enrichedReviews]);

  const filteredReviews = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedReviews.filter((item) => {
      if (projectFilter !== 'all' && item.projectId !== projectFilter) return false;
      if (memberFilter !== 'all' && item.ownerId !== memberFilter) return false;
      if (!q) return true;
      return (
        item.task.name.toLowerCase().includes(q) ||
        item.companyName.toLowerCase().includes(q) ||
        item.projectName.toLowerCase().includes(q) ||
        item.ownerName.toLowerCase().includes(q) ||
        (item.deliveryComment && item.deliveryComment.toLowerCase().includes(q))
      );
    });
  }, [enrichedReviews, searchQuery, projectFilter, memberFilter]);

  return (
    <div className="w-full max-w-none flex-1 flex flex-col space-y-4 font-sans antialiased">
      {/* Barra superior de filtros rápidos */}
      <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar actividad, empresa, proyecto o colaborador..."
              className="w-full bg-slate-50/80 dark:bg-white/[0.04] border border-transparent focus:bg-white dark:focus:bg-slate-900 focus:border-blue-400 dark:focus:border-slate-700 rounded-lg pl-8 pr-8 py-1.5 text-xs text-slate-700 dark:text-slate-200 placeholder-slate-400 focus:outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Limpiar búsqueda"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {projectOptions.length > 0 && (
            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              aria-label="Filtrar por empresa o proyecto"
              className="bg-slate-50/80 dark:bg-white/[0.04] hover:bg-slate-100 dark:hover:bg-white/[0.08] border border-transparent rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 focus:outline-none max-w-[240px] truncate cursor-pointer"
            >
              <option value="all">Todas las empresas / proyectos</option>
              {projectOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          )}

          {memberOptions.length > 0 && (
            <select
              value={memberFilter}
              onChange={(e) => setMemberFilter(e.target.value)}
              aria-label="Filtrar por colaborador"
              className="bg-slate-50/80 dark:bg-white/[0.04] hover:bg-slate-100 dark:hover:bg-white/[0.08] border border-transparent rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 focus:outline-none max-w-[200px] truncate cursor-pointer"
            >
              <option value="all">Todos los colaboradores</option>
              {memberOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <span className="text-xs font-medium text-slate-400 tabular-nums shrink-0 px-1">
          {filteredReviews.length}{' '}
          {filteredReviews.length === 1 ? 'pendiente' : 'pendientes'}
        </span>
      </div>

      {/* Lista de revisiones o estado vacío */}
      {reviews.length === 0 ? (
        <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden">
          <div className="h-[3px] w-full bg-gradient-to-r from-blue-500 to-indigo-400" />
          <div className="py-14 px-6 text-center space-y-2.5">
            <div className="w-10 h-10 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              Sin revisiones pendientes por el momento
            </p>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Cuando los colaboradores de tu equipo envíen actividades a revisión, aparecerán aquí para que puedas aprobarlas o devolverlas con observaciones.
            </p>
          </div>
        </div>
      ) : filteredReviews.length === 0 ? (
        <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-10 text-center space-y-2">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            No se encontraron revisiones con los filtros seleccionados.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setProjectFilter('all');
              setMemberFilter('all');
            }}
            className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
          >
            Limpiar filtros
          </button>
        </div>
      ) : (
        <div className="space-y-2.5 pb-10">
          {filteredReviews.map(
            ({
              task,
              companyName,
              projectName,
              ownerName,
              ownerPhoto,
              investedMinutes,
              budgetMinutes,
              deliveryComment,
            }) => {
              const priorityMeta = getPriorityPillMeta(task.priority);
              const isApproving = approvingTaskId === task.id;
              const isOverBudget = budgetMinutes > 0 && investedMinutes > budgetMinutes;

              return (
                <div
                  key={task.id}
                  className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] hover:shadow-md border border-slate-200/70 dark:border-white/[0.06] border-l-[3px] border-l-blue-500 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-all"
                >
                  {/* Bloque izquierdo: Actividad, Empresa/Proyecto y comentario breve */}
                  <div className="min-w-0 flex-1 space-y-1">
                    <h4 className="text-[13px] font-semibold text-slate-800 dark:text-slate-100 leading-snug">
                      {task.name}
                    </h4>

                    <div className="text-[11px] text-slate-400 dark:text-slate-400 truncate">
                      {companyName} · {projectName}
                    </div>

                    {deliveryComment && (
                      <p
                        title={deliveryComment}
                        className="text-[11px] text-slate-500 dark:text-slate-400 italic truncate max-w-2xl pt-0.5"
                      >
                        “{deliveryComment}”
                      </p>
                    )}
                  </div>

                  {/* Bloque central/derecho: Responsable, Prioridad, Tiempo y Acciones */}
                  <div className="flex flex-wrap items-center gap-4 lg:gap-5 shrink-0">
                    {/* Responsable */}
                    <div className="flex items-center gap-2 min-w-[140px]">
                      <div
                        className={`w-7 h-7 rounded-full ring-2 ring-white dark:ring-[#121826] flex items-center justify-center text-[10px] font-semibold overflow-hidden shrink-0 ${
                          !ownerPhoto ? getAvatarTone(ownerName) : 'bg-white'
                        }`}
                      >
                        {ownerPhoto ? (
                          <img
                            src={ownerPhoto}
                            alt={ownerName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span>{getInitials(ownerName)}</span>
                        )}
                      </div>
                      <span className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate max-w-[140px]">
                        {ownerName}
                      </span>
                    </div>

                    {/* Prioridad */}
                    <span
                      className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full shrink-0 ${priorityMeta.badgeClass}`}
                    >
                      {priorityMeta.label}
                    </span>

                    {/* Tiempo Invertido vs Presupuesto */}
                    <div
                      title="Tiempo invertido vs. presupuesto asignado"
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                        isOverBudget
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>
                        {formatMinutesSexagesimal(investedMinutes)} /{' '}
                        {formatMinutesSexagesimal(budgetMinutes)}
                      </span>
                    </div>

                    {/* Acciones rápidas */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onViewDetail(task)}
                        title="Ver detalle y notas"
                        aria-label="Ver detalle y notas"
                        className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-slate-600 dark:text-slate-300 inline-flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onReturnWithNotes(task)}
                        title="Devolver con observaciones"
                        aria-label="Devolver con observaciones"
                        className="w-8 h-8 rounded-full bg-slate-100 hover:bg-amber-50 text-slate-600 hover:text-amber-700 dark:bg-white/[0.06] dark:hover:bg-amber-500/20 dark:text-slate-300 dark:hover:text-amber-300 inline-flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        disabled={isApproving}
                        onClick={() =>
                          void onApproveAndFinalize(task, projectName, companyName)
                        }
                        title="Aprobar y finalizar actividad"
                        className="bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-emerald-700 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 dark:text-emerald-300 text-xs font-semibold px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{isApproving ? 'Aprobando...' : 'Aprobar'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            }
          )}
        </div>
      )}
    </div>
  );
}
