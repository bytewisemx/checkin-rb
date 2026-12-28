import { useState, useMemo, useEffect, useRef } from 'react';
import {
  CheckSquare,
  Plus,
  X,
  Search,
  ArrowRight,
  Clock,
} from 'lucide-react';
import { useRayonerStore } from '../../store/useRayonerStore';
import { useCheckinStore } from '../../store/useCheckinStore';
import { doesTaskBelongToUser } from '../../services/taskService';
import { formatMinutesSexagesimal } from '../../services/attendanceService';
import { auth } from '../../services/firebase';
import { normalizeRole } from '../../services/rbac';
import { DurationPicker } from '../../components/common/DurationPicker';

interface StartTaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTaskAndStart: (taskId: string | null) => void;
}

type FilterChip = 'todas' | 'asignadas' | 'en_proceso';

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function getClientPrefix(name: string): string {
  const cleaned = name.replace(/[^A-Za-zÀ-ÿ0-9]/g, '').toUpperCase();
  return cleaned.slice(0, 2) || 'EM';
}

export function StartTaskModal({
  isOpen,
  onClose,
  onSelectTaskAndStart,
}: StartTaskModalProps) {
  const {
    clients,
    projects,
    tasks,
    assignments,
    teamMembers,
    createAndAssignTask,
  } = useRayonerStore();

  const user = useCheckinStore((state) => state.user);
  const addToast = useCheckinStore((state) => state.addToast);

  // Obtener el perfil del colaborador en Rayoner
  const currentMember = useMemo(() => {
    if (!user) return null;
    return (
      teamMembers.find(
        (m) =>
          m.id === user.id ||
          (user.email && m.email.toLowerCase() === user.email.toLowerCase())
      ) || null
    );
  }, [user, teamMembers]);

  // Identidad unificada del colaborador (id, uid Firebase, memberId y email)
  const userIdentity = useMemo(
    () => ({
      id: user?.id || null,
      uid: auth?.currentUser?.uid || null,
      memberId: currentMember?.id || null,
      email: user?.email || currentMember?.email || null,
    }),
    [user?.id, user?.email, currentMember?.id, currentMember?.email]
  );

  // Rol normalizado: Socio, Gerente y TI visualizan todas las actividades activas por defecto
  const effectiveRole = normalizeRole(user?.role || currentMember?.role);
  const isExecutiveRole =
    effectiveRole === 'Socio' ||
    effectiveRole === 'Gerente' ||
    effectiveRole === 'TI';

  // Tareas específicamente asignadas al usuario actual
  const myAssignedTaskIds = useMemo(() => {
    if (!user && !currentMember) return [];
    const fromAssignments = assignments
      .filter(
        (a) =>
          (user?.id && a.userId === user.id) ||
          (currentMember && a.userId === currentMember.id) ||
          (auth?.currentUser?.uid && a.userId === auth.currentUser.uid)
      )
      .map((a) => a.taskId);
    const assignedSet = new Set(fromAssignments);
    const matched = tasks
      .filter((t) => doesTaskBelongToUser(t, userIdentity, assignedSet))
      .map((t) => t.id);
    return Array.from(new Set([...fromAssignments, ...matched]));
  }, [assignments, tasks, user, currentMember, userIdentity]);

  // Tareas disponibles para este usuario
  const availableTasks = useMemo(() => {
    if (isExecutiveRole) {
      return tasks.filter(
        (t) =>
          t.isActive !== false &&
          t.isApplicable !== false &&
          t.status !== 'completed'
      );
    }
    return tasks.filter(
      (t) =>
        myAssignedTaskIds.includes(t.id) &&
        t.isActive !== false &&
        t.isApplicable !== false &&
        t.status !== 'completed'
    );
  }, [tasks, myAssignedTaskIds, isExecutiveRole]);

  // Clientes permitidos
  const allowedClientIds = useMemo(() => {
    if (isExecutiveRole) {
      return clients.map((c) => c.id);
    }
    const ids = new Set<string>(currentMember?.allowedClientIds || []);
    availableTasks.forEach((t) => {
      if (t.companyId) ids.add(t.companyId);
      const proj = projects.find((p) => p.id === t.projectId);
      if (proj?.clientId) ids.add(proj.clientId);
    });
    return Array.from(ids);
  }, [currentMember, availableTasks, projects, isExecutiveRole, clients]);

  // Proyectos disponibles para creación rápida
  const allowedProjects = useMemo(() => {
    if (isExecutiveRole) {
      return projects.filter((p) => p.isActive !== false);
    }
    const directProjectIds = new Set(
      availableTasks.map((t) => t.projectId).filter(Boolean)
    );
    return projects.filter(
      (p) =>
        p.isActive !== false &&
        (allowedClientIds.includes(p.clientId) || directProjectIds.has(p.id))
    );
  }, [projects, allowedClientIds, availableTasks, isExecutiveRole]);

  // Preselección inteligente (última tarea cronometrada o primera disponible)
  const smartPreselectedTask = useMemo(() => {
    if (availableTasks.length === 0) return null;
    const userId = user?.id || currentMember?.id;
    if (userId) {
      const storedLastId = localStorage.getItem(`rb_active_task_id_${userId}`);
      if (storedLastId) {
        const found = availableTasks.find((t) => t.id === storedLastId);
        if (found) return found;
      }
    }
    return availableTasks[0] || null;
  }, [availableTasks, currentMember?.id, user?.id]);

  // Estados locales
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(
    smartPreselectedTask?.id || null
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [statusChip, setStatusChip] = useState<FilterChip>('todas');
  const [companyFilter, setCompanyFilter] = useState<string>('all');

  // Modo creación rápida de tarea
  const [isCreatingTask, setIsCreatingTask] = useState(false);
  const [newTaskProjectId, setNewTaskProjectId] = useState<string>(
    allowedProjects[0]?.id || ''
  );
  const [newTaskName, setNewTaskName] = useState('');
  const [newTaskMinutes, setNewTaskMinutes] = useState<number>(240);

  const wasOpenRef = useRef(false);

  // Reiniciar estado limpio únicamente al abrir el modal
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setSelectedTaskId(smartPreselectedTask?.id || null);
      setSearchQuery('');
      setStatusChip('todas');
      setCompanyFilter('all');
      setIsCreatingTask(false);
      setNewTaskName('');
      setNewTaskMinutes(240);
      if (allowedProjects.length > 0) {
        setNewTaskProjectId(allowedProjects[0].id);
      }
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, smartPreselectedTask, allowedProjects]);

  useEffect(() => {
    if (isOpen && !selectedTaskId && smartPreselectedTask?.id) {
      setSelectedTaskId(smartPreselectedTask.id);
    }
  }, [isOpen, selectedTaskId, smartPreselectedTask?.id]);

  // Opciones únicas de empresas presentes en las tareas disponibles
  const companyOptions = useMemo(() => {
    const map = new Map<string, string>();
    availableTasks.forEach((task) => {
      const project = projects.find((p) => p.id === task.projectId);
      const clientId = project?.clientId || task.companyId || 'general';
      const client = clients.find((c) => c.id === clientId);
      const clientName =
        client?.commercialName || client?.name || task.companyName || 'Empresa';
      if (!map.has(clientId)) {
        map.set(clientId, clientName);
      }
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [availableTasks, projects, clients]);

  // Contadores para los chips de filtro
  const chipCounts = useMemo(() => {
    let asignadas = 0;
    let enProceso = 0;
    const assignedSet = new Set(myAssignedTaskIds);
    const currentAuthUid = auth?.currentUser?.uid;

    availableTasks.forEach((task) => {
      const isDirectlyAssigned =
        assignedSet.has(task.id) ||
        (user?.id && task.leadUserId === user.id) ||
        (currentMember?.id && task.leadUserId === currentMember.id) ||
        (currentAuthUid && task.leadUserId === currentAuthUid);

      if (isDirectlyAssigned) asignadas += 1;
      if (task.status === 'in_progress' || task.status === 'progress') {
        enProceso += 1;
      }
    });

    return {
      todas: availableTasks.length,
      asignadas,
      enProceso,
    };
  }, [availableTasks, myAssignedTaskIds, user?.id, currentMember?.id]);

  // Filtrado de tareas por buscador, chip de estado y empresa
  const filteredTasks = useMemo(() => {
    const normalizedSearch = normalizeSearchText(searchQuery);
    const assignedSet = new Set(myAssignedTaskIds);
    const currentAuthUid = auth?.currentUser?.uid;

    return availableTasks.filter((task) => {
      const project = projects.find((p) => p.id === task.projectId);
      const clientId = project?.clientId || task.companyId || 'general';
      const client = clients.find((c) => c.id === clientId);
      const clientName =
        client?.commercialName || client?.name || task.companyName || 'Empresa';
      const projectName = project?.name || task.projectName || 'Proyecto General';

      if (companyFilter !== 'all' && clientId !== companyFilter) {
        return false;
      }

      if (statusChip === 'asignadas') {
        const isAssigned =
          assignedSet.has(task.id) ||
          (user?.id && task.leadUserId === user.id) ||
          (currentMember?.id && task.leadUserId === currentMember.id) ||
          (currentAuthUid && task.leadUserId === currentAuthUid);
        if (!isAssigned) return false;
      } else if (statusChip === 'en_proceso') {
        if (task.status !== 'in_progress' && task.status !== 'progress') {
          return false;
        }
      }

      if (!normalizedSearch) return true;

      const haystack = normalizeSearchText(
        [
          task.procedimiento || '',
          task.name || '',
          task.title || '',
          task.papelTrabajo || '',
          task.rubro || '',
          clientName,
          projectName,
          project?.code || '',
        ].join(' ')
      );

      return haystack.includes(normalizedSearch);
    });
  }, [
    availableTasks,
    searchQuery,
    statusChip,
    companyFilter,
    projects,
    clients,
    myAssignedTaskIds,
    user?.id,
    currentMember?.id,
  ]);

  // Agrupación jerárquica limpia por Empresa -> Proyecto -> Rubro -> Actividades
  const groupedTasksTree = useMemo(() => {
    type GroupedTask = {
      task: (typeof filteredTasks)[0];
    };

    const tree = new Map<
      string,
      {
        clientId: string;
        clientName: string;
        projects: Map<
          string,
          {
            projectId: string;
            projectName: string;
            rubros: Map<
              string,
              {
                rubroName: string;
                tasks: GroupedTask[];
              }
            >;
          }
        >;
      }
    >();

    filteredTasks.forEach((task) => {
      const project = projects.find((p) => p.id === task.projectId);
      const clientId = project?.clientId || task.companyId || 'general';
      const client = clients.find((c) => c.id === clientId);
      const clientName =
        client?.commercialName || client?.name || task.companyName || 'Empresa';

      const projectId = task.projectId || 'general_project';
      const projectName = project?.name || task.projectName || 'Proyecto General';

      const rubroName = task.rubro
        ? typeof task.rubroNumber === 'number' && task.rubroNumber === 0
          ? '0. Planeación General y Cierre'
          : typeof task.rubroNumber === 'number'
            ? `${task.rubroNumber}. ${task.rubro}`
            : task.rubro
        : 'Actividades del Proyecto';

      if (!tree.has(clientId)) {
        tree.set(clientId, {
          clientId,
          clientName,
          projects: new Map(),
        });
      }
      const cObj = tree.get(clientId)!;

      if (!cObj.projects.has(projectId)) {
        cObj.projects.set(projectId, {
          projectId,
          projectName,
          rubros: new Map(),
        });
      }
      const pObj = cObj.projects.get(projectId)!;

      if (!pObj.rubros.has(rubroName)) {
        pObj.rubros.set(rubroName, {
          rubroName,
          tasks: [],
        });
      }
      pObj.rubros.get(rubroName)!.tasks.push({ task });
    });

    return Array.from(tree.values()).map((c) => ({
      ...c,
      projects: Array.from(c.projects.values()).map((p) => ({
        ...p,
        rubros: Array.from(p.rubros.values()),
      })),
    }));
  }, [filteredTasks, projects, clients]);

  if (!isOpen) return null;

  const handleCreateAndSelectTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskName.trim()) {
      addToast('Ingresa un nombre para la nueva tarea', 'error');
      return;
    }
    if (!newTaskProjectId) {
      addToast('Selecciona un proyecto asignado', 'error');
      return;
    }

    const userId = currentMember?.id || user?.id || 'usr-ana';
    const userName = currentMember?.name || user?.name || 'Colaborador';
    const plannedHoursNumeric = Number((newTaskMinutes / 60).toFixed(4));

    const createdId = createAndAssignTask(
      newTaskProjectId,
      newTaskName.trim(),
      plannedHoursNumeric,
      userId,
      userName
    );

    addToast(`Tarea "${newTaskName.trim()}" creada y asignada`, 'success');
    setIsCreatingTask(false);
    setSelectedTaskId(createdId);
    onSelectTaskAndStart(createdId);
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 backdrop-blur-[1px] p-4 animate-fade-in font-sans antialiased">
      <div className="max-w-2xl w-full max-h-[85vh] flex flex-col bg-[#F4F6FA] dark:bg-slate-950 rounded-2xl shadow-2xl overflow-hidden">
        {/* Barra superior de acento de 3px */}
        <div className="h-[3px] w-full bg-gradient-to-r from-blue-500 to-indigo-400 shrink-0" />

        {/* Cabecera limpia */}
        <div className="bg-white dark:bg-[#121826] border-b border-slate-100 dark:border-slate-800 px-5 py-3.5 shrink-0 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold text-slate-800 dark:text-slate-100">
              Inicio Rápido de Jornada
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isCreatingTask
                ? 'Crea una actividad nueva y vincúlala al cronómetro'
                : 'Selecciona la tarea que vas a cronometrar'}
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {!isCreatingTask ? (
              <button
                type="button"
                onClick={() => setIsCreatingTask(true)}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Crear nueva tarea</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsCreatingTask(false)}
                className="text-xs font-medium text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 transition-colors cursor-pointer"
              >
                Volver a la lista
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 inline-flex items-center justify-center transition-colors cursor-pointer"
              title="Cerrar"
              aria-label="Cerrar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Buscador y filtros fijos (solo en vista de lista cuando hay tareas) */}
        {!isCreatingTask && availableTasks.length > 0 && (
          <div className="bg-[#F4F6FA] dark:bg-slate-950 border-b border-slate-200/70 dark:border-slate-800 px-5 py-3 space-y-2.5 shrink-0">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="relative flex-1 flex items-center">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar tarea, empresa o proyecto..."
                  className="w-full bg-white dark:bg-[#121826] border border-slate-200/80 dark:border-slate-700 focus:border-blue-400 dark:focus:border-blue-500 focus:outline-none rounded-lg pl-8 pr-8 py-2 text-xs text-slate-700 dark:text-slate-200 placeholder-slate-400 transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Limpiar búsqueda"
                    className="absolute right-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {companyOptions.length > 1 && (
                <select
                  value={companyFilter}
                  onChange={(e) => setCompanyFilter(e.target.value)}
                  aria-label="Filtrar por empresa"
                  className="bg-white dark:bg-[#121826] border border-slate-200/80 dark:border-slate-700 focus:border-blue-400 focus:outline-none rounded-lg px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 sm:max-w-[200px] truncate cursor-pointer"
                >
                  <option value="all">Todas las empresas</option>
                  {companyOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setStatusChip('todas')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer tabular-nums ${
                    statusChip === 'todas'
                      ? 'bg-blue-600 text-white font-semibold'
                      : 'bg-white dark:bg-[#121826] text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 hover:border-blue-300'
                  }`}
                >
                  Todas ({chipCounts.todas})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusChip('asignadas')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer tabular-nums ${
                    statusChip === 'asignadas'
                      ? 'bg-blue-600 text-white font-semibold'
                      : 'bg-white dark:bg-[#121826] text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 hover:border-blue-300'
                  }`}
                >
                  Asignadas ({chipCounts.asignadas})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusChip('en_proceso')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer tabular-nums ${
                    statusChip === 'en_proceso'
                      ? 'bg-blue-600 text-white font-semibold'
                      : 'bg-white dark:bg-[#121826] text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 hover:border-blue-300'
                  }`}
                >
                  En Proceso ({chipCounts.enProceso})
                </button>
              </div>

              <span className="text-[11px] text-slate-400 tabular-nums">
                {filteredTasks.length} de {availableTasks.length} tareas
              </span>
            </div>
          </div>
        )}

        {/* Área central con scroll amplio */}
        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2.5">
          {!isCreatingTask ? (
            availableTasks.length === 0 ? (
              <div className="bg-white dark:bg-[#121826] border border-slate-200/80 dark:border-slate-800 rounded-xl p-6 text-center space-y-3 my-4">
                <CheckSquare className="w-7 h-7 text-blue-500 mx-auto" />
                <div>
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    Jornada General (Sin tarea específica asignada)
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto leading-relaxed">
                    Aún no tienes actividades asignadas. Puedes iniciar tu jornada en modo general o crear una nueva tarea si cuentas con proyectos habilitados.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectTaskAndStart(null)}
                  className="bg-blue-500 hover:bg-blue-600 text-white text-xs font-semibold py-2.5 px-5 rounded-lg shadow-sm transition-colors cursor-pointer"
                >
                  Iniciar Jornada General
                </button>
              </div>
            ) : filteredTasks.length === 0 ? (
              <div className="py-12 text-center space-y-2.5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  No se encontraron tareas con esos criterios de búsqueda.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setStatusChip('todas');
                    setCompanyFilter('all');
                  }}
                  className="text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Limpiar filtros
                </button>
              </div>
            ) : (
              groupedTasksTree.map((comp, compIdx) => {
                const prefix = getClientPrefix(comp.clientName);

                return (
                  <div
                    key={comp.clientId}
                    className={
                      compIdx > 0
                        ? 'pt-4 mt-2 border-t border-slate-200/80 dark:border-slate-800 space-y-3'
                        : 'space-y-3'
                    }
                  >
                    {/* Encabezado plano de Empresa */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {prefix} · {comp.clientName}
                      </span>
                    </div>

                    {/* Proyectos dentro de la empresa */}
                    {comp.projects.map((proj, projIdx) => (
                      <div
                        key={proj.projectId}
                        className={
                          projIdx > 0
                            ? 'pt-3 border-t border-slate-200/60 dark:border-slate-800/80 space-y-2.5'
                            : 'space-y-2.5'
                        }
                      >
                        {/* Encabezado plano de Proyecto */}
                        <div className="text-[11px] font-medium text-slate-400 dark:text-slate-400 uppercase tracking-wide">
                          {proj.projectName}
                        </div>

                        {/* Rubros y tarjetas */}
                        {proj.rubros.map((rubro) => (
                          <div key={rubro.rubroName} className="space-y-2">
                            {proj.rubros.length > 1 ||
                            rubro.rubroName !== 'Actividades del Proyecto' ? (
                              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 pt-0.5">
                                {rubro.rubroName}{' '}
                                <span className="text-slate-400 tabular-nums">
                                  ({rubro.tasks.length})
                                </span>
                              </div>
                            ) : null}

                            <div className="space-y-2">
                              {rubro.tasks.map(({ task }) => {
                                const isSelected = selectedTaskId === task.id;
                                const isDirectlyAssigned = myAssignedTaskIds.includes(
                                  task.id
                                );
                                const isLead =
                                  (user?.id && task.leadUserId === user.id) ||
                                  (currentMember?.id &&
                                    task.leadUserId === currentMember.id);
                                const isInProgress =
                                  task.status === 'in_progress' ||
                                  task.status === 'progress';
                                const taskPlannedMin =
                                  task.plannedMinutes ??
                                  Math.round((task.plannedHours || 0) * 60);

                                return (
                                  <button
                                    key={task.id}
                                    type="button"
                                    onClick={() => setSelectedTaskId(task.id)}
                                    className={`w-full rounded-xl p-3.5 text-left transition-all cursor-pointer flex items-start justify-between gap-3 ${
                                      isSelected
                                        ? 'bg-blue-50/80 dark:bg-blue-950/50 border border-blue-500 ring-1 ring-blue-500/30'
                                        : 'bg-white dark:bg-[#121826] border border-slate-200/80 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-500/60'
                                    }`}
                                  >
                                    <div className="flex items-start gap-3 min-w-0 flex-1">
                                      {/* Radio button limpio */}
                                      <span
                                        className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                                          isSelected
                                            ? 'border-blue-600 bg-blue-600'
                                            : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-transparent'
                                        }`}
                                      >
                                        {isSelected && (
                                          <span className="w-1.5 h-1.5 rounded-full bg-white" />
                                        )}
                                      </span>

                                      <div className="min-w-0 flex-1">
                                        <div
                                          className={`text-[13px] font-semibold leading-snug ${
                                            isSelected
                                              ? 'text-blue-950 dark:text-blue-100'
                                              : 'text-slate-800 dark:text-slate-100'
                                          }`}
                                        >
                                          {task.procedimiento || task.name || task.title}
                                        </div>

                                        {(task.fase ||
                                          isLead ||
                                          isDirectlyAssigned ||
                                          isInProgress) && (
                                          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                            {task.fase && (
                                              <span className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-medium px-2 py-0.5 rounded-md">
                                                Fase {task.fase}
                                              </span>
                                            )}

                                            {isLead && (
                                              <span className="bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 text-[10px] font-medium px-2 py-0.5 rounded-md">
                                                Responsable
                                              </span>
                                            )}

                                            {!isLead && isDirectlyAssigned && (
                                              <span className="bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-300 text-[10px] font-medium px-2 py-0.5 rounded-md">
                                                Asignada
                                              </span>
                                            )}

                                            {isInProgress && (
                                              <span className="bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-medium px-2 py-0.5 rounded-md">
                                                En Proceso
                                              </span>
                                            )}
                                          </div>
                                        )}

                                        {task.papelTrabajo && (
                                          <div className="text-[11px] text-slate-400 dark:text-slate-400 italic truncate mt-1">
                                            PT: {task.papelTrabajo}
                                          </div>
                                        )}
                                      </div>
                                    </div>

                                    <div className="shrink-0 pt-0.5">
                                      <span
                                        className={`inline-flex items-center gap-1 text-xs font-semibold tabular-nums whitespace-nowrap ${
                                          isSelected
                                            ? 'text-blue-700 dark:text-blue-300'
                                            : 'text-slate-600 dark:text-slate-300'
                                        }`}
                                      >
                                        <Clock className="w-3 h-3 opacity-70" />
                                        {formatMinutesSexagesimal(taskPlannedMin)}
                                      </span>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                );
              })
            )
          ) : (
            /* Subvista limpia de creación rápida */
            <form
              id="quick-create-task-form"
              onSubmit={handleCreateAndSelectTask}
              className="bg-white dark:bg-[#121826] border border-slate-200/80 dark:border-slate-800 rounded-xl p-5 space-y-4 my-1"
            >
              <div>
                <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  Nueva actividad rápida
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Se asignará a tu perfil y comenzará a cronometrarse al guardar.
                </p>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1.5">
                  Proyecto / Servicio *
                </label>
                <select
                  value={newTaskProjectId}
                  onChange={(e) => setNewTaskProjectId(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 rounded-lg font-medium text-slate-700 dark:text-slate-200 focus:border-blue-400 focus:outline-none"
                >
                  {allowedProjects.length === 0 ? (
                    <option value="">Sin proyectos disponibles</option>
                  ) : (
                    allowedProjects.map((p) => {
                      const client = clients.find((c) => c.id === p.clientId);
                      return (
                        <option key={p.id} value={p.id}>
                          {client?.commercialName || client?.name || 'Cliente'} — {p.name}
                        </option>
                      );
                    })
                  )}
                </select>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1.5">
                  Nombre de la actividad *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Revisión y validación de asientos de ajuste..."
                  value={newTaskName}
                  onChange={(e) => setNewTaskName(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-400 focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Tiempo presupuestado
                  </label>
                  <span className="text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                    {formatMinutesSexagesimal(newTaskMinutes)}
                  </span>
                </div>
                <DurationPicker
                  totalMinutes={newTaskMinutes}
                  onChange={(nextMin) => setNewTaskMinutes(Math.max(15, nextMin))}
                  showDifference={false}
                />
              </div>
            </form>
          )}
        </div>

        {/* Pie fijo limpio */}
        {!isCreatingTask && availableTasks.length > 0 && (
          <div className="bg-white dark:bg-[#121826] border-t border-slate-100 dark:border-slate-800 px-5 py-3.5 shrink-0 space-y-2">
            <button
              type="button"
              disabled={!selectedTaskId}
              onClick={() => onSelectTaskAndStart(selectedTaskId)}
              className="bg-blue-500 hover:bg-blue-600 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold py-2.5 px-5 rounded-lg w-full shadow-sm transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>Iniciar con tarea seleccionada</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="text-center">
              <button
                type="button"
                onClick={() => onSelectTaskAndStart(null)}
                className="text-[11px] font-medium text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors cursor-pointer"
              >
                Iniciar sin asignar tarea
              </button>
            </div>
          </div>
        )}

        {isCreatingTask && (
          <div className="bg-white dark:bg-[#121826] border-t border-slate-100 dark:border-slate-800 px-5 py-3.5 shrink-0 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsCreatingTask(false)}
              className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="quick-create-task-form"
              disabled={allowedProjects.length === 0}
              className="bg-blue-500 hover:bg-blue-600 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold py-2 px-5 rounded-lg shadow-sm transition-colors cursor-pointer"
            >
              Crear y comenzar
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
