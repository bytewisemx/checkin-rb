
import { useState, useMemo, useEffect, useRef } from 'react';
import {
  Search,
  Plus,
  ListTodo,
  ListChecks,
  FileText,
  UserPlus,
  ChevronDown,
  ChevronRight,
  SlidersHorizontal,
  Building2,
} from 'lucide-react';
import { useRayonerStore } from '../../../store/useRayonerStore';
import { useCheckinStore } from '../../../store/useCheckinStore';
import { canCreateOrManageCompanies } from '../../../services/companyService';
import { normalizeRole } from '../../../services/rbac';
import type { Project, TeamMember } from '../../../types/rayoner';
import { CreateCompanyModal } from './CreateCompanyModal';
import { RayonerProjectModal } from './RayonerProjectModal';
import { ProjectTeamAssignmentModal } from './ProjectTeamAssignmentModal';
import { ProjectTasksDrawerModal } from './ProjectTasksDrawerModal';
import { ProjectExecutiveReportModal } from './ProjectExecutiveReportModal';
import { ProjectDetailsDrawer } from './ProjectDetailsDrawer';
import { AuditServiceAccordionView } from './AuditServiceAccordionView';
import { LiveTimerCell } from '../../../components/common/LiveTimerCell';
import { useLiveTeamTimers } from '../../../hooks/useLiveTeamTimers';

interface ProjectsSupervisionTableProps {
  onOpenTaskModal: (taskId?: string | null, projectId?: string | null) => void;
  onSelectProjectForReport?: (projectId: string) => void;
}

export function ProjectsSupervisionTable({
  onOpenTaskModal,
  onSelectProjectForReport: _onSelectProjectForReport,
}: ProjectsSupervisionTableProps) {
  useLiveTeamTimers();
  const {
    projects,
    clients,
    tasks,
    assignments,
    teamMembers,
    taskActualHours,
    activeWorkers,
  } = useRayonerStore();

  const user = useCheckinStore((state) => state.user);
  const canCreateCompany = canCreateOrManageCompanies(user?.role);
  const normRole = normalizeRole(user?.role);
  const isSupervisor = normRole === 'Supervisor';

  // Modales
  const [isCompanyModalOpen, setIsCompanyModalOpen] = useState(false);
  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);
  const [selectedProjectIdForEdit, setSelectedProjectIdForEdit] = useState<string | null>(null);
  const [preselectedClientIdForProject, setPreselectedClientIdForProject] = useState<string | null>(null);

  const [teamAssignmentProject, setTeamAssignmentProject] = useState<Project | null>(null);
  const [tasksDrawerProject, setTasksDrawerProject] = useState<Project | null>(null);
  const [detailsDrawerProject, setDetailsDrawerProject] = useState<Project | null>(null);
  const [reportModalProject, setReportModalProject] = useState<Project | null>(null);

  // 1. Proyectos autorizados para el rol (estricto para Supervisor: solo en los que participa)
  const visibleProjectsForRole = useMemo(() => {
    if (!isSupervisor || !user?.id) return projects;

    const currentUid = user.id;
    const currentEmail = (user.email || '').toLowerCase().trim();

    return projects.filter((project) => {
      // Condición 1: UID incluido explícitamente en project.assignedUserIds, leadUserId, supervisorId, serviceLeadIds o creado por él
      if (project.createdBy === currentUid) return true;
      if (project.leadUserId === currentUid) return true;
      if (project.supervisorId === currentUid) return true;
      if (Array.isArray(project.serviceLeadIds) && project.serviceLeadIds.includes(currentUid)) return true;
      if (Array.isArray(project.readonlyHistoricalUserIds) && project.readonlyHistoricalUserIds.includes(currentUid)) return true;
      if (Array.isArray(project.assignedUserIds) && project.assignedUserIds.includes(currentUid)) return true;
      if (Array.isArray(project.assignedToIds) && project.assignedToIds.includes(currentUid)) return true;
      if (
        Array.isArray(project.assignedUserEmails) &&
        project.assignedUserEmails.some((e) => (e || '').toLowerCase().trim() === currentEmail)
      ) {
        return true;
      }

      // Condición 2: El Supervisor tiene al menos una actividad aplicable asignada dentro de ese proyecto
      const hasAssignedTask = tasks.some((t) => {
        if (t.projectId !== project.id || t.isApplicable === false) return false;
        if (t.leadUserId === currentUid) return true;
        if (t.assignedToId === currentUid || t.assigned_to === currentUid) return true;
        if (Array.isArray(t.assignedToIds) && t.assignedToIds.includes(currentUid)) return true;
        if (Array.isArray(t.assignedUserIds) && t.assignedUserIds.includes(currentUid)) return true;
        if (t.assignedToEmail && t.assignedToEmail.toLowerCase().trim() === currentEmail) return true;
        return false;
      });
      if (hasAssignedTask) return true;

      // Condición 3: Permiso explícito de visualización otorgado por Gerente o TI
      if (Array.isArray(user.allowedClientIds) && user.allowedClientIds.includes(project.clientId)) {
        return true;
      }

      return false;
    });
  }, [projects, tasks, isSupervisor, user]);

  // 2. Empresas visibles: para Supervisor, únicamente las empresas que tengan al menos un proyecto/servicio visible para él
  const availableClients = useMemo(() => {
    if (!isSupervisor) return clients;
    const visibleCompanyIds = new Set(visibleProjectsForRole.map((p) => p.clientId));
    return clients.filter((c) => visibleCompanyIds.has(c.id));
  }, [clients, visibleProjectsForRole, isSupervisor]);

  // Estados de filtros y búsqueda
  const [searchQuery, setSearchQuery] = useState('');
  const [budgetFilter, setBudgetFilter] = useState<'all' | 'overbudget' | 'warning' | 'normal'>('all');
  const [isBudgetPopoverOpen, setIsBudgetPopoverOpen] = useState(false);
  const budgetPopoverRef = useRef<HTMLDivElement>(null);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>('');
  const [companyFilterText, setCompanyFilterText] = useState<string>('');
  const [expandedProjectIds, setExpandedProjectIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!isBudgetPopoverOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (budgetPopoverRef.current && !budgetPopoverRef.current.contains(event.target as Node)) {
        setIsBudgetPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isBudgetPopoverOpen]);

  // Auto-selección por defecto: seleccionar automáticamente la primera empresa disponible al cargar la vista
  useEffect(() => {
    if (availableClients.length > 0) {
      if (!selectedCompanyId || (selectedCompanyId !== 'all' && !availableClients.some((c) => c.id === selectedCompanyId))) {
        setSelectedCompanyId(availableClients[0].id);
      }
    } else if (isSupervisor) {
      setSelectedCompanyId('');
    }
  }, [availableClients, selectedCompanyId, isSupervisor]);

  // Lista de empresas filtradas para el selector si hay más de 8
  const visibleClients = useMemo(() => {
    if (!companyFilterText.trim()) return availableClients;
    const q = companyFilterText.toLowerCase();
    return availableClients.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.commercialName && c.commercialName.toLowerCase().includes(q)) ||
        (c.code && c.code.toLowerCase().includes(q))
    );
  }, [availableClients, companyFilterText]);

  // Conmutador del acordeón de actividades por proyecto
  const toggleProjectExpand = (projectId: string) => {
    setExpandedProjectIds((prev) => {
      const next = new Set(prev);
      if (next.has(projectId)) {
        next.delete(projectId);
      } else {
        next.add(projectId);
      }
      return next;
    });
  };

  // Mapeo y cálculo por proyecto (restringido a proyectos autorizados según el rol)
  const enrichedProjects = useMemo(() => {
    return visibleProjectsForRole.map((project) => {
      const client = clients.find((c) => c.id === project.clientId);
      const projectTasks = tasks.filter((t) => t.projectId === project.id && t.isApplicable !== false);

      // Total de horas consumidas
      const consumedHours = projectTasks.reduce(
        (acc, t) => acc + (taskActualHours[t.id] || 0),
        0
      );
      const budgetHours = project.totalBudgetHours || 1;
      const percent = Math.round((consumedHours / budgetHours) * 100);

      // Estado presupuestal
      const isOverBudget = percent >= 100;
      const isWarning = percent >= 80 && percent < 100;

      // Colaboradores operativos asignados al proyecto (Socio y Gerente tienen acceso y supervisión por default)
      const eligibleOpIds = new Set(
        teamMembers
          .filter((m) => {
            const r = normalizeRole(m.role);
            const rawRole = (m.role || '').toLowerCase();
            const title = (m.roleTitle || '').toLowerCase();
            const email = (m.email || '').toLowerCase();
            const name = (m.name || '').toLowerCase();

            const isSocio =
              r === 'Socio' ||
              rawRole.includes('socio') ||
              rawRole.includes('partner') ||
              title.includes('socio') ||
              title.includes('partner') ||
              email.includes('socio.') ||
              name.includes('socio');

            const isGerente =
              r === 'Gerente' ||
              rawRole.includes('gerent') ||
              rawRole.includes('manager') ||
              title.includes('gerent') ||
              title.includes('manager') ||
              email.includes('gerente.') ||
              name.includes('gerente');

            const isRH =
              r === 'RH' ||
              rawRole.includes('rh') ||
              rawRole.includes('recursos') ||
              title.includes('rh') ||
              title.includes('recursos') ||
              email.includes('rh.');

            const isTI =
              r === 'TI' ||
              rawRole.includes('ti') ||
              rawRole.includes('tecnolog') ||
              rawRole.includes('sistemas') ||
              rawRole.includes('admin') ||
              title.includes('ti') ||
              title.includes('tecnolog') ||
              title.includes('sistemas') ||
              title.includes('admin') ||
              email.includes('ti.');

            return !isSocio && !isGerente && !isRH && !isTI;
          })
          .map((m) => m.id)
      );

      const assignedIds = new Set<string>();
      (project.assignedUserIds || []).forEach((id) => {
        if (eligibleOpIds.has(id)) assignedIds.add(id);
      });
      if (project.leadUserId && eligibleOpIds.has(project.leadUserId)) {
        assignedIds.add(project.leadUserId);
      }
      projectTasks.forEach((t) => {
        if (t.assigned_to && eligibleOpIds.has(t.assigned_to)) assignedIds.add(t.assigned_to);
        const taskAssignees = assignments.filter((a) => a.taskId === t.id);
        taskAssignees.forEach((a) => {
          if (eligibleOpIds.has(a.userId)) assignedIds.add(a.userId);
        });
      });

      const assignedMembers: TeamMember[] = Array.from(assignedIds)
        .map((id) => teamMembers.find((m) => m.id === id))
        .filter((m): m is TeamMember => Boolean(m));

      // Trabajador activo en vivo en este proyecto
      const activeWorker = activeWorkers.find((w) => {
        if (w.projectName === project.name) return true;
        return projectTasks.some((t) => t.id === w.taskId);
      });

      return {
        project,
        client,
        consumedHours,
        budgetHours,
        percent,
        isOverBudget,
        isWarning,
        assignedMembers,
        activeWorker,
      };
    });
  }, [visibleProjectsForRole, clients, tasks, assignments, teamMembers, taskActualHours, activeWorkers]);

  // Filtrado estricto de la tabla por empresa seleccionada, búsqueda y presupuesto
  const filteredProjects = useMemo(() => {
    return enrichedProjects.filter(({ project, client, assignedMembers, percent }) => {
      // 1. Filtrado estricto por empresa seleccionada (salvo que sea 'all')
      if (selectedCompanyId && selectedCompanyId !== 'all') {
        if (project.clientId !== selectedCompanyId) return false;
      }

      // 2. Filtro de búsqueda
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchProject = project.name.toLowerCase().includes(q) || project.code.toLowerCase().includes(q);
        const matchClient =
          client?.name.toLowerCase().includes(q) ||
          client?.commercialName?.toLowerCase().includes(q);
        const matchMember = assignedMembers.some(
          (m) => m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q)
        );
        if (!matchProject && !matchClient && !matchMember) return false;
      }

      // 3. Filtro de presupuesto
      if (budgetFilter === 'overbudget' && percent < 100) return false;
      if (budgetFilter === 'warning' && (percent < 80 || percent >= 100)) return false;
      if (budgetFilter === 'normal' && percent >= 80) return false;

      return true;
    });
  }, [enrichedProjects, selectedCompanyId, searchQuery, budgetFilter]);

  return (
    <div className="w-full space-y-6">
      {/* Barra de Filtros y Acciones Rápidas */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {/* Buscador blanco suave */}
        <div className="relative w-full sm:w-80">
          <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400 pointer-events-none">
            <Search className="w-4 h-4" />
          </span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar proyecto, cliente o colaborador..."
            className="w-full bg-white dark:bg-[#121826] border border-slate-200/80 dark:border-white/[0.08] rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.03)] text-sm py-2 pl-9 pr-3 text-slate-700 dark:text-slate-200 placeholder-slate-400 focus:border-blue-500 outline-none transition-colors"
          />
        </div>

        {/* Filtro y Botones de Acción Compactos */}
        <div className="flex items-center gap-2">
          {/* Popover de Presupuesto */}
          <div className="relative" ref={budgetPopoverRef}>
            <button
              type="button"
              onClick={() => setIsBudgetPopoverOpen((prev) => !prev)}
              title="Filtrar por estado de presupuesto"
              aria-label="Filtrar por estado de presupuesto"
              className={`relative p-2 rounded-lg border transition-colors cursor-pointer ${
                budgetFilter !== 'all'
                  ? 'bg-blue-50 text-blue-600 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30'
                  : 'bg-white dark:bg-[#121826] border-slate-200/80 dark:border-white/[0.08] text-slate-500 hover:text-slate-800 hover:border-slate-300 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
              {budgetFilter !== 'all' && (
                <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-blue-600 dark:bg-blue-400" />
              )}
            </button>

            {isBudgetPopoverOpen && (
              <div className="absolute right-0 mt-1.5 w-52 bg-white dark:bg-[#121826] border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg py-1.5 z-30">
                {[
                  { value: 'all', label: 'Todos los presupuestos' },
                  { value: 'overbudget', label: 'Sobregiro (>100%)' },
                  { value: 'warning', label: 'En observación (≥80%)' },
                  { value: 'normal', label: 'En margen (<80%)' },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setBudgetFilter(opt.value as any);
                      setIsBudgetPopoverOpen(false);
                    }}
                    className={`w-full text-left px-3.5 py-2 text-xs transition-colors cursor-pointer ${
                      budgetFilter === opt.value
                        ? 'font-semibold text-blue-600 bg-blue-50/70 dark:text-blue-300 dark:bg-blue-500/15'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.05]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {canCreateCompany && (
            <button
              type="button"
              data-tour="btn-new-company"
              onClick={() => setIsCompanyModalOpen(true)}
              title="Registrar nueva empresa"
              aria-label="Registrar nueva empresa"
              className="p-2 bg-white dark:bg-[#121826] border border-slate-200/80 dark:border-white/[0.08] text-slate-500 hover:text-slate-800 hover:border-slate-300 dark:text-slate-400 dark:hover:text-white rounded-lg transition-colors cursor-pointer shrink-0"
            >
              <Building2 className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            data-tour="btn-new-project"
            title="Nuevo Servicio"
            onClick={() => {
              setSelectedProjectIdForEdit(null);
              setPreselectedClientIdForProject(
                selectedCompanyId && selectedCompanyId !== 'all' ? selectedCompanyId : (availableClients[0]?.id || null)
              );
              setIsProjectModalOpen(true);
            }}
            className="bg-blue-500 hover:bg-blue-600 text-white text-xs font-medium px-3.5 py-2 rounded-lg shadow-sm transition-colors cursor-pointer inline-flex items-center gap-1.5 shrink-0"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">Servicio</span>
          </button>
        </div>
      </div>

      {/* 1. Barra Horizontal Minimalista de Empresas / Clientes */}
      {availableClients.length > 0 && (
        <div className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/80 dark:border-white/[0.08]">
          <div className="flex items-center gap-6 overflow-x-auto no-scrollbar">
            {/* Pestaña: Todas */}
            <button
              type="button"
              onClick={() => setSelectedCompanyId('all')}
              className={`shrink-0 whitespace-nowrap text-xs pb-2 transition-colors cursor-pointer border-b-2 ${
                selectedCompanyId === 'all'
                  ? 'text-slate-800 dark:text-white font-semibold border-blue-500'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-medium border-transparent'
              }`}
            >
              <span>Todas</span>
              <span className="text-xs text-slate-400 ml-1 tabular-nums font-normal">
                {visibleProjectsForRole.length}
              </span>
            </button>

            {/* Pestañas por Empresa */}
            {visibleClients.map((company) => {
              const isSelected = selectedCompanyId === company.id;
              const companyProjectsCount = visibleProjectsForRole.filter((p) => p.clientId === company.id).length;
              const displayName = company.commercialName || company.name;

              return (
                <button
                  key={company.id}
                  type="button"
                  onClick={() => setSelectedCompanyId(company.id)}
                  className={`shrink-0 whitespace-nowrap text-xs pb-2 transition-colors cursor-pointer border-b-2 ${
                    isSelected
                      ? 'text-slate-800 dark:text-white font-semibold border-blue-500'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-medium border-transparent'
                  }`}
                >
                  <span>{displayName}</span>
                  <span className="text-xs text-slate-400 ml-1 tabular-nums font-normal">
                    {companyProjectsCount}
                  </span>
                </button>
              );
            })}
          </div>

          {availableClients.length > 8 && (
            <div className="relative w-44 pb-1.5 shrink-0">
              <input
                type="text"
                value={companyFilterText}
                onChange={(e) => setCompanyFilterText(e.target.value)}
                placeholder="Filtrar empresas..."
                className="w-full bg-transparent border-b border-slate-200 dark:border-slate-800 text-xs py-1 px-1 text-slate-900 dark:text-slate-100 placeholder-slate-400 outline-none focus:border-blue-500 transition-colors"
              />
            </div>
          )}
        </div>
      )}

      {/* Aviso informativo cuando el Supervisor aún no tiene proyectos asignados */}
      {availableClients.length === 0 && isSupervisor && (
        <div className="p-4 bg-white dark:bg-[#121826] rounded-lg shadow-[0_1px_3px_rgba(15,23,42,0.05)] text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2.5">
          <FileText className="w-4 h-4 text-slate-400 shrink-0" />
          <span>
            No tienes proyectos ni servicios asignados directamente en este momento. Cuando un Gerente o Socio te asigne como Encargado o Colaborador en un servicio, aparecerá aquí automáticamente.
          </span>
        </div>
      )}

      {/* 2. Lista de Proyectos como "Filas-Tarjeta" Elevadas */}
      <div className="w-full pb-16">
        {/* Encabezados sutiles encima de las tarjetas */}
        {filteredProjects.length > 0 && (
          <div className="hidden lg:grid lg:grid-cols-12 gap-4 items-center text-[11px] font-semibold uppercase tracking-wider text-slate-400 px-4 pb-2">
            <div className="lg:col-span-4">Proyecto / Cliente</div>
            <div className="lg:col-span-2">Equipo Asignado</div>
            <div className="lg:col-span-2">Consumo de Horas</div>
            <div className="lg:col-span-1">Estado</div>
            <div className="lg:col-span-2">Actividad en Vivo</div>
            <div className="lg:col-span-1 text-right">Acciones</div>
          </div>
        )}

        <div className="space-y-2.5">
          {filteredProjects.map(
            ({
              project,
              client,
              consumedHours,
              budgetHours,
              percent,
              isOverBudget,
              isWarning,
              assignedMembers,
              activeWorker,
            }) => {
              const isExpanded = expandedProjectIds.has(project.id);

              const bluePalette = [
                'bg-slate-700 text-white dark:bg-slate-600',
                'bg-blue-600 text-white dark:bg-blue-500',
                'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
                'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-200',
              ];

              const formattedConsumed = Number(consumedHours).toFixed(1);
              const formattedBudget = Number(budgetHours).toFixed(1);

              return (
                <div
                  key={project.id}
                  className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_1px_3px_rgba(15,23,42,0.05)] hover:shadow-md dark:border dark:border-white/[0.06] transition-all overflow-hidden"
                >
                  <div className="px-4 py-3.5 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
                    {/* 1. Servicio / Cliente */}
                    <div className="lg:col-span-4 flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => toggleProjectExpand(project.id)}
                        className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 focus:outline-none focus-visible:outline-none transition-colors cursor-pointer shrink-0"
                        title={isExpanded ? 'Ocultar actividades' : 'Ver actividades'}
                      >
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </button>
                      <div
                        className="flex flex-col min-w-0 cursor-pointer"
                        onClick={() => toggleProjectExpand(project.id)}
                        title={`${project.code}${client?.startDate ? ` · Inicio: ${client.startDate}` : ''}`}
                      >
                        <span className="text-[13px] font-semibold text-slate-700 dark:text-slate-100 truncate hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                          {project.name}
                        </span>
                        <span className="text-[12px] text-slate-400 dark:text-slate-500 mt-0.5 truncate">
                          {client?.commercialName || client?.name || 'Empresa'}
                        </span>
                      </div>
                    </div>

                    {/* 2. Equipo Asignado */}
                    <div className="lg:col-span-2 flex items-center">
                      {assignedMembers.length > 0 ? (
                        <div className="flex items-center -space-x-2 shrink-0">
                          {assignedMembers.slice(0, 4).map((m, idx) => {
                            const initials = m.name
                              .split(' ')
                              .map((n) => n[0])
                              .slice(0, 2)
                              .join('')
                              .toUpperCase();
                            const colorClass = bluePalette[idx % bluePalette.length];
                            const photo = m.photoURL || (m as any).avatarUrl;

                            return (
                              <div
                                key={m.id}
                                title={`${m.name} (${m.roleTitle || 'Colaborador'})`}
                                className={`relative w-7 h-7 rounded-full ring-2 ring-white dark:ring-[#121826] flex items-center justify-center text-[10px] font-semibold flex-shrink-0 overflow-hidden select-none ${!photo ? colorClass : 'bg-white'}`}
                              >
                                {photo ? (
                                  <img
                                    src={photo}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full rounded-full object-cover"
                                    alt={m.name}
                                  />
                                ) : (
                                  <span>{initials}</span>
                                )}
                              </div>
                            );
                          })}
                          {assignedMembers.length > 4 && (
                            <div className="relative w-7 h-7 rounded-full ring-2 ring-white dark:ring-[#121826] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center text-[10px] font-semibold">
                              +{assignedMembers.length - 4}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-300 dark:text-slate-600">—</span>
                      )}
                    </div>

                    {/* 3. Consumo de Horas */}
                    <div className="lg:col-span-2" data-tour="project-card-metrics">
                      <div className="w-full max-w-[200px]">
                        <div className="flex justify-between items-center text-xs mb-1 tabular-nums">
                          <span className="font-medium text-slate-700 dark:text-slate-200">
                            {formattedConsumed}h / {formattedBudget}h
                          </span>
                          <span
                            className={`font-semibold ${
                              isOverBudget
                                ? 'text-rose-600 dark:text-rose-400'
                                : isWarning
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {percent}%
                          </span>
                        </div>
                        <div className="w-full bg-slate-100 dark:bg-white/[0.06] rounded-full h-1.5 overflow-hidden">
                          <div
                            className={`h-1.5 rounded-full transition-all duration-300 ${
                              isOverBudget
                                ? 'bg-rose-500'
                                : isWarning
                                  ? 'bg-amber-400'
                                  : 'bg-blue-500'
                            }`}
                            style={{ width: `${Math.min(percent, 100)}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* 4. Estado (Pill compacto estilo Studio Board) */}
                    <div className="lg:col-span-1 whitespace-nowrap">
                      {isOverBudget ? (
                        <span className="inline-flex items-center text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300">
                          Atrasado
                        </span>
                      ) : isWarning ? (
                        <span className="inline-flex items-center text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300">
                          En observación
                        </span>
                      ) : (project as any).status === 'completed' ? (
                        <span className="inline-flex items-center text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300">
                          Completado
                        </span>
                      ) : (
                        <span className="inline-flex items-center text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300">
                          En curso
                        </span>
                      )}
                    </div>

                    {/* 5. Actividad en Vivo */}
                    <div className="lg:col-span-2">
                      {activeWorker ? (
                        <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-blue-50/80 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 text-xs font-medium">
                          <span className="font-medium truncate max-w-[115px]" title={activeWorker.userName}>
                            {activeWorker.userName}
                          </span>
                          <span className="opacity-40">·</span>
                          <LiveTimerCell
                            startedAt={activeWorker.startedAt || activeWorker.startedAtMs}
                            accumulatedSeconds={activeWorker.accumulatedSeconds || 0}
                            isRunning={activeWorker.isRunning !== false}
                          />
                        </div>
                      ) : (
                        <span className="text-xs text-slate-300 dark:text-slate-600">—</span>
                      )}
                    </div>

                    {/* 6. Acciones (3 botones circulares sutiles) */}
                    <div className="lg:col-span-1 flex items-center lg:justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setTeamAssignmentProject(project)}
                        className="w-7 h-7 rounded-full border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-blue-600 hover:border-blue-300 hover:bg-blue-50/50 dark:hover:bg-white/[0.06] flex items-center justify-center transition-colors cursor-pointer"
                        title="Asignar equipo"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setTasksDrawerProject(project)}
                        className="w-7 h-7 rounded-full border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-blue-600 hover:border-blue-300 hover:bg-blue-50/50 dark:hover:bg-white/[0.06] flex items-center justify-center transition-colors cursor-pointer"
                        title="Plan de actividades"
                      >
                        <ListChecks className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setDetailsDrawerProject(project)}
                        className="w-7 h-7 rounded-full border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-blue-600 hover:border-blue-300 hover:bg-blue-50/50 dark:hover:bg-white/[0.06] flex items-center justify-center transition-colors cursor-pointer"
                        title="Detalles del proyecto"
                      >
                        <FileText className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Acordeón Desplegado Integrado */}
                  {isExpanded && (
                    <div className="bg-slate-50/70 dark:bg-white/[0.02] border-t border-slate-100 dark:border-white/[0.06] p-4">
                      <AuditServiceAccordionView
                        project={project}
                        onOpenTaskModal={onOpenTaskModal}
                      />
                    </div>
                  )}
                </div>
              );
            }
          )}

          {/* Estado vacío adaptativo según contexto */}
          {filteredProjects.length === 0 && (
            <div className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_1px_3px_rgba(15,23,42,0.05)] text-center py-12 px-4">
              {selectedCompanyId && selectedCompanyId !== 'all' ? (
                <div className="max-w-md mx-auto space-y-3">
                  <div className="w-10 h-10 rounded-full bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300 flex items-center justify-center mx-auto">
                    <ListTodo className="w-5 h-5" />
                  </div>
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {isSupervisor
                      ? 'No tienes proyectos ni servicios asignados en esta empresa'
                      : 'Esta empresa aún no tiene proyectos o servicios registrados'}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {isSupervisor
                      ? 'Puedes crear un nuevo servicio como líder operativo o esperar a ser asignado por un Gerente o Socio.'
                      : 'Crea el primer servicio para comenzar a registrar actividades, horas y supervisión de equipo.'}
                  </p>
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedProjectIdForEdit(null);
                        setPreselectedClientIdForProject(selectedCompanyId);
                        setIsProjectModalOpen(true);
                      }}
                      className="bg-blue-500 hover:bg-blue-600 text-white text-xs font-medium px-3.5 py-2 rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0" />
                      <span>Crear Primer Servicio</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 text-slate-400 text-xs">
                  <div>
                    {isSupervisor
                      ? 'No tienes proyectos ni servicios asignados actualmente.'
                      : projects.length === 0
                      ? clients.length === 0
                        ? 'No hay empresas ni proyectos registrados.'
                        : 'No hay proyectos registrados.'
                      : 'No se encontraron proyectos con los criterios de búsqueda o filtro seleccionados.'}
                  </div>
                  {projects.length === 0 && clients.length === 0 && canCreateCompany && (
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={() => setIsCompanyModalOpen(true)}
                        className="text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium px-3 py-2 rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <Plus className="w-3.5 h-3.5 shrink-0" />
                        <span>Nueva Empresa</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Botón Flotante Circular (FAB +) Consistente con el Kanban */}
      <button
        type="button"
        onClick={() => {
          setSelectedProjectIdForEdit(null);
          setPreselectedClientIdForProject(
            selectedCompanyId && selectedCompanyId !== 'all' ? selectedCompanyId : (availableClients[0]?.id || null)
          );
          setIsProjectModalOpen(true);
        }}
        title="Nuevo Servicio"
        aria-label="Nuevo Servicio"
        className="fixed bottom-6 right-6 w-12 h-12 rounded-full bg-blue-500 hover:bg-blue-600 text-white shadow-lg flex items-center justify-center transition-transform hover:scale-105 cursor-pointer z-40"
      >
        <Plus className="w-5 h-5" />
      </button>

      {/* Modal Sobrio para Alta de Empresa / Cliente (Solo Socio, Gerente y TI) */}
      <CreateCompanyModal
        isOpen={isCompanyModalOpen}
        onClose={() => setIsCompanyModalOpen(false)}
      />

      {/* Modal para Crear o Editar Proyecto */}
      <RayonerProjectModal
        isOpen={isProjectModalOpen}
        onClose={() => {
          setIsProjectModalOpen(false);
          setSelectedProjectIdForEdit(null);
          setPreselectedClientIdForProject(null);
        }}
        projectId={selectedProjectIdForEdit}
        initialClientId={preselectedClientIdForProject}
      />

      {/* Modal para Asignar / Gestionar Equipo del Proyecto */}
      <ProjectTeamAssignmentModal
        isOpen={Boolean(teamAssignmentProject)}
        onClose={() => setTeamAssignmentProject(null)}
        project={teamAssignmentProject}
      />

      {/* Drawer para Ver Desglose de Tareas */}
      <ProjectTasksDrawerModal
        isOpen={Boolean(tasksDrawerProject)}
        onClose={() => setTasksDrawerProject(null)}
        project={tasksDrawerProject}
        onOpenTaskModal={onOpenTaskModal}
      />

      {/* Modal de Reporte Ejecutivo */}
      <ProjectExecutiveReportModal
        isOpen={Boolean(reportModalProject)}
        onClose={() => setReportModalProject(null)}
        project={reportModalProject}
      />

      {/* Drawer Lateral de Detalles del Proyecto */}
      <ProjectDetailsDrawer
        isOpen={Boolean(detailsDrawerProject)}
        onClose={() => setDetailsDrawerProject(null)}
        project={detailsDrawerProject}
        client={clients.find((c) => c.id === detailsDrawerProject?.clientId) || null}
        projectTasks={tasks.filter((t) => t.projectId === detailsDrawerProject?.id && t.isApplicable !== false)}
        teamMembers={teamMembers}
        onOpenTasksDrawer={() => {
          if (detailsDrawerProject) {
            setTasksDrawerProject(detailsDrawerProject);
          }
        }}
      />
    </div>
  );
}
