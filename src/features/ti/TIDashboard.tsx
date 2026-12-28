import { useState, useMemo, useEffect, useRef } from 'react';
import { useCheckinStore } from '../../store/useCheckinStore';
import { useRayonerStore } from '../../store/useRayonerStore';
import { useTeamStore } from '../../store/useTeamStore';
import { RBAC_MATRIX, normalizeRole } from '../../services/rbac';
import { SupervisorDashboard } from '../manager/SupervisorDashboard';
import { ClientsDirectoryView } from '../manager/rayoner/ClientsDirectoryView';
import { UserPermissionsTable } from './UserPermissionsTable';
import { ITAccountRequestsView } from './ITAccountRequestsView';
import { ITPasswordResetRequestsView } from './ITPasswordResetRequestsView';
import { CrearUsuarioModal } from './CrearUsuarioModal';
import { CrearEquipoModal } from './CrearEquipoModal';
import { SystemDiagnostics } from './SystemDiagnostics';
import { ITDocumentationVersionsView } from './ITDocumentationVersionsView';
import { ExecutiveAuditLogView } from '../audit/ExecutiveAuditLogView';
import { InviteMemberModal } from '../manager/rayoner/InviteMemberModal';
import { normalizeCorporateDatabase } from '../../services/dataNormalizationService';
import { resetCleanEnvironment } from '../../services/adminResetService';
import { syncUsersDirectoryFromFirestore, resolveFixedDemoId } from '../../services/userService';
import {
  subscribePendingAccountRequests,
  type AccountRequest,
} from '../../services/accountRequestService';
import {
  suscribirSolicitudesRestablecimiento,
  type SolicitudRestablecimientoContrasena,
} from '../../services/passwordResetService';
import type { Team } from '../../types/team';
import {
  Send,
  X,
  RefreshCw,
  Trash2,
  AlertTriangle,
  Settings2,
  ChevronDown,
  Users,
  Building2,
  Activity,
  FileText,
  ArrowLeft,
} from 'lucide-react';

export interface TIDashboardProps {
  initialTab?:
    | 'account_requests'
    | 'password_resets'
    | 'users_permissions'
    | 'rbac_matrix'
    | 'supervisor_view'
    | 'clients_directory'
    | 'audit_logs'
    | 'system_diagnostics'
    | 'docs_versions';
}

export function TIDashboard({
  initialTab = 'users_permissions',
}: TIDashboardProps) {
  const { user, userPermissionsDirectory, addToast } = useCheckinStore();
  const { teamMembers, tasks, clients, projects } = useRayonerStore();
  const { fetchTeams } = useTeamStore();

  useEffect(() => {
    void fetchTeams();
    void syncUsersDirectoryFromFirestore();
  }, [fetchTeams]);

  const isStrictTI =
    normalizeRole(user?.role) === 'TI' ||
    String(user?.role || '').trim().toLowerCase() === 'ti';

  const [activeTab, setActiveTab] = useState<
    NonNullable<TIDashboardProps['initialTab']>
  >(initialTab);

  // Menú desplegable "Acciones TI"
  const [isActionsMenuOpen, setIsActionsMenuOpen] = useState(false);
  const actionsMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isActionsMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        actionsMenuRef.current &&
        !actionsMenuRef.current.contains(e.target as Node)
      ) {
        setIsActionsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isActionsMenuOpen]);

  // Modales administrativos
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [isCreateDirectUserOpen, setIsCreateDirectUserOpen] = useState(false);
  const [isCreateTeamModalOpen, setIsCreateTeamModalOpen] = useState(false);
  const [editingTeam, setEditingTeam] = useState<Team | null>(null);

  // Contadores en tiempo real de bandejas
  const [accountRequests, setAccountRequests] = useState<AccountRequest[]>([]);
  const [passwordResetRequests, setPasswordResetRequests] = useState<
    SolicitudRestablecimientoContrasena[]
  >([]);

  useEffect(() => {
    const unsubAccounts = subscribePendingAccountRequests((list) => {
      setAccountRequests(list);
    });
    const unsubResets = suscribirSolicitudesRestablecimiento((list) => {
      setPasswordResetRequests(list);
    });
    return () => {
      unsubAccounts();
      unsubResets();
    };
  }, []);

  const pendingRequestsCount = useMemo(
    () => accountRequests.filter((r) => r.status === 'pending_it').length,
    [accountRequests]
  );

  const pendingPasswordResetsCount = useMemo(
    () => passwordResetRequests.filter((r) => r.estatus === 'pendiente_ti').length,
    [passwordResetRequests]
  );

  // Sincronizar y Normalizar (resguardado en menú Acciones TI)
  const [isNormalizing, setIsNormalizing] = useState(false);
  const handleNormalizeDatabase = async () => {
    setIsActionsMenuOpen(false);
    setIsNormalizing(true);
    try {
      const res = await normalizeCorporateDatabase();
      await fetchTeams();
      await syncUsersDirectoryFromFirestore();
      addToast(
        `Normalización completada (${res.usersUpdated} usuarios sincronizados en Firestore).`,
        'success'
      );
    } catch (err) {
      console.error('Error al normalizar base de datos:', err);
      addToast('Error al normalizar la base de datos.', 'error');
    } finally {
      setIsNormalizing(false);
    }
  };

  // Reinicio Limpio (resguardado en menú Acciones TI con modal de confirmación)
  const [isCleanSlateModalOpen, setIsCleanSlateModalOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  const handleExecuteCleanSlate = async () => {
    setIsResetting(true);
    try {
      const res = await resetCleanEnvironment();
      await fetchTeams();
      await syncUsersDirectoryFromFirestore();
      if (res.success) {
        addToast(
          `Reinicio Limpio exitoso: ${res.usersDeleted} registros residuales purgados. Cuentas oficiales y "Equipo Prueba" listos.`,
          'success'
        );
        setIsCleanSlateModalOpen(false);
      } else {
        addToast(
          `Error en el reinicio administrativo: ${res.error || 'Fallo general'}`,
          'error'
        );
      }
    } catch (err: any) {
      console.error('Error al ejecutar Clean Slate:', err);
      addToast(
        `Error al ejecutar el reinicio: ${err?.message || 'Error desconocido'}`,
        'error'
      );
    } finally {
      setIsResetting(false);
    }
  };

  // Métricas KPI calculadas sobre directorio unificado
  const hierarchyAudit = useMemo(() => {
    const byEmail = new Map<string, { role: string }>();

    Object.values(userPermissionsDirectory).forEach((u) => {
      const em = (u.email || '').trim().toLowerCase();
      if (!em) return;
      const fixedId = resolveFixedDemoId(em);
      if (byEmail.has(em) && fixedId && u.id !== fixedId) return;
      byEmail.set(em, { role: normalizeRole(u.role) });
    });

    teamMembers.forEach((m) => {
      const em = (m.email || '').trim().toLowerCase();
      if (!em || byEmail.has(em)) return;
      byEmail.set(em, { role: normalizeRole(m.role) });
    });

    const unified = Array.from(byEmail.values());
    const supervisorsCount = unified.filter((u) => u.role === 'Supervisor').length;
    const employeesCount = unified.filter((u) => u.role === 'Colaborador').length;

    const activeTasks = tasks.filter((t) => t.isApplicable !== false);
    const totalTasks = activeTasks.length;
    const completedTasks = activeTasks.filter((t) => t.status === 'completed').length;

    return {
      supervisorsCount,
      employeesCount,
      totalTasks,
      completedTasks,
      totalClients: clients.length,
      totalProjects: projects.length,
    };
  }, [userPermissionsDirectory, teamMembers, tasks, clients.length, projects.length]);

  const isSecondaryView =
    activeTab === 'clients_directory' ||
    activeTab === 'system_diagnostics' ||
    activeTab === 'docs_versions';

  const secondaryViewLabel =
    activeTab === 'clients_directory'
      ? 'Clientes y Empresas'
      : activeTab === 'system_diagnostics'
        ? 'Diagnóstico de Sistema'
        : 'Documentación y Versiones';

  return (
    <div className="bg-[#F4F6FA] dark:bg-[#0B0F17] min-h-screen w-full px-4 sm:px-6 lg:px-8 py-5 max-w-none font-sans antialiased text-slate-900 dark:text-slate-100 space-y-5 animate-fade-in">
      {/* 1. Cabecera Limpia + Menú Compacto "Acciones TI" */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-800 dark:text-slate-100">
            Consola de Administración TI y Accesos
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Control jerárquico, administración multi-equipo y políticas de permisos RBAC.
          </p>
        </div>

        {/* Menú desplegable compacto "Acciones TI" */}
        <div className="relative" ref={actionsMenuRef}>
          <button
            type="button"
            onClick={() => setIsActionsMenuOpen((prev) => !prev)}
            className="bg-white dark:bg-[#121826] border border-slate-200/80 dark:border-slate-700 hover:border-blue-300 text-slate-700 dark:text-slate-200 text-xs font-medium px-3.5 py-2 rounded-lg inline-flex items-center gap-2 shadow-2xs transition-colors cursor-pointer"
          >
            <Settings2
              className={`w-3.5 h-3.5 text-slate-500 ${isNormalizing ? 'animate-spin' : ''}`}
            />
            <span>{isNormalizing ? 'Normalizando...' : 'Acciones TI'}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                isActionsMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {isActionsMenuOpen && (
            <div className="absolute right-0 mt-2 w-64 bg-white dark:bg-[#121826] border border-slate-200/80 dark:border-slate-700 rounded-xl shadow-xl py-1.5 z-50">
              <button
                type="button"
                disabled={isNormalizing || isResetting}
                onClick={handleNormalizeDatabase}
                className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.05] flex items-center gap-2.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-blue-600 dark:text-blue-400 ${
                    isNormalizing ? 'animate-spin' : ''
                  }`}
                />
                <span>Sincronizar y Normalizar</span>
              </button>

              {isStrictTI && (
                <button
                  type="button"
                  onClick={() => {
                    setIsActionsMenuOpen(false);
                    setEditingTeam(null);
                    setIsCreateTeamModalOpen(true);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.05] flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Crear Nuevo Equipo</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setIsActionsMenuOpen(false);
                  setIsInviteModalOpen(true);
                }}
                className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.05] flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Send className="w-3.5 h-3.5 text-slate-500" />
                <span>Invitar Usuario</span>
              </button>

              <div className="border-t border-slate-100 dark:border-slate-800 my-1.5" />

              <button
                type="button"
                onClick={() => {
                  setIsActionsMenuOpen(false);
                  setActiveTab('clients_directory');
                }}
                className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.05] flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Building2 className="w-3.5 h-3.5 text-slate-400" />
                <span>Clientes y Empresas</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsActionsMenuOpen(false);
                  setActiveTab('system_diagnostics');
                }}
                className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.05] flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5 text-slate-400" />
                <span>Diagnóstico de Sistema</span>
              </button>

              {isStrictTI && (
                <button
                  type="button"
                  onClick={() => {
                    setIsActionsMenuOpen(false);
                    setActiveTab('docs_versions');
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.05] flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-slate-400" />
                  <span>Documentación y Versiones</span>
                </button>
              )}

              <div className="border-t border-slate-100 dark:border-slate-800 my-1.5" />

              <button
                type="button"
                disabled={isResetting || isNormalizing}
                onClick={() => {
                  setIsActionsMenuOpen(false);
                  setIsCleanSlateModalOpen(true);
                }}
                className="w-full px-3.5 py-2 text-left text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Reinicio Limpio (Clean Slate)</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 2. Barra de Sub-pestañas Planas (Sin scroll horizontal ni saltos desordenados) */}
      <div className="flex flex-wrap items-center gap-6 border-b border-slate-200/80 dark:border-slate-800 mb-5">
        <button
          type="button"
          data-tour="nav-account-requests-tab"
          onClick={() => setActiveTab('account_requests')}
          className={`pb-2.5 text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'account_requests'
              ? 'text-slate-800 dark:text-slate-100 font-semibold border-b-2 border-blue-500'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-medium border-b-2 border-transparent'
          }`}
        >
          <span>Solicitudes de Alta</span>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums ${
              pendingRequestsCount > 0
                ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300'
                : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
            }`}
          >
            {pendingRequestsCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('password_resets')}
          className={`pb-2.5 text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'password_resets'
              ? 'text-slate-800 dark:text-slate-100 font-semibold border-b-2 border-blue-500'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-medium border-b-2 border-transparent'
          }`}
        >
          <span>Restablecer Contraseñas</span>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums ${
              pendingPasswordResetsCount > 0
                ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
            }`}
          >
            {pendingPasswordResetsCount}
          </span>
        </button>

        <button
          type="button"
          data-tour="nav-users-tab"
          onClick={() => setActiveTab('users_permissions')}
          className={`pb-2.5 text-xs transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'users_permissions'
              ? 'text-slate-800 dark:text-slate-100 font-semibold border-b-2 border-blue-500'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-medium border-b-2 border-transparent'
          }`}
        >
          Permisos y Equipos
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('audit_logs')}
          className={`pb-2.5 text-xs transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'audit_logs'
              ? 'text-slate-800 dark:text-slate-100 font-semibold border-b-2 border-blue-500'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-medium border-b-2 border-transparent'
          }`}
        >
          Bitácora de Movimientos
        </button>

        <button
          type="button"
          data-tour="nav-rbac-matrix"
          onClick={() => setActiveTab('rbac_matrix')}
          className={`pb-2.5 text-xs transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'rbac_matrix'
              ? 'text-slate-800 dark:text-slate-100 font-semibold border-b-2 border-blue-500'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-medium border-b-2 border-transparent'
          }`}
        >
          Matriz RBAC
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('supervisor_view')}
          className={`pb-2.5 text-xs transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'supervisor_view'
              ? 'text-slate-800 dark:text-slate-100 font-semibold border-b-2 border-blue-500'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-medium border-b-2 border-transparent'
          }`}
        >
          Proyectos y Tareas
        </button>

        {isSecondaryView && (
          <span className="pb-2.5 text-xs text-slate-800 dark:text-slate-100 font-semibold border-b-2 border-blue-500 inline-flex items-center gap-2 whitespace-nowrap">
            <span>{secondaryViewLabel}</span>
            <button
              type="button"
              onClick={() => setActiveTab('users_permissions')}
              title="Volver a Permisos y Equipos"
              className="text-[11px] font-medium text-blue-600 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>Volver</span>
            </button>
          </span>
        )}
      </div>

      {/* 3. 4 Tarjetas KPI Superiores (Estilo Studio Board con acento superior de 3px) */}
      {!isSecondaryView && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden">
            <div className="h-[3px] w-full bg-gradient-to-r from-blue-500 to-indigo-400" />
            <div className="p-4">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Supervisores
              </span>
              <div className="text-2xl font-semibold text-slate-800 dark:text-slate-100 tabular-nums mt-1">
                {hierarchyAudit.supervisorsCount}
              </div>
              <span className="text-[11px] text-slate-400">Dados de alta en la firma</span>
            </div>
          </div>

          <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden">
            <div className="h-[3px] w-full bg-gradient-to-r from-emerald-400 to-teal-400" />
            <div className="p-4">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Colaboradores Operativos
              </span>
              <div className="text-2xl font-semibold text-slate-800 dark:text-slate-100 tabular-nums mt-1">
                {hierarchyAudit.employeesCount}
              </div>
              <span className="text-[11px] text-slate-400">Vinculados por equipo</span>
            </div>
          </div>

          <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden">
            <div className="h-[3px] w-full bg-gradient-to-r from-orange-400 to-amber-400" />
            <div className="p-4">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Tareas Asignadas
              </span>
              <div className="text-2xl font-semibold text-slate-800 dark:text-slate-100 tabular-nums mt-1">
                {hierarchyAudit.completedTasks} / {hierarchyAudit.totalTasks}
              </div>
              <span className="text-[11px] text-slate-400">Completadas / Totales</span>
            </div>
          </div>

          <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden">
            <div className="h-[3px] w-full bg-gradient-to-r from-pink-500 to-rose-400" />
            <div className="p-4">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Proyectos y Clientes
              </span>
              <div className="text-2xl font-semibold text-slate-800 dark:text-slate-100 tabular-nums mt-1">
                {hierarchyAudit.totalClients} / {hierarchyAudit.totalProjects}
              </div>
              <span className="text-[11px] text-slate-400">Gestión de carteras</span>
            </div>
          </div>
        </div>
      )}

      {/* 4. Contenido de la Pestaña Activa */}
      {activeTab === 'account_requests' && <ITAccountRequestsView />}

      {activeTab === 'password_resets' && <ITPasswordResetRequestsView />}

      {activeTab === 'users_permissions' && (
        <UserPermissionsTable
          onDirectCreateUser={
            isStrictTI ? () => setIsCreateDirectUserOpen(true) : undefined
          }
          onCreateTeam={
            isStrictTI
              ? () => {
                  setEditingTeam(null);
                  setIsCreateTeamModalOpen(true);
                }
              : undefined
          }
          onEditTeam={
            isStrictTI
              ? (team) => {
                  setEditingTeam(team);
                  setIsCreateTeamModalOpen(true);
                }
              : undefined
          }
        />
      )}

      {activeTab === 'audit_logs' && <ExecutiveAuditLogView />}

      {activeTab === 'rbac_matrix' && (
        <div
          data-tour="rbac-save-btn"
          className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden animate-fade-in"
        >
          <div className="h-[3px] w-full bg-gradient-to-r from-blue-500 to-indigo-400" />
          <div className="p-5 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              Política de Control de Acceso Basada en Roles (RBAC)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Matriz organizacional de permisos por módulo y nivel jerárquico.
            </p>
          </div>
          <div className="w-full overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-4">Recurso / Entidad</th>
                  <th className="py-3 px-4">TI (Root)</th>
                  <th className="py-3 px-4">Socio</th>
                  <th className="py-3 px-4">Gerente</th>
                  <th className="py-3 px-4">Supervisor</th>
                  <th className="py-3 px-4">RH</th>
                  <th className="py-3 px-4">Colaborador</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {(Object.keys(RBAC_MATRIX) as Array<keyof typeof RBAC_MATRIX>).map(
                  (resource) => (
                    <tr
                      key={resource}
                      className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono font-semibold text-slate-800 dark:text-slate-100">
                        {resource}
                      </td>
                      <td className="py-3 px-4 text-slate-800 dark:text-slate-100 font-medium">
                        {RBAC_MATRIX[resource].TI.description}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                        {RBAC_MATRIX[resource].Socio.description}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                        {RBAC_MATRIX[resource].Gerente.description}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                        {RBAC_MATRIX[resource].Supervisor.description}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                        {RBAC_MATRIX[resource].RH.description}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                        {RBAC_MATRIX[resource].Colaborador.description}
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'supervisor_view' && <SupervisorDashboard />}

      {activeTab === 'clients_directory' && <ClientsDirectoryView />}

      {activeTab === 'system_diagnostics' && <SystemDiagnostics />}

      {activeTab === 'docs_versions' && isStrictTI && (
        <ITDocumentationVersionsView />
      )}

      {/* Modal de Confirmación para Reinicio Limpio (Clean Slate) */}
      {isCleanSlateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[1px] animate-fade-in">
          <div className="bg-white dark:bg-[#121826] rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden">
            <div className="h-[3px] w-full bg-gradient-to-r from-rose-500 to-orange-400" />
            <div className="p-6 space-y-4">
              <div className="flex items-start gap-3">
                <div className="p-2.5 bg-rose-50 dark:bg-rose-950/60 rounded-xl text-rose-600 dark:text-rose-400">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100">
                    Reinicio Limpio de Base de Datos (Clean Slate)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Esta acción purga todos los datos operativos y reinicia el sistema a su estado inicial.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => !isResetting && setIsCleanSlateModalOpen(false)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-900/60 p-4 rounded-xl border border-slate-200/70 dark:border-slate-800">
                <p className="font-semibold text-slate-800 dark:text-slate-200">
                  Operaciones que se ejecutarán:
                </p>
                <ul className="list-disc list-inside space-y-1 text-slate-500 dark:text-slate-400">
                  <li>
                    <strong>Vaciar colecciones operativas:</strong> tasks, companies, clients, projects, attendance, checkins, time_logs, active_timers, invitations, audit_logs y notifications.
                  </li>
                  <li>
                    <strong>Colección teams:</strong> Preservar exclusivamente el documento <code>team-prueba-01</code> ("Equipo Prueba").
                  </li>
                  <li>
                    <strong>Colección users:</strong> Configurar únicamente las 6 cuentas oficiales, eliminando cualquier usuario residual.
                  </li>
                  <li>
                    <strong>Almacenamiento local:</strong> Limpiar cachés y cronómetros locales.
                  </li>
                </ul>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsCleanSlateModalOpen(false)}
                  disabled={isResetting}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleExecuteCleanSlate}
                  disabled={isResetting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-sm cursor-pointer disabled:opacity-50 transition-colors flex items-center gap-2"
                >
                  {isResetting ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Purgando Base de Datos...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Confirmar Reinicio Limpio</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Invitación (desde menú Acciones TI) */}
      <InviteMemberModal
        isOpen={isInviteModalOpen}
        onClose={() => setIsInviteModalOpen(false)}
      />

      {/* Modal de Creación Directa de Usuario (Exclusivo TI) */}
      {isStrictTI && (
        <CrearUsuarioModal
          isOpen={isCreateDirectUserOpen}
          onClose={() => setIsCreateDirectUserOpen(false)}
        />
      )}

      {/* Modal de Creación / Edición de Equipo (Exclusivo TI) */}
      {isStrictTI && (
        <CrearEquipoModal
          isOpen={isCreateTeamModalOpen}
          onClose={() => {
            setIsCreateTeamModalOpen(false);
            setEditingTeam(null);
          }}
          editingTeam={editingTeam}
        />
      )}
    </div>
  );
}
