import { useState, useMemo, useEffect } from 'react';
import {
  Search,
  X,
  Play,
  Pause,
  CheckCircle2,
  Plus,
  ChevronRight,
  Zap,
  AlertTriangle,
  Hourglass,
  FileText,
  Building2,
  Briefcase,
  Layers,
  Filter,
  ArrowUpDown,
  Send,
  RotateCcw,
  ArrowRightLeft,
  FileEdit,
} from 'lucide-react';
import { useCheckinStore } from '../../store/useCheckinStore';
import { useRayonerStore } from '../../store/useRayonerStore';
import { useOperationalCatalogSync } from '../../hooks/useLiveTeamTimers';
import { doesTaskBelongToUser, returnTaskReviewInFirestore } from '../../services/taskService';
import {
  canUserReviewTaskInProject,
  isTaskSupervisedByUser,
  isUserServiceLead,
} from '../../services/projectService';
import { formatMinutesSexagesimal } from '../../services/attendanceService';
import { auth } from '../../services/firebase';
import { normalizeRole } from '../../services/rbac';
import type { TaskNode } from '../../types/rayoner';
import { TaskDetailDrawer } from './TaskDetailDrawer';
import { FinalizeTaskModal } from './FinalizeTaskModal';
import { FinalizeReviewModal } from './FinalizeReviewModal';
import { UserCalendarView } from './UserCalendarView';
import { CreateExtraordinaryTaskModal } from './CreateExtraordinaryTaskModal';

type TabType = 'board' | 'calendar';
type SortOrder = 'none' | 'asc' | 'desc' | 'hours_desc' | 'hours_asc' | 'due_date';

const STAGES: {
  id: 'pending' | 'progress' | 'review' | 'completed';
  title: string;
  subtitle: string;
  dot: string;
}[] = [
  {
    id: 'pending',
    title: 'Nueva Tarea Asignada',
    subtitle: 'Tareas no iniciadas',
    dot: 'bg-slate-400',
  },
  {
    id: 'progress',
    title: 'En Proceso',
    subtitle: 'Actividades en desarrollo',
    dot: 'bg-blue-700',
  },
  {
    id: 'review',
    title: 'En Revisión',
    subtitle: 'Esperando visto bueno del supervisor',
    dot: 'bg-amber-500',
  },
  {
    id: 'completed',
    title: 'Finalizadas',
    subtitle: 'Concluidas y cerradas',
    dot: 'bg-emerald-600',
  },
];

function getInitials(name: string): string {
  const parts = (name || 'U').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function getAvatarTone(seed: string): string {
  const tones = [
    'bg-blue-700 text-white',
    'bg-blue-100 text-blue-900 border border-blue-200',
    'bg-slate-800 text-white',
    'bg-sky-100 text-sky-900 border border-sky-200',
    'bg-blue-900 text-white',
    'bg-slate-200 text-slate-800 border border-slate-300',
  ];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) % tones.length;
  }
  return tones[Math.abs(hash) % tones.length];
}

export function KanbanBoard() {
  useOperationalCatalogSync();
  const { user, addToast } = useCheckinStore();
  const {
    tasks,
    projects,
    clients,
    assignments,
    userTaskActualHours,
    teamMembers,
    activeWorkers,
    moveTaskStatus,
    finalizeTaskWithHours,
    startWorkerTimer,
    stopWorkerTimer,
    adjustTaskTimeManually,
    addExtraordinaryTask,
    addTaskNote,
    updateTask,
  } = useRayonerStore();

  const [activeTab, setActiveTab] = useState<TabType>('board');
  const [selectedClientId, setSelectedClientId] = useState<string>('all');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('all');
  const [selectedRubro, setSelectedRubro] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [sortOrder, setSortOrder] = useState<SortOrder>('none');

  // Estado del Drawer de Detalle y Bitácora
  const [selectedTaskForDetail, setSelectedTaskForDetail] = useState<TaskNode | null>(null);

  // Estado del Modal de Confirmación para Finalizar Tarea
  const [finalizingTask, setFinalizingTask] = useState<TaskNode | null>(null);

  // Estado del Modal para Finalizar Revisión (Supervisor / Gerente / Socio)
  const [reviewModalTask, setReviewModalTask] = useState<{
    task: TaskNode;
    projectName?: string;
    companyName?: string;
  } | null>(null);

  // Estado del Modal rápido para Devolver tarea a "En Proceso" desde Revisión / Finalizadas
  const [returnModalTask, setReturnModalTask] = useState<TaskNode | null>(null);
  const [returnModalReason, setReturnModalReason] = useState('');
  const [isSubmittingReturnModal, setIsSubmittingReturnModal] = useState(false);

  // Modal para Tareas Extraordinarias Sin Empresa
  const [isExtraordinaryModalOpen, setIsExtraordinaryModalOpen] = useState(false);

  const normRole = normalizeRole(user?.role);
  const canReview = normRole === 'Supervisor' || normRole === 'Gerente' || normRole === 'Socio';

  // Contador de segundos en vivo para re-renderizado suave del cronómetro activo
  const [liveClockTick, setLiveClockTick] = useState<number>(0);

  const currentUserId = user?.id || '';

  const currentMember = useMemo(() => {
    if (!user) return null;
    return (
      teamMembers.find(
        (m) =>
          m.id === currentUserId ||
          (user.email && m.email.toLowerCase() === user.email.toLowerCase())
      ) || null
    );
  }, [teamMembers, currentUserId, user]);

  const userIdentity = useMemo(
    () => ({
      id: currentUserId,
      uid: auth?.currentUser?.uid || null,
      memberId: currentMember?.id || null,
      email: user?.email || currentMember?.email || null,
    }),
    [currentUserId, currentMember?.id, currentMember?.email, user?.email]
  );

  // Trabajador activo corriendo en vivo en este momento
  const myActiveWorker = useMemo(() => {
    return (
      activeWorkers.find(
        (w) =>
          w.isRunning !== false &&
          ((currentUserId && w.userId === currentUserId) ||
            (currentMember && w.userId === currentMember.id) ||
            (auth?.currentUser?.uid && w.userId === auth.currentUser.uid))
      ) || null
    );
  }, [activeWorkers, currentUserId, currentMember]);

  // Cronómetro reactivo: actualiza cada segundo cuando hay un timer en curso
  useEffect(() => {
    if (!myActiveWorker) return;
    const interval = setInterval(() => {
      setLiveClockTick((prev) => (prev + 1) % 1000000);
    }, 1000);
    return () => clearInterval(interval);
  }, [myActiveWorker]);

  // Calcula los segundos acumulados en vivo por la tarea activa
  const computeActiveLiveSeconds = (taskId: string): number => {
    // Referencia intencional para reaccionar al tick del reloj en vivo
    if (liveClockTick < 0) return 0;
    if (!myActiveWorker || myActiveWorker.taskId !== taskId) return 0;
    const startedMs = myActiveWorker.startedAtMs || (
      typeof myActiveWorker.startedAt === 'number'
        ? myActiveWorker.startedAt
        : myActiveWorker.startedAt
        ? new Date(myActiveWorker.startedAt).getTime()
        : Date.now()
    );
    const elapsedSinceStart = Math.max(0, Math.floor((Date.now() - startedMs) / 1000));
    return (myActiveWorker.accumulatedSeconds || 0) + elapsedSinceStart;
  };

  // Rol efectivo: Socio, Gerente y TI tienen visualización y supervisión por default en todos los proyectos
  const effectiveRole = normalizeRole(user?.role || currentMember?.role);
  const isExecutiveRole = effectiveRole === 'Socio' || effectiveRole === 'Gerente' || effectiveRole === 'TI';

  // Tareas asignadas al usuario actual + tareas de colaboradores bajo su supervisión si es Encargado de un servicio
  const userAssignedTasks = useMemo(() => {
    if (!user && !currentMember) return [];
    const userAssignments = assignments.filter(
      (a) =>
        (currentUserId && a.userId === currentUserId) ||
        (currentMember && a.userId === currentMember.id) ||
        (auth?.currentUser?.uid && a.userId === auth.currentUser.uid)
    );
    const assignedTaskIds = new Set(userAssignments.map((a) => a.taskId));
    const leadUserIds = [currentUserId, currentMember?.id, auth?.currentUser?.uid].filter(Boolean) as string[];

    return tasks.filter((t) => {
      if (t.isApplicable === false) return false;
      if (doesTaskBelongToUser(t, userIdentity, assignedTaskIds)) return true;

      // Si el usuario (Colaborador o Supervisor) está designado como Encargado en el proyecto de esta tarea
      const proj = projects.find((p) => p.id === t.projectId);
      if (proj && leadUserIds.some((uid) => isTaskSupervisedByUser(proj, t, uid))) {
        return true;
      }

      return false;
    });
  }, [tasks, projects, assignments, currentUserId, currentMember, user, userIdentity]);

  // Empresas disponibles en el filtro:
  // - Socio, Gerente y TI: todas las empresas del catálogo por default.
  // - Supervisor y Colaborador: empresas asociadas a sus tareas y permisos.
  const assignedClients = useMemo(() => {
    if (isExecutiveRole) {
      return clients.filter((c) => c.id !== 'cli-extraordinario');
    }

    const clientIds = new Set<string>();

    if (currentMember?.allowedClientIds && currentMember.allowedClientIds.length > 0) {
      currentMember.allowedClientIds.forEach((id) => clientIds.add(id));
    }

    userAssignedTasks.forEach((t) => {
      if (t.companyId && t.companyId !== 'cli-extraordinario') {
        clientIds.add(t.companyId);
      }
      const proj = projects.find((p) => p.id === t.projectId);
      if (proj?.clientId && proj.clientId !== 'cli-extraordinario') {
        clientIds.add(proj.clientId);
      }
    });

    return clients.filter((c) => clientIds.has(c.id) && c.id !== 'cli-extraordinario');
  }, [clients, currentMember, userAssignedTasks, projects, isExecutiveRole]);

  // Proyectos disponibles en el filtro:
  // - Socio, Gerente y TI: todos los proyectos activos (filtrados opcionalmente por cliente).
  // - Supervisor y Colaborador: proyectos asignados a sus tareas.
  const assignedProjects = useMemo(() => {
    if (isExecutiveRole) {
      return projects.filter((p) => {
        if (p.id === 'prj-extraordinario') return false;
        if (selectedClientId !== 'all' && selectedClientId !== 'extraordinary') {
          return p.clientId === selectedClientId;
        }
        return true;
      });
    }

    const projIds = new Set(userAssignedTasks.map((t) => t.projectId).filter(Boolean));
    return projects.filter((p) => {
      if (!projIds.has(p.id)) return false;
      if (selectedClientId !== 'all' && selectedClientId !== 'extraordinary') {
        return p.clientId === selectedClientId;
      }
      return true;
    });
  }, [userAssignedTasks, projects, selectedClientId, isExecutiveRole]);

  // Rubros disponibles en las tareas del contexto
  const availableRubros = useMemo(() => {
    const rubros = new Set<string>();
    const sourceTasks =
      isExecutiveRole && (selectedProjectId !== 'all' || selectedClientId !== 'all' || userAssignedTasks.length === 0)
        ? tasks.filter((t) => t.isApplicable !== false)
        : userAssignedTasks;
    sourceTasks.forEach((t) => {
      if (t.rubro) rubros.add(t.rubro);
      else if (typeof t.rubroNumber === 'number') rubros.add(`Rubro ${t.rubroNumber}`);
    });
    return Array.from(rubros);
  }, [userAssignedTasks, isExecutiveRole, selectedProjectId, selectedClientId, tasks]);

  const getTaskAllocatedHours = (taskId: string): number => {
    const asg = assignments.find(
      (a) =>
        a.taskId === taskId &&
        ((currentUserId && a.userId === currentUserId) ||
          (currentMember && a.userId === currentMember.id))
    );
    if (asg?.allocatedHours && asg.allocatedHours > 0) return asg.allocatedHours;
    const taskObj = tasks.find((t) => t.id === taskId);
    if (taskObj && typeof taskObj.plannedMinutes === 'number' && taskObj.plannedMinutes > 0) {
      return Number((taskObj.plannedMinutes / 60).toFixed(4));
    }
    return taskObj?.plannedHours || 0;
  };

  const getTaskUserActualHours = (taskId: string): number => {
    if (!currentUserId && !currentMember) return 0;
    const userKey = currentUserId ? `${taskId}_${currentUserId}` : '';
    const memberKey = currentMember ? `${taskId}_${currentMember.id}` : '';
    const fromStore =
      (userKey && userTaskActualHours[userKey]) ||
      (memberKey && userTaskActualHours[memberKey]) ||
      0;
    if (fromStore > 0) return fromStore;
    const taskObj = tasks.find((t) => t.id === taskId);
    if (taskObj && typeof taskObj.loggedMinutes === 'number' && taskObj.loggedMinutes > 0) {
      return Number((taskObj.loggedMinutes / 60).toFixed(4));
    }
    return 0;
  };

  // Clasificación efectiva de columna:
  // - completed -> Finalizadas
  // - review -> En Revisión
  // - Activa en timer O con horas reales O status progress/in_progress -> En Proceso
  // - Sin tiempo y no iniciada -> Nueva Tarea Asignada
  const getEffectiveColumnId = (task: TaskNode): 'pending' | 'progress' | 'review' | 'completed' => {
    if (task.status === 'completed') return 'completed';
    if (task.status === 'review') return 'review';

    const isWorkingOnIt = myActiveWorker?.taskId === task.id;
    const userActual = getTaskUserActualHours(task.id);
    const isStarted =
      isWorkingOnIt ||
      userActual > 0 ||
      task.status === 'progress' ||
      task.status === 'in_progress';

    if (isStarted) return 'progress';
    return 'pending';
  };

  const filteredTasks = useMemo(() => {
    let result: TaskNode[];
    if (
      isExecutiveRole &&
      (selectedProjectId !== 'all' || selectedClientId !== 'all' || userAssignedTasks.length === 0)
    ) {
      result = tasks.filter((t) => t.isActive !== false && t.isApplicable !== false);
    } else {
      result = userAssignedTasks.filter((t) => t.isApplicable !== false);
    }

    if (selectedClientId === 'extraordinary') {
      result = result.filter((t) => t.isExtraordinary || t.projectId === 'prj-extraordinario');
    } else if (selectedClientId !== 'all') {
      const projectIdsForClient = new Set(
        projects.filter((p) => p.clientId === selectedClientId).map((p) => p.id)
      );
      result = result.filter(
        (t) => projectIdsForClient.has(t.projectId) || t.companyId === selectedClientId
      );
    }

    if (selectedProjectId !== 'all') {
      result = result.filter((t) => t.projectId === selectedProjectId);
    }

    if (selectedRubro !== 'all') {
      result = result.filter(
        (t) =>
          t.rubro === selectedRubro ||
          (typeof t.rubroNumber === 'number' && `Rubro ${t.rubroNumber}` === selectedRubro)
      );
    }

    if (selectedStatus === 'overtime') {
      result = result.filter((t) => {
        if (t.status === 'completed') return false;
        const alloc = Math.max(0, Math.round(getTaskAllocatedHours(t.id) * 60));
        if (alloc <= 0) return false;
        const stored = Math.max(0, Math.round(getTaskUserActualHours(t.id) * 60));
        const live = myActiveWorker?.taskId === t.id ? Math.floor(computeActiveLiveSeconds(t.id) / 60) : 0;
        return stored + live > alloc;
      });
    } else if (selectedStatus !== 'all') {
      result = result.filter((t) => getEffectiveColumnId(t) === selectedStatus);
    }

    if (searchTerm.trim()) {
      const query = searchTerm.toLowerCase();
      result = result.filter((t) => {
        const proj = projects.find((p) => p.id === t.projectId);
        const cli = clients.find((c) => c.id === (proj?.clientId || t.companyId));
        return (
          t.name.toLowerCase().includes(query) ||
          (t.description && t.description.toLowerCase().includes(query)) ||
          (cli &&
            (cli.name.toLowerCase().includes(query) ||
              (cli.commercialName || '').toLowerCase().includes(query))) ||
          (t.companyName && t.companyName.toLowerCase().includes(query)) ||
          (proj && proj.name.toLowerCase().includes(query)) ||
          (t.projectName && t.projectName.toLowerCase().includes(query)) ||
          (t.procedimiento && t.procedimiento.toLowerCase().includes(query)) ||
          (t.rubro && t.rubro.toLowerCase().includes(query))
        );
      });
    }

    if (sortOrder === 'asc') {
      result.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortOrder === 'desc') {
      result.sort((a, b) => b.name.localeCompare(a.name));
    } else if (sortOrder === 'hours_desc') {
      result.sort((a, b) => getTaskUserActualHours(b.id) - getTaskUserActualHours(a.id));
    } else if (sortOrder === 'hours_asc') {
      result.sort((a, b) => getTaskUserActualHours(a.id) - getTaskUserActualHours(b.id));
    } else if (sortOrder === 'due_date') {
      result.sort((a, b) => (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31'));
    } else {
      // Orden operativo predeterminado: En Vivo primero, luego Sobretiempo/En Proceso, En Revisión, Pendiente, Finalizadas
      const weight = (t: TaskNode) => {
        if (myActiveWorker?.taskId === t.id) return 0;
        const col = getEffectiveColumnId(t);
        if (col === 'progress') return 1;
        if (col === 'review') return 2;
        if (col === 'pending') return 3;
        return 4;
      };
      result.sort((a, b) => weight(a) - weight(b));
    }

    return result;
  }, [
    userAssignedTasks,
    selectedClientId,
    selectedProjectId,
    selectedRubro,
    selectedStatus,
    searchTerm,
    sortOrder,
    projects,
    clients,
    myActiveWorker,
    userTaskActualHours,
    tasks,
  ]);

  // Acción única de la columna En Proceso: Finalizar Tarea
  const handleOpenFinalizeModal = (task: TaskNode) => {
    setFinalizingTask(task);
  };

  const handleConfirmFinalizeTask = (finalHours: number) => {
    if (!finalizingTask) return;
    const isCurrentActive = myActiveWorker?.taskId === finalizingTask.id;
    if (isCurrentActive) {
      stopWorkerTimer(currentUserId);
      localStorage.removeItem('rb_active_task_id');
      if (currentUserId) {
        localStorage.removeItem(`rb_active_task_id_${currentUserId}`);
      }
    }

    // Al finalizar por el colaborador, pasa a "review" para validación del supervisor
    finalizeTaskWithHours(
      finalizingTask.id,
      currentUserId,
      finalHours,
      currentMember?.name || user?.name
    );
    moveTaskStatus(
      finalizingTask.id,
      'review',
      currentUserId,
      currentMember?.name || user?.name
    );

    addToast(
      `Tarea "${finalizingTask.name}" enviada a "En Revisión" para el supervisor (${formatMinutesSexagesimal(
        Math.round(finalHours * 60)
      )} reportados).`,
      'success'
    );
    setFinalizingTask(null);
  };

  const handleAddNoteToTask = (noteData: { text: string; linkUrl?: string }) => {
    if (!selectedTaskForDetail) return;
    addTaskNote(selectedTaskForDetail.id, {
      text: noteData.text,
      linkUrl: noteData.linkUrl,
      authorId: currentUserId,
      authorName: currentMember?.name || user?.name || 'Colaborador',
      authorRole: currentMember?.roleTitle || 'Colaborador',
    });
    addToast('Nota registrada en la bitácora.', 'success');
  };

  // Mantener actualizado el objeto de tarea seleccionado si cambian las notas en el store
  const activeDetailTaskLive = useMemo(() => {
    if (!selectedTaskForDetail) return null;
    return tasks.find((t) => t.id === selectedTaskForDetail.id) || selectedTaskForDetail;
  }, [selectedTaskForDetail, tasks]);

  const detailCompany = useMemo(() => {
    if (!activeDetailTaskLive) return null;
    const proj = projects.find((p) => p.id === activeDetailTaskLive.projectId);
    return (
      clients.find((c) => c.id === (proj?.clientId || activeDetailTaskLive.companyId)) || null
    );
  }, [activeDetailTaskLive, projects, clients]);

  const detailProject = useMemo(() => {
    if (!activeDetailTaskLive) return null;
    return projects.find((p) => p.id === activeDetailTaskLive.projectId) || null;
  }, [activeDetailTaskLive, projects]);

  const renderBoard = () => {
    return (
      <div className="flex-1 flex flex-col p-5 sm:p-6 space-y-5 bg-slate-50/40">
        {/* Barra de Filtros Compacta Tipo Píldora */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex items-center flex-wrap gap-2.5">
            {/* Buscador redondeado */}
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Buscar tarea, empresa, servicio..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-blue-700/15 focus:border-blue-700 transition"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Píldora Filtro: Empresa */}
            <div className="inline-flex items-center gap-1.5 bg-slate-100/90 hover:bg-slate-200/70 border border-slate-200/80 rounded-xl px-3 py-1.5 text-xs transition-colors">
              <Building2 className="w-3.5 h-3.5 text-slate-600 shrink-0" />
              <span className="font-semibold text-slate-700 whitespace-nowrap">Empresa:</span>
              <select
                data-tour="task-selector"
                value={selectedClientId}
                onChange={(e) => {
                  setSelectedClientId(e.target.value);
                  setSelectedProjectId('all');
                }}
                className="bg-transparent text-xs font-medium text-slate-700 focus:outline-hidden cursor-pointer max-w-[150px] truncate"
              >
                <option value="all">Todas ({assignedClients.length})</option>
                <option value="extraordinary">Extraordinarias</option>
                {assignedClients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.commercialName || c.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Píldora Filtro: Servicio / Proyecto */}
            {assignedProjects.length > 0 && (
              <div className="inline-flex items-center gap-1.5 bg-slate-100/90 hover:bg-slate-200/70 border border-slate-200/80 rounded-xl px-3 py-1.5 text-xs transition-colors">
                <Briefcase className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                <span className="font-semibold text-slate-700 whitespace-nowrap">Servicio:</span>
                <select
                  value={selectedProjectId}
                  onChange={(e) => setSelectedProjectId(e.target.value)}
                  className="bg-transparent text-xs font-medium text-slate-700 focus:outline-hidden cursor-pointer max-w-[165px] truncate"
                >
                  <option value="all">Todos ({assignedProjects.length})</option>
                  {assignedProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Píldora Filtro: Rubro */}
            {availableRubros.length > 0 && (
              <div className="inline-flex items-center gap-1.5 bg-slate-100/90 hover:bg-slate-200/70 border border-slate-200/80 rounded-xl px-3 py-1.5 text-xs transition-colors">
                <Layers className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                <span className="font-semibold text-slate-700 whitespace-nowrap">Rubro:</span>
                <select
                  value={selectedRubro}
                  onChange={(e) => setSelectedRubro(e.target.value)}
                  className="bg-transparent text-xs font-medium text-slate-700 focus:outline-hidden cursor-pointer max-w-[140px] truncate"
                >
                  <option value="all">Todos ({availableRubros.length})</option>
                  {availableRubros.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Píldora Filtro: Estatus */}
            <div className="inline-flex items-center gap-1.5 bg-slate-100/90 hover:bg-slate-200/70 border border-slate-200/80 rounded-xl px-3 py-1.5 text-xs transition-colors">
              <Filter className="w-3.5 h-3.5 text-slate-600 shrink-0" />
              <span className="font-semibold text-slate-700 whitespace-nowrap">Estatus:</span>
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                className="bg-transparent text-xs font-medium text-slate-700 focus:outline-hidden cursor-pointer"
              >
                <option value="all">Todos ({userAssignedTasks.length})</option>
                <option value="pending">Pendiente</option>
                <option value="progress">En Proceso</option>
                <option value="overtime">Sobretiempo</option>
                <option value="review">En Revisión</option>
                <option value="completed">Completada</option>
              </select>
            </div>
          </div>

          {/* Derecha: Píldora Ordenar por */}
          <div className="inline-flex items-center gap-1.5 bg-slate-100/90 hover:bg-slate-200/70 border border-slate-200/80 rounded-xl px-3 py-1.5 text-xs self-start xl:self-auto shrink-0 transition-colors">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-600 shrink-0" />
            <span className="font-semibold text-slate-700 whitespace-nowrap">Ordenar por:</span>
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as SortOrder)}
              className="bg-transparent text-xs font-medium text-slate-700 focus:outline-hidden cursor-pointer"
            >
              <option value="none">Prioridad operativa</option>
              <option value="due_date">Fecha de entrega</option>
              <option value="hours_desc">Mayor tiempo invertido</option>
              <option value="hours_asc">Menor tiempo invertido</option>
              <option value="asc">Nombre (A-Z)</option>
              <option value="desc">Nombre (Z-A)</option>
            </select>
          </div>
        </div>

        {/* Estado vacío cuando no hay tareas asignadas */}
        {userAssignedTasks.length === 0 && filteredTasks.length === 0 && (
          <div className="p-8 bg-white border border-dashed border-slate-300 rounded-2xl text-center space-y-3">
            <p className="text-sm font-semibold text-slate-800">
              Aún no tienes tareas asignadas en tu tablero
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Tu jornada se contabiliza como tiempo general. Puedes registrar una actividad extraordinaria con el botón superior.
            </p>
            <button
              type="button"
              onClick={() => setIsExtraordinaryModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-xl transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nueva Extraordinaria</span>
            </button>
          </div>
        )}

        {/* Estado vacío por filtros aplicados */}
        {userAssignedTasks.length > 0 && filteredTasks.length === 0 && (
          <div className="p-8 bg-white border border-slate-200 rounded-2xl text-center space-y-2">
            <p className="text-sm font-semibold text-slate-800">
              No hay tareas que coincidan con los filtros seleccionados
            </p>
            <button
              type="button"
              onClick={() => {
                setSelectedClientId('all');
                setSelectedProjectId('all');
                setSelectedRubro('all');
                setSelectedStatus('all');
                setSearchTerm('');
              }}
              className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
            >
              Limpiar filtros
            </button>
          </div>
        )}

        {/* 4 Columnas del Tablero Kanban con el nuevo diseño de tarjetas */}
        <div className="flex-1 overflow-x-auto pb-4">
          <div className="flex space-x-5 items-start min-h-[550px] min-w-[1220px]">
            {STAGES.map((stage) => {
              const columnTasks = filteredTasks.filter((t) => getEffectiveColumnId(t) === stage.id);

              return (
                <div
                  key={stage.id}
                  id={stage.id === 'review' ? 'board-in-review-col' : undefined}
                  data-tour={stage.id === 'progress' ? 'board-column-progress' : undefined}
                  className="flex-1 min-w-[290px] max-w-[340px] flex flex-col"
                >
                  {/* Cabecera Limpia de la Columna */}
                  <div className="flex items-center justify-between mb-3.5 px-1">
                    <div className="flex items-center space-x-2">
                      <span className={`w-2 h-2 rounded-full ${stage.dot}`} />
                      <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wider">
                        {stage.title}
                      </h3>
                    </div>
                    <span className="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full text-[11px] font-bold bg-white border border-slate-200 text-slate-600 tabular-nums">
                      {columnTasks.length}
                    </span>
                  </div>

                  {/* Tarjetas Apiladas dentro de la Columna */}
                  <div className="space-y-3.5 min-h-[220px]">
                    {columnTasks.map((task, idx) => {
                      const stageId = stage.id;
                      const project = projects.find((p) => p.id === task.projectId);
                      const client = clients.find((c) => c.id === (project?.clientId || task.companyId));
                      const displayCompanyName =
                        client?.commercialName || client?.name || task.companyName || 'Empresa';
                      const displayProjectName = project?.name || task.projectName || 'Servicio';
                      const allocatedHours = getTaskAllocatedHours(task.id);
                      const actualHours = getTaskUserActualHours(task.id);
                      const allocatedMinutes = Math.max(0, Math.round(allocatedHours * 60));
                      const storedActualMinutes = Math.max(0, Math.round(actualHours * 60));

                      const isCurrentlyActive = myActiveWorker?.taskId === task.id;
                      const runningSeconds = isCurrentlyActive ? computeActiveLiveSeconds(task.id) : 0;
                      const liveMinutes = Math.floor(runningSeconds / 60);
                      const totalActualMinutes = storedActualMinutes + liveMinutes;

                      const percentConsumed =
                        allocatedMinutes > 0
                          ? Math.round((totalActualMinutes / allocatedMinutes) * 100)
                          : stageId === 'completed'
                          ? 100
                          : totalActualMinutes > 0
                          ? 35
                          : 0;

                      const isOverTime =
                        stageId !== 'completed' && allocatedMinutes > 0 && totalActualMinutes > allocatedMinutes;

                      const canReviewThisTask = canUserReviewTaskInProject(
                        { id: currentUserId || currentMember?.id, role: user?.role },
                        project,
                        task
                      );
                      const isDirectOwner = doesTaskBelongToUser(task, userIdentity);
                      const isSupervisedAsEncargado =
                        !isDirectOwner &&
                        Boolean(
                          project &&
                            (isUserServiceLead(project, currentUserId) ||
                              (currentMember?.id && isUserServiceLead(project, currentMember.id)))
                        );
                      const taskOwnerName =
                        task.leadUserName ||
                        task.assignedToName ||
                        teamMembers.find(
                          (m) => m.id === (task.leadUserId || task.assignedToId || task.assigned_to)
                        )?.name ||
                        currentMember?.name ||
                        user?.name ||
                        'Responsable';

                      const taskCode = task.activityNumber
                        ? `#${task.activityNumber}`
                        : `#${idx + 1}`;

                      // Paleta visual por estado siguiendo fielmente la referencia + identidad azul corporativa
                      const visualState = (() => {
                        if (isOverTime) {
                          return {
                            cardClass:
                              'bg-rose-50/45 border-rose-200/90 border-b-[3px] border-b-rose-500 hover:border-rose-300',
                            label: 'Sobretiempo',
                            labelClass: 'text-rose-600',
                            icon: <AlertTriangle className="w-3.5 h-3.5 text-rose-500 shrink-0" />,
                            trackBarClass: 'bg-rose-500',
                            leftDotClass: 'bg-rose-600 border-2 border-rose-600',
                            rightDotClass: 'bg-white border-2 border-rose-500',
                            metaTextClass: 'text-rose-500',
                          };
                        }
                        if (stageId === 'completed' || task.reviewStatus === 'lead_reviewed') {
                          return {
                            cardClass:
                              'bg-white border-slate-200/90 border-b-[3px] border-b-emerald-600 hover:border-slate-300',
                            label:
                              task.reviewStatus === 'lead_reviewed'
                                ? 'Revisión Finalizada'
                                : 'Completada',
                            labelClass: 'text-slate-600',
                            icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />,
                            trackBarClass: 'bg-slate-800',
                            leftDotClass: 'bg-slate-900 border-2 border-slate-900',
                            rightDotClass: 'bg-slate-900 border-2 border-slate-900',
                            metaTextClass: 'text-slate-400',
                          };
                        }
                        if (stageId === 'review') {
                          return {
                            cardClass:
                              'bg-white border-slate-200/90 border-b-[3px] border-b-amber-500 hover:border-slate-300',
                            label: 'En Revisión',
                            labelClass: 'text-slate-700',
                            icon: <Hourglass className="w-3.5 h-3.5 text-amber-500 shrink-0" />,
                            trackBarClass: 'bg-slate-800',
                            leftDotClass: 'bg-slate-900 border-2 border-slate-900',
                            rightDotClass: 'bg-white border-2 border-slate-400',
                            metaTextClass: 'text-slate-400',
                          };
                        }
                        if (stageId === 'progress' || isCurrentlyActive) {
                          return {
                            cardClass: isCurrentlyActive
                              ? 'bg-white border-blue-400 border-b-[3px] border-b-blue-600 ring-2 ring-blue-600/15'
                              : 'bg-white border-slate-200/90 border-b-[3px] border-b-blue-600 hover:border-blue-300',
                            label: isCurrentlyActive ? 'En Vivo' : 'En Proceso',
                            labelClass: isCurrentlyActive ? 'text-blue-700 font-semibold' : 'text-slate-600',
                            icon: <Zap className="w-3.5 h-3.5 text-blue-600 fill-blue-600/20 shrink-0" />,
                            trackBarClass: isCurrentlyActive ? 'bg-blue-700' : 'bg-slate-800',
                            leftDotClass: isCurrentlyActive
                              ? 'bg-blue-700 border-2 border-blue-700'
                              : 'bg-slate-900 border-2 border-slate-900',
                            rightDotClass: 'bg-white border-2 border-slate-400',
                            metaTextClass: 'text-slate-400',
                          };
                        }
                        return {
                          cardClass:
                            'bg-slate-100/65 border-slate-200/90 border-b-[3px] border-b-slate-400 hover:bg-slate-100/90',
                          label: 'Pendiente',
                          labelClass: 'text-slate-500',
                          icon: <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />,
                          trackBarClass: 'bg-slate-400',
                          leftDotClass: 'bg-white border-2 border-slate-400',
                          rightDotClass: 'bg-white border-2 border-slate-400',
                          metaTextClass: 'text-slate-400',
                        };
                      })();

                      const progressBarWidth =
                        stageId === 'completed'
                          ? 100
                          : stageId === 'pending' && totalActualMinutes === 0
                          ? 0
                          : Math.min(100, Math.max(6, percentConsumed));

                      const latestHandover =
                        Array.isArray(task.handoverHistory) && task.handoverHistory.length > 0
                          ? task.handoverHistory[task.handoverHistory.length - 1]
                          : null;

                      return (
                        <div
                          key={task.id}
                          onClick={() => setSelectedTaskForDetail(task)}
                          className={`rounded-2xl border p-4 flex flex-col justify-between gap-3.5 shadow-2xs hover:shadow-md transition-all cursor-pointer min-w-0 ${visualState.cardClass}`}
                        >
                          {/* 1. Cabecera minimalista: #Código | Estado + micro-iconos discretos */}
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-xs font-bold text-slate-600 tabular-nums shrink-0">
                                  {taskCode}
                                </span>
                                <span className="h-3.5 w-px bg-slate-300 shrink-0" />
                                <span
                                  className={`inline-flex items-center gap-1 text-xs font-medium truncate ${visualState.labelClass}`}
                                >
                                  {visualState.icon}
                                  <span className="truncate">{visualState.label}</span>
                                </span>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                {isCurrentlyActive && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-blue-700 text-white tabular-nums">
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                    {formatMinutesSexagesimal(liveMinutes)}
                                  </span>
                                )}
                                {latestHandover && (
                                  <span
                                    title={`Relevo aplicado — De: ${latestHandover.fromUserName} → Para: ${latestHandover.toUserName} (${new Date(latestHandover.date).toLocaleDateString('es-MX')}): ${latestHandover.notes}`}
                                    className="w-5 h-5 rounded-md bg-blue-50 text-blue-800 border border-blue-200 inline-flex items-center justify-center cursor-help"
                                  >
                                    <ArrowRightLeft className="w-3 h-3" />
                                  </span>
                                )}
                                {task.isManuallyModified && (
                                  <span
                                    title={
                                      task.manualAdjustment?.reason
                                        ? `Modificado manualmente por ${task.manualAdjustment.modifiedByName || 'Supervisor'}: "${task.manualAdjustment.reason}"`
                                        : 'Modificado de manera manual'
                                    }
                                    className="w-5 h-5 rounded-md bg-slate-100 text-slate-700 border border-slate-300 inline-flex items-center justify-center cursor-help"
                                  >
                                    <FileEdit className="w-3 h-3" />
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* 2. Título limpio y 1 sola línea de contexto */}
                            <div className="space-y-0.5">
                              <h4
                                className={`text-[13.5px] font-semibold leading-snug line-clamp-2 ${
                                  stageId === 'completed'
                                    ? 'text-slate-500'
                                    : stageId === 'pending'
                                    ? 'text-slate-600'
                                    : 'text-slate-900'
                                }`}
                                title={task.name}
                              >
                                {task.name}
                              </h4>
                              <p
                                className="text-[11px] text-slate-400 truncate"
                                title={`${displayCompanyName} • ${displayProjectName}${task.rubro ? ` • ${task.rubro}` : ''}`}
                              >
                                {task.isExtraordinary || task.projectId === 'prj-extraordinario'
                                  ? task.extraordinaryCategory || 'Extraordinaria'
                                  : displayCompanyName}
                              </p>

                              {task.supervisorReviewNote && (stageId === 'progress' || stageId === 'review') && (
                                <p
                                  title={`Observación: ${task.supervisorReviewNote}`}
                                  className="text-[10.5px] text-amber-800 bg-amber-50/80 border-l-2 border-amber-500 pl-2 py-0.5 rounded-r truncate mt-1"
                                >
                                  {task.supervisorReviewNote}
                                </p>
                              )}
                            </div>
                          </div>

                          {/* 3. Línea Horizontal de Progreso con Nodos Circulares (Compacta) */}
                          <div className="space-y-1.5">
                            <div
                              className={`flex items-center justify-between text-[11px] font-medium tabular-nums ${visualState.metaTextClass}`}
                            >
                              <span className={isCurrentlyActive ? 'text-blue-700 font-bold' : ''}>
                                {formatMinutesSexagesimal(totalActualMinutes)}
                              </span>
                              <span>
                                {allocatedMinutes > 0
                                  ? formatMinutesSexagesimal(allocatedMinutes)
                                  : 'Sin est.'}
                              </span>
                            </div>

                            <div className="flex items-center w-full">
                              <span
                                className={`w-2.5 h-2.5 rounded-full shrink-0 ${visualState.leftDotClass}`}
                              />
                              <div className="flex-1 h-[2px] bg-slate-200/90 relative overflow-hidden">
                                <div
                                  className={`h-full transition-all duration-300 ${visualState.trackBarClass}`}
                                  style={{ width: `${progressBarWidth}%` }}
                                />
                              </div>
                              <span
                                className={`w-2.5 h-2.5 rounded-full shrink-0 ${visualState.rightDotClass}`}
                              />
                            </div>
                          </div>

                          {/* 4. Pie de Tarjeta: Avatar + Responsable + Botones de Icono Limpios */}
                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <div className="flex items-center gap-2 min-w-0">
                              <div
                                className={`w-8 h-8 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 select-none ${getAvatarTone(
                                  taskOwnerName
                                )}`}
                              >
                                {getInitials(taskOwnerName)}
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-slate-900 truncate">
                                  {taskOwnerName}
                                </div>
                                <div className="text-[10.5px] text-slate-400 truncate">
                                  {isSupervisedAsEncargado
                                    ? 'Bajo tu revisión'
                                    : task.dueDate
                                    ? `Vence ${task.dueDate.slice(5)}`
                                    : displayProjectName}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {/* Icono Cronómetro (Iniciar / Pausar) en Pendiente y En Proceso */}
                              {(stageId === 'pending' || stageId === 'progress') && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (isCurrentlyActive) {
                                      stopWorkerTimer(currentUserId);
                                      addToast(`Cronómetro en pausa para "${task.name}".`, 'info');
                                    } else {
                                      startWorkerTimer({
                                        userId: currentUserId,
                                        userName: currentMember?.name || user?.name || 'Usuario',
                                        taskId: task.id,
                                        taskName: task.name,
                                        projectId: task.projectId,
                                        projectName: displayProjectName,
                                        clientName: displayCompanyName,
                                        startedAtMs: Date.now(),
                                        startedAt: Date.now(),
                                        accumulatedSeconds: runningSeconds,
                                        isRunning: true,
                                        currentDurationStr: formatMinutesSexagesimal(liveMinutes),
                                      });
                                      addToast(`Cronómetro iniciado en "${task.name}".`, 'success');
                                    }
                                  }}
                                  aria-label={isCurrentlyActive ? 'Pausar cronómetro' : 'Iniciar cronómetro'}
                                  title={
                                    isCurrentlyActive
                                      ? 'Pausar cronómetro'
                                      : 'Iniciar cronómetro en esta tarea'
                                  }
                                  className={`w-7 h-7 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${
                                    isCurrentlyActive
                                      ? 'bg-blue-700 text-white border-blue-700 hover:bg-blue-800'
                                      : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                                  }`}
                                >
                                  {isCurrentlyActive ? (
                                    <Pause className="w-3 h-3 fill-current" />
                                  ) : (
                                    <Play className="w-3 h-3 fill-current ml-0.5" />
                                  )}
                                </button>
                              )}

                              {/* Icono Enviar a Revisión (solo en En Proceso) */}
                              {stageId === 'progress' && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenFinalizeModal(task);
                                  }}
                                  aria-label="Finalizar y enviar a revisión"
                                  title="Finalizar tarea y enviar a revisión"
                                  className="w-7 h-7 rounded-full flex items-center justify-center text-blue-800 bg-blue-50 hover:bg-blue-100 border border-blue-200 transition-colors cursor-pointer"
                                >
                                  <Send className="w-3.5 h-3.5" />
                                </button>
                              )}

                              {/* Icono Devolver a En Proceso (solo en En Revisión o Finalizadas para revisores) */}
                              {(stageId === 'review' || stageId === 'completed') && canReviewThisTask && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setReturnModalTask(task);
                                    setReturnModalReason('');
                                  }}
                                  aria-label="Devolver a En Proceso"
                                  title="Devolver a En Proceso con observaciones"
                                  className="w-7 h-7 rounded-full flex items-center justify-center text-slate-700 bg-slate-100 hover:bg-amber-50 hover:text-amber-700 border border-slate-200 hover:border-amber-300 transition-colors cursor-pointer"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              )}

                              {/* Icono Finalizar Revisión (solo en En Revisión o Finalizadas si aún no está aprobada) */}
                              {(stageId === 'review' || stageId === 'completed') &&
                                canReviewThisTask &&
                                task.reviewStatus !== 'lead_reviewed' && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setReviewModalTask({
                                        task,
                                        projectName: displayProjectName,
                                        companyName: displayCompanyName,
                                      });
                                    }}
                                    aria-label="Finalizar Revisión"
                                    title="Finalizar revisión y aprobar tarea al 100%"
                                    className="w-7 h-7 rounded-full flex items-center justify-center text-white bg-blue-700 hover:bg-blue-800 transition-colors cursor-pointer shadow-2xs"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5 stroke-[2.2]" />
                                  </button>
                                )}

                              {/* Botón circular oscuro con chevron derecha (Abrir Expediente) */}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedTaskForDetail(task);
                                }}
                                aria-label="Abrir detalle de la tarea"
                                title="Abrir expediente y detalles de la tarea"
                                className="w-8 h-8 rounded-full bg-slate-900 hover:bg-blue-700 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0 shadow-2xs"
                              >
                                <ChevronRight className="w-4 h-4 stroke-[2.5]" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}

                    {columnTasks.length === 0 && (
                      <div className="h-28 rounded-2xl border border-dashed border-slate-200 bg-white/60 flex flex-col items-center justify-center text-slate-400 text-xs text-center p-4">
                        <span className="font-medium text-slate-500">Sin tareas en {stage.title}</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="w-full mt-4 animate-fade-in flex flex-col min-h-[75vh] bg-white rounded-2xl shadow-xs border border-slate-200/90 overflow-hidden">
      {/* Cabecera Superior Minimalista (Estilo Referencia) */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200/80 px-5 sm:px-6 py-3.5 bg-white">
        {/* Izquierda: Título + Botón Primario */}
        <div className="flex items-center gap-3 flex-wrap">
          <h2 className="text-lg font-bold text-slate-900 tracking-tight">
            Mis Tareas
          </h2>

          <button
            id="btn-extra-task"
            data-tour="btn-new-task"
            type="button"
            onClick={() => setIsExtraordinaryModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-900 hover:bg-blue-800 text-white shadow-2xs transition-colors cursor-pointer"
            title="Registrar una tarea o actividad extraordinaria no vinculada a empresas"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Nueva Extraordinaria</span>
          </button>
        </div>

        {/* Centro: Selector Segmentado Vista Tarjetas | Calendario */}
        <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-100/90 border border-slate-200/90">
          <button
            type="button"
            onClick={() => setActiveTab('board')}
            className={`px-4 py-1.5 text-xs rounded-[10px] transition-all cursor-pointer ${
              activeTab === 'board'
                ? 'bg-white text-slate-900 font-semibold border border-slate-900/80 shadow-2xs'
                : 'text-slate-500 hover:text-slate-800 font-medium border border-transparent'
            }`}
          >
            Tablero
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('calendar')}
            className={`px-4 py-1.5 text-xs rounded-[10px] transition-all cursor-pointer ${
              activeTab === 'calendar'
                ? 'bg-white text-slate-900 font-semibold border border-slate-900/80 shadow-2xs'
                : 'text-slate-500 hover:text-slate-800 font-medium border border-transparent'
            }`}
          >
            Calendario
          </button>
        </div>

        {/* Derecha: Contador de Tareas + Colaborador */}
        <div className="flex items-center gap-4">
          <div className="flex items-baseline gap-1.5">
            <span className="text-lg font-bold text-slate-900 tabular-nums">
              {filteredTasks.length}
            </span>
            <span className="text-xs font-medium text-slate-400">
              {filteredTasks.length === 1 ? 'Tarea' : 'Total de tareas'}
            </span>
          </div>

          <div className="hidden md:flex items-center gap-2 text-xs text-slate-600 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200/80">
            <span className="w-2 h-2 rounded-full bg-blue-700" />
            <span className="font-semibold text-slate-800">
              {currentMember?.name || user?.name || 'Colaborador'}
            </span>
          </div>
        </div>
      </div>

      {/* Contenido */}
      {activeTab === 'board' ? renderBoard() : <UserCalendarView />}

      {/* Drawer de Detalle Completo y Bitácora de Avances */}
      {selectedTaskForDetail && (
        <TaskDetailDrawer
          isOpen={Boolean(selectedTaskForDetail)}
          onClose={() => setSelectedTaskForDetail(null)}
          task={activeDetailTaskLive}
          companyName={
            detailCompany?.commercialName ||
            detailCompany?.name ||
            activeDetailTaskLive?.companyName ||
            'Empresa'
          }
          projectName={
            detailProject?.name || activeDetailTaskLive?.projectName || 'Proyecto'
          }
          companyLogoUrl={detailCompany?.logoUrl}
          allocatedMinutes={
            activeDetailTaskLive
              ? Math.max(0, Math.round(getTaskAllocatedHours(activeDetailTaskLive.id) * 60))
              : 0
          }
          actualMinutes={
            activeDetailTaskLive
              ? Math.max(0, Math.round(getTaskUserActualHours(activeDetailTaskLive.id) * 60))
              : 0
          }
          isCurrentlyActive={myActiveWorker?.taskId === activeDetailTaskLive?.id}
          activeSecondsRunning={
            activeDetailTaskLive ? computeActiveLiveSeconds(activeDetailTaskLive.id) : 0
          }
          onAddNote={handleAddNoteToTask}
          onAdjustTime={async (newMinutes, reason) => {
            if (!activeDetailTaskLive) return;
            await adjustTaskTimeManually(
              activeDetailTaskLive.id,
              newMinutes,
              reason,
              {
                id: currentUserId,
                name: currentMember?.name || user?.name || 'Usuario',
                email: user?.email,
              }
            );
            addToast('Tiempo de la tarea ajustado exitosamente con registro de auditoría.', 'success');
          }}
          onFinalizeTask={() => {
            if (activeDetailTaskLive) {
              handleOpenFinalizeModal(activeDetailTaskLive);
            }
          }}
          canReview={
            canReview ||
            canUserReviewTaskInProject(
              { id: currentUserId || currentMember?.id, role: user?.role },
              detailProject,
              activeDetailTaskLive
            )
          }
          onFinalizeReview={() => {
            if (activeDetailTaskLive) {
              setReviewModalTask({
                task: activeDetailTaskLive,
                projectName: detailProject?.name || activeDetailTaskLive.projectName,
                companyName:
                  detailCompany?.commercialName ||
                  detailCompany?.name ||
                  activeDetailTaskLive.companyName,
              });
            }
          }}
          onReturnReview={async (reason) => {
            if (!activeDetailTaskLive) return;
            const reviewerRoleLabel =
              normRole === 'Colaborador' &&
              detailProject &&
              isUserServiceLead(detailProject, currentUserId || currentMember?.id)
                ? 'Encargado'
                : normRole;
            const res = await returnTaskReviewInFirestore({
              taskId: activeDetailTaskLive.id,
              projectId: activeDetailTaskLive.projectId,
              taskTitle: activeDetailTaskLive.name,
              reviewer: {
                uid: currentUserId || currentMember?.id || 'revisor',
                name: currentMember?.name || user?.name || 'Encargado',
                role: reviewerRoleLabel,
              },
              returnNotes: reason,
            });
            if (res.success) {
              addToast('Avance devuelto al colaborador con observaciones.', 'info');
            } else {
              addToast(res.error || 'No se pudo devolver el avance.', 'error');
            }
          }}
          serviceMembers={teamMembers.filter((m) => {
            const r = normalizeRole(m.role);
            if (r === 'RH' || r === 'TI') return false;
            if (!detailProject) return true;
            const assigned = new Set([
              ...(detailProject.assignedUserIds || []),
              ...(detailProject.serviceLeadIds || []),
              detailProject.leadUserId,
            ]);
            return assigned.size === 0 || assigned.has(m.id);
          })}
          onReassignLead={(newLeadId) => {
            if (!activeDetailTaskLive) return;
            const target = teamMembers.find((m) => m.id === newLeadId);
            if (!target) return;
            const nextAssigned = Array.from(
              new Set([...(activeDetailTaskLive.assignedUserIds || []), target.id])
            );
            updateTask(activeDetailTaskLive.id, {
              leadUserId: target.id,
              leadUserName: target.name,
              assigned_to: target.id,
              assignedToId: target.id,
              assignedToName: target.name,
              assignedToEmail: (target.email || '').toLowerCase(),
              assignedUserIds: nextAssigned,
              assignedToIds: nextAssigned,
            });
            addToast(`Responsable reasignado a ${target.name}.`, 'success');
          }}
        />
      )}

      {/* Modal para Confirmar Finalización y Últimos Ajustes de Tiempo */}
      {finalizingTask && (
        <FinalizeTaskModal
          isOpen={Boolean(finalizingTask)}
          onClose={() => setFinalizingTask(null)}
          task={finalizingTask}
          clientName={
            finalizingTask.isExtraordinary || finalizingTask.projectId === 'prj-extraordinario'
              ? 'Actividad Extraordinaria'
              : clients.find(
                  (c) =>
                    c.id ===
                    (projects.find((p) => p.id === finalizingTask.projectId)?.clientId ||
                      finalizingTask.companyId)
                )?.name || 'Empresa'
          }
          projectName={
            finalizingTask.isExtraordinary || finalizingTask.projectId === 'prj-extraordinario'
              ? finalizingTask.extraordinaryCategory || 'Tareas Extraordinarias e Imprevistas'
              : projects.find((p) => p.id === finalizingTask.projectId)?.name || 'Proyecto'
          }
          currentHours={getTaskUserActualHours(finalizingTask.id)}
          allocatedHours={getTaskAllocatedHours(finalizingTask.id)}
          onConfirmFinalize={handleConfirmFinalizeTask}
        />
      )}

      {/* Modal para Crear y Registrar Tareas Extraordinarias Sin Empresa */}
      {isExtraordinaryModalOpen && (
        <CreateExtraordinaryTaskModal
          isOpen={isExtraordinaryModalOpen}
          onClose={() => setIsExtraordinaryModalOpen(false)}
          onSubmit={(data) => {
            addExtraordinaryTask({
              name: data.name,
              description: data.description,
              plannedHours: data.plannedHours,
              category: data.category,
              userId: currentUserId,
              userName: currentMember?.name || user?.name || 'Colaborador',
            });
            addToast(
              `Tarea extraordinaria "${data.name}" agregada a "Nueva Tarea Asignada".`,
              'success'
            );
          }}
        />
      )}

      {/* Modal de Finalizar Revisión para Supervisor / Gerente / Socio */}
      {reviewModalTask && (
        <FinalizeReviewModal
          isOpen={Boolean(reviewModalTask)}
          onClose={() => setReviewModalTask(null)}
          task={reviewModalTask.task}
          projectName={reviewModalTask.projectName}
          companyName={reviewModalTask.companyName}
        />
      )}

      {/* Modal Rápido para Devolver Tarea a En Proceso desde Revisión o Finalizadas */}
      {returnModalTask && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-fade-in"
          onClick={() => !isSubmittingReturnModal && setReturnModalTask(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full shadow-2xl overflow-hidden animate-scale-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700 block">
                  Revisión de Actividad
                </span>
                <h3 className="text-base font-bold text-slate-900 mt-0.5">
                  Devolver a En Proceso
                </h3>
                <p className="text-xs text-slate-500 truncate mt-0.5">
                  {returnModalTask.name}
                </p>
              </div>
              <button
                type="button"
                disabled={isSubmittingReturnModal}
                onClick={() => setReturnModalTask(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3">
              <label className="text-xs font-semibold text-slate-700 block">
                Observaciones de corrección <span className="text-blue-700">*</span>
              </label>
              <textarea
                rows={3}
                autoFocus
                value={returnModalReason}
                onChange={(e) => setReturnModalReason(e.target.value)}
                placeholder="Indica qué correcciones o papeles de trabajo (PT) se requieren para volver a enviar a revisión..."
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 resize-none"
              />
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isSubmittingReturnModal}
                onClick={() => setReturnModalTask(null)}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isSubmittingReturnModal || !returnModalReason.trim()}
                onClick={async () => {
                  if (!returnModalReason.trim()) return;
                  setIsSubmittingReturnModal(true);
                  try {
                    const targetProj = projects.find((p) => p.id === returnModalTask.projectId);
                    const reviewerRoleLabel =
                      normRole === 'Colaborador' &&
                      targetProj &&
                      isUserServiceLead(targetProj, currentUserId || currentMember?.id)
                        ? 'Encargado'
                        : normRole;
                    const res = await returnTaskReviewInFirestore({
                      taskId: returnModalTask.id,
                      projectId: returnModalTask.projectId,
                      taskTitle: returnModalTask.name,
                      reviewer: {
                        uid: currentUserId || currentMember?.id || 'revisor',
                        name: currentMember?.name || user?.name || 'Supervisor',
                        role: reviewerRoleLabel,
                      },
                      returnNotes: returnModalReason.trim(),
                    });
                    if (res.success) {
                      addToast('Actividad devuelta a "En Proceso" con observaciones.', 'info');
                      setReturnModalTask(null);
                      setReturnModalReason('');
                    } else {
                      addToast(res.error || 'No se pudo devolver la actividad.', 'error');
                    }
                  } finally {
                    setIsSubmittingReturnModal(false);
                  }
                }}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg cursor-pointer inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isSubmittingReturnModal ? 'Devolviendo...' : 'Regresar a En Proceso'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
