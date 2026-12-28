import { useState, useMemo, useEffect, useRef } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import {
  Search,
  X,
  CheckCircle2,
  Plus,
  PlusCircle,
  Clock,
  Layers,
  Filter,
  ArrowUpDown,
  Check,
  RotateCcw,
  Flag,
  MoreVertical,
  MessageSquare,
  Menu,
  ChevronDown,
} from 'lucide-react';
import { useCheckinStore } from '../../store/useCheckinStore';
import { useRayonerStore } from '../../store/useRayonerStore';
import { useTeamStore } from '../../store/useTeamStore';
import { useOperationalCatalogSync } from '../../hooks/useLiveTeamTimers';
import {
  doesTaskBelongToUser,
  finalizeTaskReviewInFirestore,
  returnTaskReviewInFirestore,
} from '../../services/taskService';
import {
  canUserReviewTaskInProject,
  isTaskSupervisedByUser,
  isUserServiceLead,
} from '../../services/projectService';
import { formatMinutesSexagesimal } from '../../services/attendanceService';
import { auth, db } from '../../services/firebase';
import { normalizeRole } from '../../services/rbac';
import type { TaskNode } from '../../types/rayoner';
import { formatTaskCode, formatReadableDueDate } from './taskFormatters';
import { TaskDetailDrawer } from './TaskDetailDrawer';
import { FinalizeTaskModal } from './FinalizeTaskModal';
import { FinalizeReviewModal } from './FinalizeReviewModal';
import { UserCalendarView } from './UserCalendarView';
import { CreateExtraordinaryTaskModal } from './CreateExtraordinaryTaskModal';
import { RayonerTaskModal } from '../manager/rayoner/RayonerTaskModal';
import { ProjectTeamAssignmentModal } from '../manager/rayoner/ProjectTeamAssignmentModal';
import { PlayTimerRingButton } from '../../components/common/PlayTimerRingButton';
import {
  PendingReviewsView,
  filterPendingReviewsForReviewer,
} from './PendingReviewsView';

type TabType = 'board' | 'calendar';
type SortOrder = 'none' | 'asc' | 'desc' | 'hours_desc' | 'hours_asc' | 'due_date';

const STAGES: {
  id: 'pending' | 'progress' | 'review' | 'completed';
  title: string;
  subtitle: string;
  topBarClass: string;
}[] = [
    {
      id: 'pending',
      title: 'Pendientes',
      subtitle: 'Tareas no iniciadas',
      topBarClass: 'bg-gradient-to-r from-pink-500 to-rose-400',
    },
    {
      id: 'progress',
      title: 'En Proceso',
      subtitle: 'Actividades en desarrollo',
      topBarClass: 'bg-gradient-to-r from-orange-400 to-amber-400',
    },
    {
      id: 'review',
      title: 'En Revisión',
      subtitle: 'Esperando visto bueno del supervisor',
      topBarClass: 'bg-gradient-to-r from-blue-500 to-indigo-400',
    },
    {
      id: 'completed',
      title: 'Finalizadas',
      subtitle: 'Concluidas y cerradas',
      topBarClass: 'bg-gradient-to-r from-emerald-400 to-teal-400',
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
    'bg-blue-700/90 text-slate-100 dark:bg-blue-500/20 dark:text-blue-300',
    'bg-blue-100 text-blue-900 dark:bg-white/[0.07] dark:text-slate-300',
    'bg-slate-800 text-slate-100 dark:bg-white/[0.08] dark:text-slate-200',
    'bg-sky-100 text-sky-900 dark:bg-sky-500/15 dark:text-sky-300/90',
    'bg-blue-900 text-slate-100 dark:bg-blue-500/15 dark:text-blue-200/90',
    'bg-slate-200 text-slate-800 dark:bg-white/[0.06] dark:text-slate-300',
  ];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) % tones.length;
  }
  return tones[Math.abs(hash) % tones.length];
}

function getPriorityWeight(priority?: string): number {
  switch ((priority || 'medium').toLowerCase()) {
    case 'urgent':
      return 0;
    case 'high':
      return 1;
    case 'medium':
      return 2;
    case 'low':
      return 3;
    default:
      return 2;
  }
}

function getPriorityBadgeMeta(priority?: string): {
  label: string;
  textClass: string;
  pillClass: string;
} {
  switch ((priority || 'medium').toLowerCase()) {
    case 'urgent':
      return {
        label: 'Urgente',
        textClass: 'text-rose-700 dark:text-rose-400/90',
        pillClass: 'bg-pink-500/90 text-white',
      };
    case 'high':
      return {
        label: 'Alta',
        textClass: 'text-rose-700 dark:text-rose-400/90',
        pillClass: 'bg-pink-500/90 text-white',
      };
    case 'low':
      return {
        label: 'Baja',
        textClass: 'text-slate-600 dark:text-slate-400',
        pillClass: 'bg-blue-400/90 text-white',
      };
    default:
      return {
        label: 'Media',
        textClass: 'text-amber-700 dark:text-amber-300/80',
        pillClass: 'bg-teal-400/90 text-white',
      };
  }
}

export function KanbanBoard() {
  useOperationalCatalogSync();
  const { user, userPermissionsDirectory, addToast } = useCheckinStore();
  const { teams, fetchTeams } = useTeamStore();
  const {
    tasks,
    projects,
    clients,
    assignments,
    taskActualHours,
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
  const [boardSubView, setBoardSubView] = useState<'kanban' | 'reviews'>('kanban');
  const [approvingTaskId, setApprovingTaskId] = useState<string | null>(null);
  const [activeBoardProjectId, setActiveBoardProjectId] = useState<string>('all');
  const [isProjectMenuOpen, setIsProjectMenuOpen] = useState(false);
  const [projectMenuSearch, setProjectMenuSearch] = useState('');
  const projectMenuRef = useRef<HTMLDivElement>(null);
  const [selectedRubro, setSelectedRubro] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [selectedPriority, setSelectedPriority] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [sortOrder, setSortOrder] = useState<SortOrder>('none');
  const [openColumnMenuId, setOpenColumnMenuId] = useState<string | null>(null);
  const [isProjectTaskModalOpen, setIsProjectTaskModalOpen] = useState(false);
  const [isTeamAssignModalOpen, setIsTeamAssignModalOpen] = useState(false);

  // Persistencia de orden manual por columna, tareas promovidas y columnas expandidas
  const [manualTaskOrder, setManualTaskOrder] = useState<Record<string, number>>({});
  const [promotedPendingIds, setPromotedPendingIds] = useState<string[]>([]);
  const [expandedColumns, setExpandedColumns] = useState<Record<string, boolean>>({});
  const [hiddenModalStageId, setHiddenModalStageId] = useState<
    'pending' | 'progress' | 'review' | 'completed' | null
  >(null);
  const [hiddenQueueSearch, setHiddenQueueSearch] = useState('');

  useEffect(() => {
    if (!isProjectMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (projectMenuRef.current && !projectMenuRef.current.contains(event.target as Node)) {
        setIsProjectMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isProjectMenuOpen]);

  // Estados Drag & Drop nativo HTML5
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverStageId, setDragOverStageId] = useState<
    'pending' | 'progress' | 'review' | 'completed' | null
  >(null);
  const [dragOverTaskId, setDragOverTaskId] = useState<string | null>(null);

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

  useEffect(() => {
    if (canReview && teams.length === 0) {
      fetchTeams();
    }
  }, [canReview, teams.length, fetchTeams]);

  useEffect(() => {
    if (!canReview && boardSubView !== 'kanban') {
      setBoardSubView('kanban');
    }
  }, [canReview, boardSubView]);

  const pendingReviewTasks = useMemo(() => {
    if (!canReview) return [];
    return filterPendingReviewsForReviewer({
      tasks,
      projects,
      teams,
      teamMembers,
      userPermissionsDirectory,
      currentUser: user,
      authUid: auth?.currentUser?.uid,
    });
  }, [
    canReview,
    tasks,
    projects,
    teams,
    teamMembers,
    userPermissionsDirectory,
    user,
  ]);

  const handleApprovePendingReview = async (
    task: TaskNode,
    projectName?: string,
    companyName?: string
  ) => {
    if (approvingTaskId) return;
    setApprovingTaskId(task.id);
    try {
      const res = await finalizeTaskReviewInFirestore({
        taskId: task.id,
        projectId: task.projectId,
        taskTitle: task.name,
        projectName,
        companyName,
        reviewer: {
          uid: currentUserId || currentMember?.id || 'uid_revisor',
          name: currentMember?.name || user?.name || 'Supervisor',
          role: user?.role || normRole.toLowerCase(),
        },
        reviewNotes: '',
      });
      if (res.success) {
        addToast(`Revisión aprobada y finalizada para "${task.name}".`, 'success');
      } else {
        addToast(res.error || 'No se pudo aprobar la revisión.', 'error');
      }
    } finally {
      setApprovingTaskId(null);
    }
  };

  // Contador de segundos en vivo para re-renderizado suave del cronómetro activo
  const [liveClockTick, setLiveClockTick] = useState<number>(0);

  const currentUserId = user?.id || '';

  // Cargar orden personalizado y pendientes promovidas (localStorage + Firestore users/{uid})
  useEffect(() => {
    if (!currentUserId) return;
    let isCancelled = false;

    try {
      const cachedOrder = localStorage.getItem(`rb_task_board_order_${currentUserId}`);
      if (cachedOrder) {
        const parsed = JSON.parse(cachedOrder);
        if (parsed && typeof parsed === 'object') setManualTaskOrder(parsed);
      }
      const cachedPromoted = localStorage.getItem(`rb_task_board_promoted_${currentUserId}`);
      if (cachedPromoted) {
        const parsed = JSON.parse(cachedPromoted);
        if (Array.isArray(parsed)) setPromotedPendingIds(parsed);
      }
    } catch {
      // Ignorar errores de caché local
    }

    const loadRemotePreferences = async () => {
      if (!db || !auth?.currentUser) return;
      try {
        const snap = await getDoc(doc(db, 'users', currentUserId));
        if (!snap.exists() || isCancelled) return;
        const data = snap.data() as {
          taskBoardOrder?: Record<string, number>;
          promotedPendingTaskIds?: string[];
        };
        if (data?.taskBoardOrder && typeof data.taskBoardOrder === 'object') {
          setManualTaskOrder(data.taskBoardOrder);
          localStorage.setItem(
            `rb_task_board_order_${currentUserId}`,
            JSON.stringify(data.taskBoardOrder)
          );
        }
        if (Array.isArray(data?.promotedPendingTaskIds)) {
          setPromotedPendingIds(data.promotedPendingTaskIds);
          localStorage.setItem(
            `rb_task_board_promoted_${currentUserId}`,
            JSON.stringify(data.promotedPendingTaskIds)
          );
        }
      } catch {
        // Sin permisos o modo offline; mantener caché local
      }
    };

    loadRemotePreferences();
    return () => {
      isCancelled = true;
    };
  }, [currentUserId]);

  const persistBoardPreferences = async (
    nextOrder: Record<string, number>,
    nextPromoted: string[]
  ) => {
    if (!currentUserId) return;
    try {
      localStorage.setItem(`rb_task_board_order_${currentUserId}`, JSON.stringify(nextOrder));
      localStorage.setItem(
        `rb_task_board_promoted_${currentUserId}`,
        JSON.stringify(nextPromoted)
      );
    } catch {
      // Ignorar cuota de almacenamiento
    }
    if (!db || !auth?.currentUser) return;
    try {
      await setDoc(
        doc(db, 'users', currentUserId),
        {
          taskBoardOrder: nextOrder,
          promotedPendingTaskIds: nextPromoted,
        },
        { merge: true }
      );
    } catch {
      // Fallback silencioso a localStorage
    }
  };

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

  // Proyectos disponibles en el menú hamburguesa del Kanban:
  const baseTasksForBoard = useMemo(() => {
    if (isExecutiveRole && userAssignedTasks.length === 0) {
      return tasks.filter((t) => t.isActive !== false && t.isApplicable !== false);
    }
    return userAssignedTasks.filter((t) => t.isApplicable !== false);
  }, [isExecutiveRole, userAssignedTasks, tasks]);

  const boardProjectTabs = useMemo(() => {
    const map = new Map<
      string,
      { id: string; name: string; clientName?: string; taskCount: number; isExtraordinary?: boolean }
    >();

    const sourceProjects = isExecutiveRole
      ? projects.filter((p) => p.id !== 'prj-extraordinario')
      : projects.filter((p) => {
          if (p.id === 'prj-extraordinario') return false;
          const hasAssignedTask = userAssignedTasks.some((t) => t.projectId === p.id);
          if (hasAssignedTask) return true;
          const ids = [currentUserId, currentMember?.id, auth?.currentUser?.uid].filter(
            Boolean
          ) as string[];
          return ids.some(
            (uid) =>
              p.leadUserId === uid ||
              (Array.isArray(p.assignedUserIds) && p.assignedUserIds.includes(uid)) ||
              (Array.isArray(p.serviceLeadIds) && p.serviceLeadIds.includes(uid))
          );
        });

    sourceProjects.forEach((p) => {
      const cli = clients.find((c) => c.id === p.clientId);
      const count = baseTasksForBoard.filter((t) => t.projectId === p.id).length;
      map.set(p.id, {
        id: p.id,
        name: p.name,
        clientName: cli?.commercialName || cli?.name,
        taskCount: count,
      });
    });

    const extraordinaryTasks = baseTasksForBoard.filter(
      (t) => t.isExtraordinary || t.projectId === 'prj-extraordinario'
    );
    if (extraordinaryTasks.length > 0) {
      map.set('extraordinary', {
        id: 'extraordinary',
        name: 'Extraordinarias',
        taskCount: extraordinaryTasks.length,
        isExtraordinary: true,
      });
    }

    return Array.from(map.values());
  }, [projects, clients, userAssignedTasks, baseTasksForBoard, isExecutiveRole, currentUserId, currentMember]);

  useEffect(() => {
    if (
      activeBoardProjectId !== 'all' &&
      !boardProjectTabs.some((t) => t.id === activeBoardProjectId)
    ) {
      setActiveBoardProjectId('all');
    }
  }, [boardProjectTabs, activeBoardProjectId]);

  const activeBoardProject = useMemo(() => {
    if (!activeBoardProjectId || activeBoardProjectId === 'all' || activeBoardProjectId === 'extraordinary') {
      return null;
    }
    return projects.find((p) => p.id === activeBoardProjectId) || null;
  }, [projects, activeBoardProjectId]);

  const activeBoardProjectLabel = useMemo(() => {
    if (activeBoardProjectId === 'all') return 'Todos los proyectos';
    if (activeBoardProjectId === 'extraordinary') return 'Extraordinarias';
    return activeBoardProject?.name || 'Todos los proyectos';
  }, [activeBoardProjectId, activeBoardProject]);

  const activeProjectMembers = useMemo(() => {
    if (!activeBoardProject) return [];
    const memberIds = new Set<string>();
    if (activeBoardProject.leadUserId) memberIds.add(activeBoardProject.leadUserId);
    (activeBoardProject.serviceLeadIds || []).forEach((id) => memberIds.add(id));
    (activeBoardProject.assignedUserIds || []).forEach((id) => memberIds.add(id));
    tasks
      .filter((t) => t.projectId === activeBoardProject.id && t.isApplicable !== false)
      .forEach((t) => {
        if (t.leadUserId) memberIds.add(t.leadUserId);
        if (t.assignedToId) memberIds.add(t.assignedToId);
        if (t.assigned_to) memberIds.add(t.assigned_to);
        (t.assignedUserIds || []).forEach((id) => memberIds.add(id));
      });
    return teamMembers.filter((m) => memberIds.has(m.id));
  }, [activeBoardProject, tasks, teamMembers]);

  const canManageActiveProjectTeam = useMemo(() => {
    if (!activeBoardProject) return false;
    if (isExecutiveRole || effectiveRole === 'Supervisor') return true;
    const uid = currentUserId || currentMember?.id;
    return Boolean(uid && isUserServiceLead(activeBoardProject, uid));
  }, [activeBoardProject, isExecutiveRole, effectiveRole, currentUserId, currentMember]);

  // Rubros disponibles en las tareas del contexto
  const availableRubros = useMemo(() => {
    const rubros = new Set<string>();
    const sourceTasks =
      isExecutiveRole && (activeBoardProjectId || userAssignedTasks.length === 0)
        ? tasks.filter((t) => t.isApplicable !== false)
        : userAssignedTasks;
    sourceTasks
      .filter((t) => {
        if (!activeBoardProjectId || activeBoardProjectId === 'all') return true;
        if (activeBoardProjectId === 'extraordinary') {
          return t.isExtraordinary || t.projectId === 'prj-extraordinario';
        }
        return t.projectId === activeBoardProjectId;
      })
      .forEach((t) => {
        if (t.rubro) rubros.add(t.rubro);
        else if (typeof t.rubroNumber === 'number') rubros.add(`Rubro ${t.rubroNumber}`);
      });
    return Array.from(rubros);
  }, [userAssignedTasks, isExecutiveRole, activeBoardProjectId, tasks]);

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
    if (isExecutiveRole && (activeBoardProjectId || userAssignedTasks.length === 0)) {
      result = tasks.filter((t) => t.isActive !== false && t.isApplicable !== false);
    } else {
      result = userAssignedTasks.filter((t) => t.isApplicable !== false);
    }

    if (activeBoardProjectId === 'extraordinary') {
      result = result.filter((t) => t.isExtraordinary || t.projectId === 'prj-extraordinario');
    } else if (activeBoardProjectId && activeBoardProjectId !== 'all') {
      result = result.filter((t) => t.projectId === activeBoardProjectId);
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

    if (selectedPriority !== 'all') {
      result = result.filter((t) => (t.priority || 'medium').toLowerCase() === selectedPriority);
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
    activeBoardProjectId,
    selectedRubro,
    selectedStatus,
    selectedPriority,
    searchTerm,
    sortOrder,
    projects,
    clients,
    myActiveWorker,
    userTaskActualHours,
    tasks,
    isExecutiveRole,
  ]);

  const handleToggleTaskTimer = (
    task: TaskNode,
    displayProjectName: string,
    displayCompanyName: string
  ) => {
    const isCurrentlyActive = myActiveWorker?.taskId === task.id;
    if (isCurrentlyActive) {
      stopWorkerTimer(currentUserId);
      addToast(`Cronómetro en pausa para "${task.name}".`, 'info');
      return;
    }

    const runningSeconds = computeActiveLiveSeconds(task.id);
    const liveMinutes = Math.floor(runningSeconds / 60);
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
  };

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

  const handlePromoteHiddenTask = (taskId: string) => {
    const nextPromoted = Array.from(new Set([...promotedPendingIds, taskId]));
    setPromotedPendingIds(nextPromoted);
    persistBoardPreferences(manualTaskOrder, nextPromoted);
    const taskObj = tasks.find((t) => t.id === taskId);
    addToast(
      `Actividad "${taskObj?.name || taskId}" subida al tablero de Pendientes.`,
      'success'
    );
  };

  const getSortedColumnTasks = (
    stageId: 'pending' | 'progress' | 'review' | 'completed',
    columnTasks: TaskNode[]
  ): TaskNode[] => {
    return [...columnTasks].sort((a, b) => {
      const aOrder = manualTaskOrder[a.id];
      const bOrder = manualTaskOrder[b.id];
      const hasA = typeof aOrder === 'number';
      const hasB = typeof bOrder === 'number';
      if (hasA && hasB && aOrder !== bOrder) return aOrder - bOrder;
      if (hasA && !hasB) return -1;
      if (!hasA && hasB) return 1;

      if (stageId === 'pending') {
        const aDue = (a.dueDate || '').trim() || '9999-12-31';
        const bDue = (b.dueDate || '').trim() || '9999-12-31';
        if (aDue !== bDue) return aDue.localeCompare(bDue);

        const pDiff = getPriorityWeight(a.priority) - getPriorityWeight(b.priority);
        if (pDiff !== 0) return pDiff;

        return (a.activityNumber || 9999) - (b.activityNumber || 9999);
      }

      return 0;
    });
  };

  const handleDropOnTarget = (
    targetStageId: 'pending' | 'progress' | 'review' | 'completed',
    targetTaskId: string | null
  ) => {
    if (!draggedTaskId) return;
    const draggedTask = filteredTasks.find((t) => t.id === draggedTaskId);
    setDraggedTaskId(null);
    setDragOverStageId(null);
    setDragOverTaskId(null);
    if (!draggedTask) return;

    const sourceStageId = getEffectiveColumnId(draggedTask);
    const actorName = currentMember?.name || user?.name || 'Usuario';

    // Reordenamiento dentro de la misma columna
    if (sourceStageId === targetStageId) {
      const currentOrdered = getSortedColumnTasks(
        targetStageId,
        filteredTasks.filter((t) => getEffectiveColumnId(t) === targetStageId)
      );
      const filteredList = currentOrdered.filter((t) => t.id !== draggedTask.id);
      let insertIdx = filteredList.length;
      if (targetTaskId && targetTaskId !== draggedTask.id) {
        const idxFound = filteredList.findIndex((t) => t.id === targetTaskId);
        if (idxFound !== -1) insertIdx = idxFound;
      }
      filteredList.splice(insertIdx, 0, draggedTask);

      const nextOrder: Record<string, number> = { ...manualTaskOrder };
      filteredList.forEach((item, index) => {
        nextOrder[item.id] = index + 1;
      });
      setManualTaskOrder(nextOrder);
      persistBoardPreferences(nextOrder, promotedPendingIds);
      return;
    }

    // Validación de rol al mover hacia FINALIZADAS
    const project = projects.find((p) => p.id === draggedTask.projectId);
    const canReviewDragged = canUserReviewTaskInProject(
      { id: currentUserId || currentMember?.id, role: user?.role },
      project,
      draggedTask
    );

    if (targetStageId === 'completed' && !canReviewDragged) {
      addToast(
        'Las actividades requieren validación de tu Encargado o Supervisor en "En Revisión" antes de pasar a Finalizadas.',
        'error'
      );
      return;
    }

    // Detener cronómetro activo si sale de En Proceso hacia otra columna
    if (myActiveWorker?.taskId === draggedTask.id && targetStageId !== 'progress') {
      stopWorkerTimer(currentUserId);
    }

    if (targetStageId === 'completed' && draggedTask.reviewStatus !== 'lead_reviewed') {
      const client = clients.find(
        (c) => c.id === (project?.clientId || draggedTask.companyId)
      );
      setReviewModalTask({
        task: draggedTask,
        projectName: project?.name || draggedTask.projectName,
        companyName: client?.commercialName || client?.name || draggedTask.companyName,
      });
      return;
    }

    // Actualizar posición manual en columna destino si cayó sobre una tarjeta específica
    const targetOrdered = getSortedColumnTasks(
      targetStageId,
      filteredTasks.filter((t) => getEffectiveColumnId(t) === targetStageId)
    );
    let insertIdx = targetOrdered.length;
    if (targetTaskId) {
      const foundIdx = targetOrdered.findIndex((t) => t.id === targetTaskId);
      if (foundIdx !== -1) insertIdx = foundIdx;
    }
    targetOrdered.splice(insertIdx, 0, draggedTask);
    const nextOrder: Record<string, number> = { ...manualTaskOrder };
    targetOrdered.forEach((item, index) => {
      nextOrder[item.id] = index + 1;
    });
    const nextPromoted = promotedPendingIds.filter((id) => id !== draggedTask.id);
    setManualTaskOrder(nextOrder);
    setPromotedPendingIds(nextPromoted);
    persistBoardPreferences(nextOrder, nextPromoted);

    moveTaskStatus(draggedTask.id, targetStageId, currentUserId, actorName);
    const targetStageLabel =
      STAGES.find((s) => s.id === targetStageId)?.title || targetStageId;
    addToast(`"${draggedTask.name}" movida a ${targetStageLabel}.`, 'info');
  };

  const handleOpenAddActivity = () => {
    if (activeBoardProject && activeBoardProjectId !== 'extraordinary') {
      setIsProjectTaskModalOpen(true);
    } else {
      setIsExtraordinaryModalOpen(true);
    }
  };

  const renderBoard = () => {
    const promotedSet = new Set(promotedPendingIds);
    const columnStateByStage = STAGES.reduce(
      (acc, st) => {
        const raw = filteredTasks.filter((t) => getEffectiveColumnId(t) === st.id);
        const sorted = getSortedColumnTasks(st.id, raw);
        const isExpanded = Boolean(expandedColumns[st.id]);
        if (isExpanded || searchTerm.trim()) {
          acc[st.id] = { all: sorted, visible: sorted, hidden: [] };
          return acc;
        }
        const initialSeven = sorted.slice(0, 7);
        const initialSet = new Set(initialSeven.map((t) => t.id));
        const promotedExtras = sorted.filter(
          (t) => promotedSet.has(t.id) && !initialSet.has(t.id)
        );
        const visible = [...initialSeven, ...promotedExtras];
        const visibleSet = new Set(visible.map((t) => t.id));
        const hidden = sorted.filter((t) => !visibleSet.has(t.id));
        acc[st.id] = { all: sorted, visible, hidden };
        return acc;
      },
      {} as Record<
        'pending' | 'progress' | 'review' | 'completed',
        { all: TaskNode[]; visible: TaskNode[]; hidden: TaskNode[] }
      >
    );

    const activeHiddenStageMeta = hiddenModalStageId
      ? STAGES.find((s) => s.id === hiddenModalStageId) || null
      : null;
    const activeHiddenTasks = hiddenModalStageId
      ? columnStateByStage[hiddenModalStageId]?.hidden || []
      : [];

    const filteredProjectTabs = boardProjectTabs.filter((tab) => {
      const q = projectMenuSearch.trim().toLowerCase();
      if (!q) return true;
      return (
        tab.name.toLowerCase().includes(q) ||
        (tab.clientName || '').toLowerCase().includes(q)
      );
    });

    const isReviewsSubView = canReview && boardSubView === 'reviews';

    return (
      <div className="w-full max-w-none flex-1 flex flex-col px-4 sm:px-6 lg:px-8 py-5 space-y-5 bg-[#F4F6FA] dark:bg-[#0B0F17]">
        {/* Cabecera Dinámica: Botón Hamburguesa + Switch Segmentado (Supervisor/Gerente/Socio) + Equipo */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-1">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative" ref={projectMenuRef}>
              <button
                type="button"
                onClick={() => {
                  setProjectMenuSearch('');
                  setIsProjectMenuOpen((prev) => !prev);
                }}
                className="inline-flex items-center gap-2.5 px-3 py-2 rounded-lg bg-white dark:bg-[#121826] border border-slate-200/80 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-slate-700 text-slate-800 dark:text-slate-100 text-sm font-semibold shadow-2xs transition-colors cursor-pointer"
              >
                <Menu className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                <span className="truncate max-w-[260px] sm:max-w-[340px]">
                  {activeBoardProjectLabel}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                    isProjectMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {isProjectMenuOpen && (
                <div className="absolute left-0 mt-2 bg-white dark:bg-[#121826] border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl w-80 max-h-[65vh] flex flex-col overflow-hidden z-40">
                  {boardProjectTabs.length > 5 && (
                    <div className="p-2.5 border-b border-slate-100 dark:border-white/[0.06]">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          autoFocus
                          value={projectMenuSearch}
                          onChange={(e) => setProjectMenuSearch(e.target.value)}
                          placeholder="Buscar proyecto o empresa..."
                          className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 outline-none focus:border-blue-500"
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
                    {/* Primera opción fija: Todos (All) */}
                    <button
                      type="button"
                      onClick={() => {
                        setActiveBoardProjectId('all');
                        setSelectedRubro('all');
                        setBoardSubView('kanban');
                        setIsProjectMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                        activeBoardProjectId === 'all'
                          ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300 font-semibold'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.05] font-medium'
                      }`}
                    >
                      <span>Todos los proyectos</span>
                      <span className="text-[11px] tabular-nums opacity-75">
                        {baseTasksForBoard.length}
                      </span>
                    </button>

                    {filteredProjectTabs.map((tab) => {
                      const isSelected = tab.id === activeBoardProjectId;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => {
                            setActiveBoardProjectId(tab.id);
                            setSelectedRubro('all');
                            setBoardSubView('kanban');
                            setIsProjectMenuOpen(false);
                          }}
                          className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300 font-semibold'
                              : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.05]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs truncate">{tab.name}</div>
                            {tab.clientName && (
                              <div className="text-[11px] font-normal text-slate-400 dark:text-slate-500 truncate">
                                {tab.clientName}
                              </div>
                            )}
                          </div>
                          <span className="text-[11px] tabular-nums opacity-75 shrink-0">
                            {tab.taskCount}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Switch segmentado limpio: visible solo para Supervisor, Gerente y Socio */}
            {canReview && (
              <div className="inline-flex items-center p-1 rounded-xl bg-slate-200/70 dark:bg-white/[0.05] gap-1">
                <button
                  type="button"
                  onClick={() => setBoardSubView('kanban')}
                  className={`transition-all cursor-pointer ${
                    !isReviewsSubView
                      ? 'bg-white dark:bg-[#121826] text-slate-800 dark:text-slate-100 shadow-sm font-semibold rounded-lg px-3 py-1.5 text-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-medium px-3 py-1.5 text-xs rounded-lg'
                  }`}
                >
                  Mi Tablero Kanban
                </button>
                <button
                  type="button"
                  onClick={() => setBoardSubView('reviews')}
                  className={`inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                    isReviewsSubView
                      ? 'bg-white dark:bg-[#121826] text-slate-800 dark:text-slate-100 shadow-sm font-semibold rounded-lg px-3 py-1.5 text-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-medium px-3 py-1.5 text-xs rounded-lg'
                  }`}
                >
                  <span>Revisiones Pendientes</span>
                  <span className="bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-300 text-[10px] font-semibold px-2 py-0.5 rounded-full tabular-nums">
                    {pendingReviewTasks.length}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Avatares del equipo asignado al proyecto activo + botón circular + */}
          {!isReviewsSubView && activeBoardProject && (
            <div className="flex items-center gap-2 shrink-0">
              <div className="flex -space-x-2 items-center">
                {activeProjectMembers.slice(0, 5).map((member) => {
                  const photo = member.photoURL || (member as any).avatarUrl;
                  return (
                    <div
                      key={member.id}
                      title={`${member.name} (${member.roleTitle || member.role || 'Colaborador'})`}
                      className={`w-8 h-8 rounded-full ring-2 ring-white dark:ring-[#0B0F17] flex items-center justify-center text-[11px] font-semibold overflow-hidden select-none ${
                        !photo ? getAvatarTone(member.name) : 'bg-white'
                      }`}
                    >
                      {photo ? (
                        <img
                          src={photo}
                          alt={member.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span>{getInitials(member.name)}</span>
                      )}
                    </div>
                  );
                })}
                {activeProjectMembers.length > 5 && (
                  <div className="w-8 h-8 rounded-full ring-2 ring-white dark:ring-[#0B0F17] bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-semibold flex items-center justify-center">
                    +{activeProjectMembers.length - 5}
                  </div>
                )}
              </div>

              {canManageActiveProjectTeam && (
                <button
                  type="button"
                  onClick={() => setIsTeamAssignModalOpen(true)}
                  title="Asignar integrantes a este servicio"
                  aria-label="Asignar integrantes a este servicio"
                  className="w-8 h-8 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-blue-600 hover:border-blue-400 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Contenido principal: Revisiones Pendientes o Tablero Kanban */}
        {isReviewsSubView ? (
          <PendingReviewsView
            reviews={pendingReviewTasks}
            projects={projects}
            clients={clients}
            teamMembers={teamMembers}
            userPermissionsDirectory={userPermissionsDirectory}
            taskActualHours={taskActualHours}
            userTaskActualHours={userTaskActualHours}
            onViewDetail={(task) => setSelectedTaskForDetail(task)}
            onReturnWithNotes={(task) => {
              setReturnModalTask(task);
              setReturnModalReason('');
            }}
            onApproveAndFinalize={handleApprovePendingReview}
            approvingTaskId={approvingTaskId}
          />
        ) : (
          <>
            {/* Barra de Filtros Secundarios Compacta */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex items-center flex-wrap gap-2">
            {/* Buscador */}
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Buscar actividad..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-8 pr-8 py-1.5 bg-white dark:bg-white/[0.04] border border-slate-200/80 dark:border-transparent focus:border-blue-500 dark:focus:border-slate-700 rounded-lg text-xs text-slate-700 dark:text-slate-300 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-hidden transition-colors"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Filtro: Rubro */}
            {availableRubros.length > 0 && (
              <div className="inline-flex items-center gap-1.5 bg-white dark:bg-white/[0.04] border border-slate-200/80 dark:border-transparent focus-within:border-blue-500 dark:focus-within:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-300 transition-colors">
                <Layers className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">Rubro:</span>
                <select
                  value={selectedRubro}
                  onChange={(e) => setSelectedRubro(e.target.value)}
                  className="bg-transparent border-0 text-xs font-medium text-slate-700 dark:text-slate-300 focus:outline-hidden cursor-pointer max-w-[140px] truncate"
                >
                  <option value="all" className="bg-white dark:bg-[#121826] text-slate-900 dark:text-slate-200">
                    Todos ({availableRubros.length})
                  </option>
                  {availableRubros.map((r) => (
                    <option
                      key={r}
                      value={r}
                      className="bg-white dark:bg-[#121826] text-slate-900 dark:text-slate-200"
                    >
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Filtro: Prioridad */}
            <div className="inline-flex items-center gap-1.5 bg-white dark:bg-white/[0.04] border border-slate-200/80 dark:border-transparent focus-within:border-blue-500 dark:focus-within:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-300 transition-colors">
              <Flag className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">Prioridad:</span>
              <select
                value={selectedPriority}
                onChange={(e) => setSelectedPriority(e.target.value)}
                className="bg-transparent border-0 text-xs font-medium text-slate-700 dark:text-slate-300 focus:outline-hidden cursor-pointer"
              >
                <option value="all" className="bg-white dark:bg-[#121826] text-slate-900 dark:text-slate-200">
                  Todas
                </option>
                <option value="urgent" className="bg-white dark:bg-[#121826] text-slate-900 dark:text-slate-200">
                  Urgente
                </option>
                <option value="high" className="bg-white dark:bg-[#121826] text-slate-900 dark:text-slate-200">
                  Alta
                </option>
                <option value="medium" className="bg-white dark:bg-[#121826] text-slate-900 dark:text-slate-200">
                  Media
                </option>
                <option value="low" className="bg-white dark:bg-[#121826] text-slate-900 dark:text-slate-200">
                  Baja
                </option>
              </select>
            </div>

            {/* Filtro: Estatus */}
            <div className="inline-flex items-center gap-1.5 bg-white dark:bg-white/[0.04] border border-slate-200/80 dark:border-transparent focus-within:border-blue-500 dark:focus-within:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-300 transition-colors">
              <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">Estatus:</span>
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                className="bg-transparent border-0 text-xs font-medium text-slate-700 dark:text-slate-300 focus:outline-hidden cursor-pointer"
              >
                <option value="all" className="bg-white dark:bg-[#121826] text-slate-900 dark:text-slate-200">
                  Todos ({filteredTasks.length})
                </option>
                <option value="pending" className="bg-white dark:bg-[#121826] text-slate-900 dark:text-slate-200">
                  Pendientes
                </option>
                <option value="progress" className="bg-white dark:bg-[#121826] text-slate-900 dark:text-slate-200">
                  En Proceso
                </option>
                <option value="overtime" className="bg-white dark:bg-[#121826] text-slate-900 dark:text-slate-200">
                  Sobretiempo
                </option>
                <option value="review" className="bg-white dark:bg-[#121826] text-slate-900 dark:text-slate-200">
                  En Revisión
                </option>
                <option value="completed" className="bg-white dark:bg-[#121826] text-slate-900 dark:text-slate-200">
                  Finalizadas
                </option>
              </select>
            </div>
          </div>

          {/* Derecha: Píldora Ordenar por */}
          <div className="inline-flex items-center gap-1.5 bg-white dark:bg-white/[0.04] border border-slate-200/80 dark:border-transparent focus-within:border-blue-500 dark:focus-within:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-300 self-start xl:self-auto shrink-0 transition-colors">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">Ordenar:</span>
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as SortOrder)}
              className="bg-transparent border-0 text-xs font-medium text-slate-700 dark:text-slate-300 focus:outline-hidden cursor-pointer"
            >
              <option value="none" className="bg-white dark:bg-[#121826] text-slate-900 dark:text-slate-200">
                Prioridad operativa
              </option>
              <option value="due_date" className="bg-white dark:bg-[#121826] text-slate-900 dark:text-slate-200">
                Fecha de entrega
              </option>
              <option value="hours_desc" className="bg-white dark:bg-[#121826] text-slate-900 dark:text-slate-200">
                Mayor tiempo invertido
              </option>
              <option value="hours_asc" className="bg-white dark:bg-[#121826] text-slate-900 dark:text-slate-200">
                Menor tiempo invertido
              </option>
              <option value="asc" className="bg-white dark:bg-[#121826] text-slate-900 dark:text-slate-200">
                Nombre (A-Z)
              </option>
              <option value="desc" className="bg-white dark:bg-[#121826] text-slate-900 dark:text-slate-200">
                Nombre (Z-A)
              </option>
            </select>
          </div>
        </div>

        {/* Estado vacío cuando no hay tareas asignadas */}
        {userAssignedTasks.length === 0 && filteredTasks.length === 0 && (
          <div className="p-8 bg-white dark:bg-[#121826] border border-slate-200/80 dark:border-white/[0.06] rounded-lg text-center space-y-3">
            <p className="text-sm font-medium text-slate-800 dark:text-[#E2E8F0]">
              Aún no tienes actividades asignadas en este servicio
            </p>
            <p className="text-xs text-slate-500 dark:text-[#94A3B8] max-w-md mx-auto">
              Tu jornada se contabiliza como tiempo general. Puedes registrar una nueva actividad con el botón inferior.
            </p>
            <button
              type="button"
              onClick={handleOpenAddActivity}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Añadir actividad</span>
            </button>
          </div>
        )}

        {/* Estado vacío por filtros aplicados */}
        {userAssignedTasks.length > 0 && filteredTasks.length === 0 && (
          <div className="p-8 bg-white dark:bg-[#121826] border border-slate-200/80 dark:border-white/[0.06] rounded-lg text-center space-y-2">
            <p className="text-sm font-medium text-slate-800 dark:text-[#E2E8F0]">
              No hay actividades que coincidan con los filtros seleccionados
            </p>
            <button
              type="button"
              onClick={() => {
                setSelectedRubro('all');
                setSelectedStatus('all');
                setSelectedPriority('all');
                setSearchTerm('');
              }}
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Limpiar filtros
            </button>
          </div>
        )}

        {/* 4 Columnas del Tablero Kanban Fiel a la Referencia */}
        <div className="flex-1 w-full pb-16">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5 items-start w-full">
            {STAGES.map((stage) => {
              const stageData = columnStateByStage[stage.id];
              const allColumnTasks = stageData.all;
              const visibleColumnTasks = stageData.visible;
              const hiddenColumnTasks = stageData.hidden;
              const hasHiddenTasks = hiddenColumnTasks.length > 0 && !searchTerm.trim();
              const isColumnExpanded = Boolean(expandedColumns[stage.id]);
              const isColumnDragOver = dragOverStageId === stage.id && draggedTaskId !== null;

              return (
                <div
                  key={stage.id}
                  id={stage.id === 'review' ? 'board-in-review-col' : undefined}
                  data-tour={stage.id === 'progress' ? 'board-column-progress' : undefined}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverStageId !== stage.id) setDragOverStageId(stage.id);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      if (dragOverStageId === stage.id) setDragOverStageId(null);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleDropOnTarget(stage.id, null);
                  }}
                  className={`bg-white dark:bg-[#121826] rounded-lg shadow-[0_2px_8px_rgba(15,23,42,0.04)] dark:border dark:border-white/[0.06] flex flex-col overflow-hidden min-w-0 transition-shadow ${
                    isColumnDragOver ? 'ring-2 ring-blue-500/30' : ''
                  }`}
                >
                  {/* Barra fina superior de 3px */}
                  <div className={`h-[3px] w-full ${stage.topBarClass}`} />

                  {/* Encabezado minimalista */}
                  <div className="px-4 py-3.5 flex items-center justify-between relative">
                    <div className="flex items-center gap-2 min-w-0">
                      <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200 truncate">
                        {stage.title}
                      </h3>
                      <span className="text-xs text-slate-400 dark:text-slate-500 font-medium tabular-nums">
                        {allColumnTasks.length}
                      </span>
                    </div>

                    <div className="relative">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenColumnMenuId((prev) => (prev === stage.id ? null : stage.id))
                        }
                        aria-label={`Opciones de ${stage.title}`}
                        className="p-1 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>

                      {openColumnMenuId === stage.id && (
                        <div className="absolute right-0 mt-1 w-44 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg py-1 z-30 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setOpenColumnMenuId(null);
                              handleOpenAddActivity();
                            }}
                            className="w-full text-left px-3 py-1.5 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Añadir actividad
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenColumnMenuId(null);
                              setSortOrder('due_date');
                            }}
                            className="w-full text-left px-3 py-1.5 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Ordenar por fecha
                          </button>
                          {hasHiddenTasks && (
                            <button
                              type="button"
                              onClick={() => {
                                setOpenColumnMenuId(null);
                                setHiddenQueueSearch('');
                                setHiddenModalStageId(stage.id);
                              }}
                              className="w-full text-left px-3 py-1.5 text-blue-700 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              Ver ocultas ({hiddenColumnTasks.length})
                            </button>
                          )}
                          {isColumnExpanded && allColumnTasks.length > 7 && (
                            <button
                              type="button"
                              onClick={() => {
                                setOpenColumnMenuId(null);
                                setExpandedColumns((prev) => ({ ...prev, [stage.id]: false }));
                              }}
                              className="w-full text-left px-3 py-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              Limitar a 7 visibles
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Tarjetas Apiladas dentro de la Columna */}
                  <div className="px-3 pb-3 space-y-2.5 min-h-[160px]">
                    {visibleColumnTasks.map((task, idx) => {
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
                      const tiempoInvertidoMinutos = storedActualMinutes + liveMinutes;
                      const isOverTime =
                        stageId !== 'completed' && allocatedMinutes > 0 && tiempoInvertidoMinutos > allocatedMinutes;

                      const esRevisor = canUserReviewTaskInProject(
                        { id: currentUserId || currentMember?.id, role: user?.role },
                        project,
                        task
                      );
                      const ownerId = task.leadUserId || task.assignedToId || task.assigned_to || '';
                      const ownerMember = teamMembers.find((m) => m.id === ownerId);
                      const taskOwnerName =
                        task.leadUserName ||
                        task.assignedToName ||
                        ownerMember?.name ||
                        currentMember?.name ||
                        user?.name ||
                        'Responsable';
                      const ownerPhoto = ownerMember?.photoURL || (ownerMember as any)?.avatarUrl;

                      const taskCode = formatTaskCode(task.activityNumber, idx + 1);
                      const dueInfo = formatReadableDueDate(task.dueDate, stageId === 'completed');
                      const priorityMeta = getPriorityBadgeMeta(task.priority);
                      const notesCount = Array.isArray(task.notes) ? task.notes.length : 0;

                      const isBeingDragged = draggedTaskId === task.id;
                      const isDropTarget = dragOverTaskId === task.id && draggedTaskId !== task.id;

                      return (
                        <div key={task.id} className="space-y-2.5">
                          {/* Placeholder rayado diagonal al arrastrar encima */}
                          {isDropTarget && (
                            <div className="h-24 bg-[repeating-linear-gradient(-45deg,#f8fafc,#f8fafc_6px,#eef2f6_6px,#eef2f6_12px)] dark:bg-[repeating-linear-gradient(-45deg,rgba(255,255,255,0.02),rgba(255,255,255,0.02)_6px,rgba(255,255,255,0.05)_6px,rgba(255,255,255,0.05)_12px)] border border-slate-200 dark:border-slate-700 rounded-md" />
                          )}

                          <div
                            draggable
                            onDragStart={(e) => {
                              const targetEl = e.target as HTMLElement | null;
                              if (targetEl?.closest('button, a, select, input, textarea')) {
                                e.preventDefault();
                                return;
                              }
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', task.id);
                              setDraggedTaskId(task.id);
                            }}
                            onDragEnd={() => {
                              setDraggedTaskId(null);
                              setDragOverStageId(null);
                              setDragOverTaskId(null);
                            }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              e.dataTransfer.dropEffect = 'move';
                              if (dragOverTaskId !== task.id) setDragOverTaskId(task.id);
                              if (dragOverStageId !== stage.id) setDragOverStageId(stage.id);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              handleDropOnTarget(stage.id, task.id);
                            }}
                            onClick={() => setSelectedTaskForDetail(task)}
                            className={`bg-white dark:bg-[#161E2E] border border-slate-100 dark:border-white/[0.06] rounded-md p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.05)] hover:shadow-md transition-all cursor-grab active:cursor-grabbing min-w-0 select-none ${
                              isBeingDragged
                                ? 'shadow-xl rotate-[1deg] opacity-95 ring-1 ring-blue-500/30'
                                : ''
                            }`}
                          >
                            {/* 1. Fila Superior: Pill de Prioridad a la izq + Controles rápidos a la der */}
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className={`text-[10px] font-semibold px-2 py-0.5 rounded shrink-0 ${priorityMeta.pillClass}`}
                                >
                                  {priorityMeta.label}
                                </span>
                                {isCurrentlyActive && (
                                  <span
                                    title="Cronómetro corriendo en vivo"
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-600 text-white tabular-nums"
                                  >
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 animate-pulse" />
                                    {formatMinutesSexagesimal(liveMinutes)}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                {(stageId === 'pending' || stageId === 'progress') && (
                                  <PlayTimerRingButton
                                    size={32}
                                    maxHours={10}
                                    elapsedSeconds={storedActualMinutes * 60 + runningSeconds}
                                    isRunning={isCurrentlyActive}
                                    onToggle={(e) => {
                                      e?.stopPropagation();
                                      handleToggleTaskTimer(task, displayProjectName, displayCompanyName);
                                    }}
                                    ariaLabel={isCurrentlyActive ? 'Pausar cronómetro' : 'Iniciar cronómetro'}
                                  />
                                )}

                                {stageId === 'progress' && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleOpenFinalizeModal(task);
                                    }}
                                    aria-label="Finalizar y enviar a revisión"
                                    title="Finalizar tarea y enviar a revisión"
                                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 dark:bg-blue-500/15 dark:text-blue-300 transition-colors cursor-pointer"
                                  >
                                    <Check className="w-3 h-3" />
                                    <span>Finalizar</span>
                                  </button>
                                )}

                                {(stageId === 'review' || stageId === 'completed') && esRevisor && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setReturnModalTask(task);
                                      setReturnModalReason('');
                                    }}
                                    aria-label="Devolver a En Proceso"
                                    title="Devolver a En Proceso con observaciones"
                                    className="w-6 h-6 rounded-full flex items-center justify-center text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                  </button>
                                )}

                                {(stageId === 'review' || stageId === 'completed') &&
                                  esRevisor &&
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
                                      className="w-6 h-6 rounded-full flex items-center justify-center text-white bg-blue-600 hover:bg-blue-700 transition-colors cursor-pointer"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                              </div>
                            </div>

                            {/* 2. Título de la Actividad (Máx 2 líneas) */}
                            <h4
                              className="text-[13px] font-medium text-slate-700 dark:text-slate-100 leading-snug my-2.5 line-clamp-2"
                              title={`${taskCode} · ${task.name}`}
                            >
                              {task.name}
                            </h4>

                            {activeBoardProjectId === 'all' && (
                              <div className="text-[11px] text-slate-400 dark:text-slate-500 truncate -mt-1.5 mb-2">
                                {task.isExtraordinary || task.projectId === 'prj-extraordinario'
                                  ? 'Actividad Extraordinaria'
                                  : `${displayCompanyName} · ${displayProjectName}`}
                              </div>
                            )}

                            {/* 3. Pie de la Tarjeta (Metadatos Minimalistas) */}
                            <div className="flex items-center justify-between gap-2 pt-0.5">
                              <div className="flex items-center gap-3 text-slate-400 text-[11px] tabular-nums min-w-0">
                                <span
                                  className="inline-flex items-center gap-1"
                                  title={`${notesCount} comentarios o notas`}
                                >
                                  <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                                  <span>{notesCount}</span>
                                </span>
                                <span
                                  className={`inline-flex items-center gap-1 ${
                                    isOverTime ? 'text-rose-600 dark:text-rose-400 font-medium' : ''
                                  }`}
                                  title={
                                    dueInfo
                                      ? `Tiempo: ${formatMinutesSexagesimal(tiempoInvertidoMinutos)} · ${dueInfo.label}`
                                      : `Tiempo registrado: ${formatMinutesSexagesimal(tiempoInvertidoMinutos)}`
                                  }
                                >
                                  <Clock className="w-3.5 h-3.5 shrink-0" />
                                  <span>{formatMinutesSexagesimal(tiempoInvertidoMinutos)}</span>
                                </span>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedTaskForDetail(task);
                                  }}
                                  aria-label="Abrir detalle de la actividad"
                                  title="Abrir detalles, notas y asignación"
                                  className="w-6 h-6 rounded-full border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-blue-600 hover:border-blue-400 flex items-center justify-center transition-colors cursor-pointer"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>

                                <div
                                  title={taskOwnerName}
                                  className={`w-7 h-7 rounded-full ring-2 ring-white dark:ring-[#161E2E] flex items-center justify-center text-[10px] font-semibold overflow-hidden select-none ${
                                    !ownerPhoto ? getAvatarTone(taskOwnerName) : 'bg-white'
                                  }`}
                                >
                                  {ownerPhoto ? (
                                    <img
                                      src={ownerPhoto}
                                      alt={taskOwnerName}
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <span>{getInitials(taskOwnerName)}</span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}

                    {/* Placeholder diagonal al final de la columna si se arrastra sobre el espacio vacío */}
                    {isColumnDragOver && !dragOverTaskId && (
                      <div className="h-24 bg-[repeating-linear-gradient(-45deg,#f8fafc,#f8fafc_6px,#eef2f6_6px,#eef2f6_12px)] dark:bg-[repeating-linear-gradient(-45deg,rgba(255,255,255,0.02),rgba(255,255,255,0.02)_6px,rgba(255,255,255,0.05)_6px,rgba(255,255,255,0.05)_12px)] border border-slate-200 dark:border-slate-700 rounded-md" />
                    )}

                    {/* 8.º Espacio en Cualquier Columna: Bloque "+" para mostrar/añadir ocultas */}
                    {hasHiddenTasks && (
                      <button
                        type="button"
                        onClick={() => {
                          setHiddenQueueSearch('');
                          setHiddenModalStageId(stage.id);
                        }}
                        className="w-full border border-dashed border-slate-200 dark:border-slate-700 hover:border-blue-400 hover:bg-blue-50/40 dark:hover:bg-blue-500/[0.06] rounded-md p-3 text-center cursor-pointer transition-colors space-y-1"
                      >
                        <Plus className="w-4 h-4 text-slate-400 mx-auto" />
                        <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
                          Mostrar / añadir otra
                        </div>
                        <div className="text-[11px] text-slate-400 tabular-nums">
                          {hiddenColumnTasks.length}{' '}
                          {hiddenColumnTasks.length === 1
                            ? 'oculta en esta columna'
                            : 'ocultas en esta columna'}
                        </div>
                      </button>
                    )}

                    {isColumnExpanded && allColumnTasks.length > 7 && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedColumns((prev) => ({ ...prev, [stage.id]: false }))
                        }
                        className="w-full py-2 text-[11px] font-medium text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer text-center"
                      >
                        Volver a 7 actividades visibles
                      </button>
                    )}

                    {allColumnTasks.length === 0 && !isColumnDragOver && (
                      <div className="h-20 flex items-center justify-center text-slate-400 dark:text-slate-600 text-xs text-center">
                        <span>Sin actividades</span>
                      </div>
                    )}
                  </div>

                  {/* Acción inferior por columna: Añadir actividad */}
                  <button
                    type="button"
                    onClick={handleOpenAddActivity}
                    className="w-full flex items-center justify-center gap-1.5 text-xs font-medium text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 py-3 border-t border-slate-100 dark:border-white/[0.06] transition-colors cursor-pointer"
                  >
                    <span>Añadir actividad</span>
                    <PlusCircle className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Botón Flotante Circular (FAB +) */}
        <button
          type="button"
          onClick={handleOpenAddActivity}
          title="Crear nueva actividad"
          aria-label="Crear nueva actividad"
          className="fixed bottom-6 right-6 w-12 h-12 rounded-full bg-blue-500 hover:bg-blue-600 text-white shadow-lg flex items-center justify-center transition-transform hover:scale-105 cursor-pointer z-40"
        >
          <Plus className="w-5 h-5" />
        </button>

        {/* Modal Ligero Selector de Actividades Ocultas por Columna */}
        {hiddenModalStageId && activeHiddenStageMeta && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4 animate-fade-in"
            onClick={() => setHiddenModalStageId(null)}
          >
            <div
              className="w-full max-w-xl max-h-[85vh] bg-white dark:bg-[#0B111E] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex-shrink-0 px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {activeHiddenStageMeta.title} ocultas ({activeHiddenTasks.length})
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Elige una o varias actividades para subirlas a la vista del tablero.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const stageKey = hiddenModalStageId;
                      setExpandedColumns((prev) => ({ ...prev, [stageKey]: true }));
                      setHiddenModalStageId(null);
                    }}
                    className="px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/10 rounded-lg transition-colors cursor-pointer"
                  >
                    Ver todas
                  </button>
                  <button
                    type="button"
                    onClick={() => setHiddenModalStageId(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex-shrink-0 px-5 py-3 border-b border-slate-100 dark:border-slate-800/80">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    autoFocus
                    value={hiddenQueueSearch}
                    onChange={(e) => setHiddenQueueSearch(e.target.value)}
                    placeholder="Buscar por código ACT-XX, actividad, proyecto o empresa..."
                    className="w-full pl-8 pr-3 py-2 text-xs bg-slate-100/70 dark:bg-white/[0.04] border border-transparent focus:border-slate-300 dark:focus:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 outline-none"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-5 py-3 divide-y divide-slate-100 dark:divide-white/[0.05]">
                {activeHiddenTasks
                  .filter((t, i) => {
                    const q = hiddenQueueSearch.trim().toLowerCase();
                    if (!q) return true;
                    const code = formatTaskCode(t.activityNumber, i + 1).toLowerCase();
                    const proj = projects.find((p) => p.id === t.projectId);
                    const cli = clients.find((c) => c.id === (proj?.clientId || t.companyId));
                    const comp = (cli?.commercialName || cli?.name || t.companyName || '').toLowerCase();
                    return (
                      code.includes(q) ||
                      t.name.toLowerCase().includes(q) ||
                      comp.includes(q) ||
                      (proj?.name || '').toLowerCase().includes(q)
                    );
                  })
                  .map((t, i) => {
                    const code = formatTaskCode(t.activityNumber, i + 1);
                    const proj = projects.find((p) => p.id === t.projectId);
                    const cli = clients.find((c) => c.id === (proj?.clientId || t.companyId));
                    const compName = cli?.commercialName || cli?.name || t.companyName || 'Empresa';
                    const pMeta = getPriorityBadgeMeta(t.priority);
                    const dueInfo = formatReadableDueDate(t.dueDate, hiddenModalStageId === 'completed');

                    return (
                      <div
                        key={t.id}
                        className="py-3 flex items-center justify-between gap-4"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 text-[11px]">
                            <span className="font-mono font-medium text-slate-400">{code}</span>
                            <span className={`font-medium ${pMeta.textClass}`}>{pMeta.label}</span>
                            {dueInfo && (
                              <span
                                className={`tabular-nums ${dueInfo.isUrgent
                                  ? 'text-rose-600 dark:text-rose-400 font-medium'
                                  : 'text-slate-400'
                                  }`}
                              >
                                · {dueInfo.label}
                              </span>
                            )}
                          </div>
                          <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {t.name}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {compName} · {proj?.name || t.projectName || 'Servicio'}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handlePromoteHiddenTask(t.id)}
                          className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-blue-800 bg-blue-50 hover:bg-blue-100 border border-blue-200/80 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30 dark:hover:bg-blue-500/25 transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Subir al tablero</span>
                        </button>
                      </div>
                    );
                  })}

                {activeHiddenTasks.length === 0 && (
                  <div className="py-8 text-center text-xs text-slate-400">
                    No quedan actividades ocultas en esta columna.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
          </>
        )}
      </div>
    );
  };

  return (
    <div className="w-full max-w-none animate-fade-in flex flex-col min-h-[75vh]">
      {/* Cabecera Superior Full-Width Sin Recuadro Exterior */}
      <div className="w-full flex flex-wrap items-center justify-between gap-4 border-b border-slate-200/80 dark:border-white/[0.06] px-4 sm:px-6 lg:px-8 py-3.5">
        {/* Izquierda: Título + Botón Primario */}
        <div className="flex items-center gap-3 flex-wrap">
          <h2 className="text-lg font-medium text-slate-900 dark:text-[#E2E8F0] tracking-tight">
            Mis Tareas
          </h2>

          <button
            id="btn-extra-task"
            data-tour="btn-new-task"
            type="button"
            onClick={() => setIsExtraordinaryModalOpen(true)}
            className="bg-blue-800 hover:bg-blue-900 text-white dark:bg-blue-800/90 dark:hover:bg-blue-800 dark:text-slate-100 font-medium text-xs px-3.5 py-1.5 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Registrar una tarea o actividad extraordinaria no vinculada a empresas"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nueva Extraordinaria</span>
          </button>
        </div>

        {/* Centro: Selector Segmentado Tablero | Calendario */}
        <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100/80 dark:bg-white/[0.03] border border-slate-200/80 dark:border-transparent">
          <button
            type="button"
            onClick={() => setActiveTab('board')}
            className={`px-4 py-1.5 text-xs rounded-md transition-all cursor-pointer ${activeTab === 'board'
              ? 'bg-white dark:bg-white/[0.08] text-slate-900 dark:text-[#E2E8F0] font-medium border border-slate-200 dark:border-transparent shadow-2xs dark:shadow-none'
              : 'text-slate-500 dark:text-[#64748B] hover:text-slate-800 dark:hover:text-[#94A3B8] font-medium border border-transparent'
              }`}
          >
            Tablero
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('calendar')}
            className={`px-4 py-1.5 text-xs rounded-md transition-all cursor-pointer ${activeTab === 'calendar'
              ? 'bg-white dark:bg-white/[0.08] text-slate-900 dark:text-[#E2E8F0] font-medium border border-slate-200 dark:border-transparent shadow-2xs dark:shadow-none'
              : 'text-slate-500 dark:text-[#64748B] hover:text-slate-800 dark:hover:text-[#94A3B8] font-medium border border-transparent'
              }`}
          >
            Calendario
          </button>
        </div>

        {/* Derecha: Contador de Tareas + Colaborador */}
        <div className="flex items-center gap-4">
          <div className="flex items-baseline gap-1.5">
            <span className="text-lg font-medium text-slate-900 dark:text-[#E2E8F0] tabular-nums">
              {filteredTasks.length}
            </span>
            <span className="text-xs font-normal text-slate-400 dark:text-[#64748B]">
              {filteredTasks.length === 1 ? 'Tarea' : 'Total de tareas'}
            </span>
          </div>

          <div className="hidden md:flex items-center text-xs text-slate-600 dark:text-[#94A3B8] bg-slate-50 dark:bg-white/[0.03] px-3 py-1.5 rounded-lg border border-slate-200/70 dark:border-transparent">
            <span className="font-medium text-slate-800 dark:text-[#E2E8F0]">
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
          onToggleTimer={
            activeDetailTaskLive
              ? () =>
                handleToggleTaskTimer(
                  activeDetailTaskLive,
                  detailProject?.name || activeDetailTaskLive.projectName || 'Servicio',
                  detailCompany?.commercialName ||
                  detailCompany?.name ||
                  activeDetailTaskLive.companyName ||
                  'Empresa'
                )
              : undefined
          }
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4 animate-fade-in"
          onClick={() => !isSubmittingReturnModal && setReturnModalTask(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full shadow-2xl overflow-hidden animate-scale-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400 block">
                  Revisión de Actividad
                </span>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                  Devolver a En Proceso
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {returnModalTask.name}
                </p>
              </div>
              <button
                type="button"
                disabled={isSubmittingReturnModal}
                onClick={() => setReturnModalTask(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                Observaciones de corrección <span className="text-blue-700 dark:text-blue-400">*</span>
              </label>
              <textarea
                rows={3}
                autoFocus
                value={returnModalReason}
                onChange={(e) => setReturnModalReason(e.target.value)}
                placeholder="Indica qué correcciones o papeles de trabajo (PT) se requieren para volver a enviar a revisión..."
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:border-blue-700 dark:focus:border-blue-500 focus:ring-2 focus:ring-blue-700/15 resize-none"
              />
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isSubmittingReturnModal}
                onClick={() => setReturnModalTask(null)}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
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
      {/* Modal para Crear Actividad en el Proyecto Activo */}
      {isProjectTaskModalOpen && (
        <RayonerTaskModal
          isOpen={isProjectTaskModalOpen}
          onClose={() => setIsProjectTaskModalOpen(false)}
          projectId={activeBoardProject?.id || null}
        />
      )}

      {/* Modal para Asignar Integrantes al Proyecto Activo */}
      {isTeamAssignModalOpen && activeBoardProject && (
        <ProjectTeamAssignmentModal
          isOpen={isTeamAssignModalOpen}
          onClose={() => setIsTeamAssignModalOpen(false)}
          project={activeBoardProject}
        />
      )}
    </div>
  );
}
