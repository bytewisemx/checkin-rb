import { useState, useMemo, useRef } from 'react';
import {
  ChevronDown,
  ChevronRight,
  BookmarkPlus,
  Users,
  CheckCircle2,
  FileSpreadsheet,
  Search,
  ShieldCheck,
  X,
  Plus,
  Trash2,
  Edit2,
  Check,
} from 'lucide-react';
import { useRayonerStore } from '../../../store/useRayonerStore';
import { useCheckinStore } from '../../../store/useCheckinStore';
import { normalizeRole } from '../../../services/rbac';
import type { Project, TaskNode, TeamMember } from '../../../types/rayoner';
import type { ActivityReviewStatus, ServiceTemplate, AuditPhase } from '../../../types/serviceTemplate';
import { exportAuditPlanToExcel } from '../../../services/auditPlanExportService';
import { saveServiceTemplate } from '../../../services/serviceTemplateService';
import { logSystemMovement } from '../../../services/auditLogger';
import { updateTasksApplicabilityInFirestore } from '../../../services/taskService';
import {
  ServiceApplicabilityChecklist,
  type ChecklistRubroGroup,
} from './ServiceApplicabilityChecklist';

interface AuditServiceAccordionViewProps {
  project: Project;
  onOpenTaskModal?: (taskId?: string | null, projectId?: string | null) => void;
}

export function AuditServiceAccordionView({
  project,
}: AuditServiceAccordionViewProps) {
  const {
    tasks,
    clients,
    teamMembers,
    addTask,
    updateTask,
    deleteTask,
    updateProject,
    taskActualHours,
  } = useRayonerStore();

  const user = useCheckinStore((state) => state.user);
  const addToast = useCheckinStore((state) => state.addToast);
  const client = clients.find((c) => c.id === project.clientId);

  // Todas las tareas del servicio (incluye marcadas como No Aplica para el Checklist de Alcance)
  const allServiceTasks = useMemo(() => {
    return tasks.filter((t) => t.projectId === project.id);
  }, [tasks, project.id]);

  // Tareas operativas activas (únicamente isApplicable !== false)
  const serviceTasks = useMemo(() => {
    return allServiceTasks.filter((t) => t.isApplicable !== false);
  }, [allServiceTasks]);

  const excludedTasksCount = allServiceTasks.length - serviceTasks.length;

  // Estado del Modal Permanente "Checklist de Actividades" (Post-Creación)
  const [isChecklistModalOpen, setIsChecklistModalOpen] = useState(false);
  const [checklistDraftMap, setChecklistDraftMap] = useState<Record<string, boolean>>({});
  const [isSavingChecklist, setIsSavingChecklist] = useState(false);

  // Estado para visualizar el historial de relevo de una actividad traspasada
  const [handoverHistoryTask, setHandoverHistoryTask] = useState<TaskNode | null>(null);

  const handleOpenChecklistModal = () => {
    const initialMap: Record<string, boolean> = {};
    allServiceTasks.forEach((t) => {
      initialMap[t.id] = t.isApplicable !== false;
    });
    setChecklistDraftMap(initialMap);
    setIsChecklistModalOpen(true);
  };

  const postCreationChecklistGroups = useMemo<ChecklistRubroGroup[]>(() => {
    const map = new Map<number, { number: number; name: string; tasks: TaskNode[] }>();
    allServiceTasks.forEach((t) => {
      const num = typeof t.rubroNumber === 'number' ? t.rubroNumber : 99;
      const name = t.rubro || (num === 0 ? 'Planeación General y Cierre' : `Rubro ${num}`);
      if (!map.has(num)) {
        map.set(num, { number: num, name, tasks: [] });
      }
      map.get(num)!.tasks.push(t);
    });
    return Array.from(map.values())
      .sort((a, b) => a.number - b.number)
      .map((grp) => ({
        key: `post-r-${grp.number}`,
        number: grp.number,
        name: grp.name,
        activities: grp.tasks.map((t, idx) => ({
          key: t.id,
          activityNumber: t.activityNumber || idx + 1,
          procedimiento: t.procedimiento || t.name || t.title || 'Actividad',
          papelTrabajo: t.papelTrabajo,
          cuentaContable: t.cuentaContable,
          fase: t.fase,
          budgetedHours: Number(t.budgetedHours ?? t.plannedHours ?? 0),
          isApplicable:
            checklistDraftMap[t.id] !== undefined
              ? checklistDraftMap[t.id]
              : t.isApplicable !== false,
        })),
      }));
  }, [allServiceTasks, checklistDraftMap]);

  const handleSavePostCreationChecklist = async () => {
    const allUpdates = allServiceTasks.map((t) => ({
      taskId: t.id,
      isApplicable:
        checklistDraftMap[t.id] !== undefined
          ? checklistDraftMap[t.id]
          : t.isApplicable !== false,
      budgetedHours: Number(t.budgetedHours ?? t.plannedHours ?? 0),
      taskTitle: t.procedimiento || t.name,
    }));

    const changedItems = allUpdates.filter((u) => {
      const orig = allServiceTasks.find((t) => t.id === u.taskId);
      const origVal = orig ? orig.isApplicable !== false : true;
      return origVal !== u.isApplicable;
    });

    if (changedItems.length === 0) {
      setIsChecklistModalOpen(false);
      return;
    }

    setIsSavingChecklist(true);
    try {
      const res = await updateTasksApplicabilityInFirestore({
        projectId: project.id,
        projectName: project.name,
        allProjectTaskUpdates: allUpdates,
        changedItems,
        actor: {
          uid: user?.id || 'system',
          name: user?.name || 'Responsable',
          email: user?.email || '',
          role: normalizeRole(user?.role),
        },
      });
      if (res.success) {
        addToast(
          `Checklist de alcance actualizado (${changedItems.length} cambio(s), presupuesto vigente: ${res.totalBudgetHours}h).`,
          'success'
        );
        setIsChecklistModalOpen(false);
      } else {
        addToast(res.error || 'No se pudo guardar el checklist de actividades.', 'error');
      }
    } finally {
      setIsSavingChecklist(false);
    }
  };

  // Filtros interactivos
  const [rubroFilter, setRubroFilter] = useState<string>('all');
  const [phaseFilter, setPhaseFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [memberFilter, setMemberFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Estado de rubros colapsados/expandidos
  const [expandedRubros, setExpandedRubros] = useState<Set<number>>(new Set([0, 1]));

  // Modal para asignación de colaboradores a una actividad específica
  const [assigningTask, setAssigningTask] = useState<TaskNode | null>(null);

  // Modal para guardar estructura como plantilla
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState(
    `Plantilla Personalizada - ${project.name}`
  );
  const [newTemplateDesc, setNewTemplateDesc] = useState(
    `Estructura optimizada basada en el proyecto ${project.name}`
  );

  // Estados para Edición Posterior en el Servicio Activo (+ Agregar Rubro / + Agregar Actividad / Renombrar Rubro)
  const [isAddingRubro, setIsAddingRubro] = useState(false);
  const [newRubroName, setNewRubroName] = useState('');
  const [newRubroFirstProc, setNewRubroFirstProc] = useState('');
  const [newRubroFirstPT, setNewRubroFirstPT] = useState('');
  const [newRubroFirstPhase, setNewRubroFirstPhase] = useState<AuditPhase>('Previa');
  const [newRubroFirstHours, setNewRubroFirstHours] = useState<number>(2);

  const [addingActivityRubroNum, setAddingActivityRubroNum] = useState<number | null>(null);
  const [newActProc, setNewActProc] = useState('');
  const [newActPT, setNewActPT] = useState('');
  const [newActPhase, setNewActPhase] = useState<AuditPhase>('Previa');
  const [newActHours, setNewActHours] = useState<number>(1);

  const [renamingRubroNum, setRenamingRubroNum] = useState<number | null>(null);
  const [renameRubroDraft, setRenameRubroDraft] = useState('');

  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTaskProc, setEditTaskProc] = useState('');
  const [editTaskPT, setEditTaskPT] = useState('');

  // Registro de valor original de horas presupuestadas por tarea al enfocar (para trazabilidad exacta en audit_logs)
  const budgetFocusSnapshotRef = useRef<Record<string, number>>({});

  // Colaboradores operativos elegibles (excluye RH y TI)
  const eligibleMembers = useMemo(() => {
    return teamMembers.filter((m) => {
      const r = normalizeRole(m.role);
      return r !== 'RH' && r !== 'TI';
    });
  }, [teamMembers]);

  // Toggle de un rubro en el acordeón
  const toggleRubro = (rubroNum: number) => {
    setExpandedRubros((prev) => {
      const next = new Set(prev);
      if (next.has(rubroNum)) next.delete(rubroNum);
      else next.add(rubroNum);
      return next;
    });
  };

  // Expandir o colapsar todos
  const expandAll = () => {
    const allNums = new Set(groupedRubros.map((g) => g.number));
    setExpandedRubros(allNums);
  };
  const collapseAll = () => setExpandedRubros(new Set());

  // Métricas superiores consolidadas del servicio
  const metrics = useMemo(() => {
    let budgetedTotal = 0;
    let actualTotal = 0;
    let previaTotal = 0;
    let finalTotal = 0;
    let completedCount = 0;

    serviceTasks.forEach((t) => {
      const bHours = Number(t.budgetedHours || t.plannedHours || 0);
      const aHours = Number(
        t.totalActualHours ||
        (taskActualHours[t.id] || 0) ||
        (t.loggedMinutes ? t.loggedMinutes / 60 : 0)
      );

      budgetedTotal += bHours;
      actualTotal += aHours;

      if (t.fase === 'Previa') previaTotal += bHours;
      if (t.fase === 'Final') finalTotal += bHours;

      if (t.reviewStatus === 'completed' || t.reviewStatus === 'lead_reviewed') {
        completedCount++;
      }
    });

    const variation = Number((budgetedTotal - actualTotal).toFixed(2));
    const percentDone = serviceTasks.length > 0
      ? Math.round((completedCount / serviceTasks.length) * 100)
      : 0;

    return {
      budgetedTotal: Number(budgetedTotal.toFixed(1)),
      actualTotal: Number(actualTotal.toFixed(1)),
      variation,
      previaTotal: Number(previaTotal.toFixed(1)),
      finalTotal: Number(finalTotal.toFixed(1)),
      completedCount,
      totalCount: serviceTasks.length,
      percentDone,
    };
  }, [serviceTasks, taskActualHours]);

  // Agrupación de tareas por Rubro (Rubro 0 al 18)
  const groupedRubros = useMemo(() => {
    const map = new Map<number, { number: number; name: string; tasks: TaskNode[] }>();

    serviceTasks.forEach((t) => {
      const num = typeof t.rubroNumber === 'number' ? t.rubroNumber : 99;
      const name = t.rubro || (num === 0 ? 'Planeación General y Cierre' : `Rubro ${num}`);

      if (!map.has(num)) {
        map.set(num, { number: num, name, tasks: [] });
      }
      map.get(num)!.tasks.push(t);
    });

    // Ordenar de 0 a 18
    return Array.from(map.values()).sort((a, b) => a.number - b.number);
  }, [serviceTasks]);

  // Filtrado de actividades dentro de cada rubro
  const filteredRubros = useMemo(() => {
    return groupedRubros.map((grp) => {
      // Si hay filtro de rubro y no coincide, filtrar
      if (rubroFilter !== 'all' && String(grp.number) !== rubroFilter) {
        return { ...grp, tasks: [] };
      }

      const filteredTasks = grp.tasks.filter((t) => {
        if (phaseFilter !== 'all' && t.fase !== phaseFilter) return false;
        if (statusFilter !== 'all') {
          const s = t.reviewStatus || 'pending';
          if (statusFilter === 'pending' && s !== 'pending') return false;
          if (statusFilter === 'staff_pt_done' && s !== 'staff_pt_done') return false;
          if (statusFilter === 'lead_reviewed' && s !== 'lead_reviewed' && s !== 'completed') return false;
        }
        if (memberFilter !== 'all') {
          const assigned = t.assignedUserIds || t.assignedToIds || [];
          if (!assigned.includes(memberFilter) && t.leadUserId !== memberFilter) return false;
        }
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const p = (t.procedimiento || t.name || t.title || '').toLowerCase();
          const pt = (t.papelTrabajo || '').toLowerCase();
          const cc = (t.cuentaContable || '').toLowerCase();
          if (!p.includes(q) && !pt.includes(q) && !cc.includes(q)) return false;
        }
        return true;
      });

      return {
        ...grp,
        tasks: filteredTasks,
      };
    }).filter((grp) => grp.tasks.length > 0 || rubroFilter === 'all');
  }, [groupedRubros, rubroFilter, phaseFilter, statusFilter, memberFilter, searchQuery]);

  // Recalcular y sincronizar horas presupuestadas totales del servicio padre en Firestore
  const syncProjectTotalBudget = (overrideTaskId?: string, overrideHours?: number, deltaHours = 0) => {
    const sum = serviceTasks.reduce((acc, t) => {
      if (overrideTaskId && t.id === overrideTaskId && overrideHours !== undefined) {
        return acc + overrideHours;
      }
      return acc + Number(t.budgetedHours ?? t.plannedHours ?? 0);
    }, 0) + deltaHours;

    const cleanTotal = Number(Math.max(0, sum).toFixed(2));
    updateProject(project.id, {
      totalBudgetHours: cleanTotal,
      plannedMinutes: Math.round(cleanTotal * 60),
    });
  };

  // Edición inline de horas presupuestadas (con trazabilidad obligatoria en audit_logs)
  const handleBudgetHoursFocus = (taskId: string, currentVal: number) => {
    if (budgetFocusSnapshotRef.current[taskId] === undefined) {
      budgetFocusSnapshotRef.current[taskId] = currentVal;
    }
  };

  const handleUpdateBudgetHours = (taskId: string, newHours: number) => {
    const val = Math.max(0, Number(newHours) || 0);
    const mins = Math.round(val * 60);
    updateTask(taskId, {
      budgetedHours: val,
      plannedHours: val,
      plannedMinutes: mins,
    });
  };

  const handleCommitBudgetHoursAudit = (task: TaskNode, finalVal: number) => {
    const cleanFinal = Number(Math.max(0, finalVal).toFixed(2));
    const prevVal = budgetFocusSnapshotRef.current[task.id];
    delete budgetFocusSnapshotRef.current[task.id];

    if (prevVal === undefined || Number(prevVal.toFixed(2)) === cleanFinal) {
      return;
    }

    syncProjectTotalBudget(task.id, cleanFinal);

    const serviceHasStarted = metrics.actualTotal > 0 || serviceTasks.some((t) => t.status !== 'pending');
    void logSystemMovement({
      eventType: 'SERVICE_SCOPE_UPDATED',
      actorId: user?.id || 'system',
      actorName: user?.name || 'Responsable',
      actorEmail: user?.email || '',
      actorRole: normalizeRole(user?.role),
      targetResource: `${project.name} • ${task.procedimiento || task.name}`,
      previousValue: prevVal,
      newValue: cleanFinal,
      details: `Horas presupuestadas modificadas ${serviceHasStarted ? 'con el servicio ya iniciado' : 'en planeación'} de ${prevVal}h a ${cleanFinal}h (${cleanFinal - prevVal >= 0 ? '+' : ''}${(cleanFinal - prevVal).toFixed(2)}h) en "${task.procedimiento || task.name}".`,
      metadata: {
        action: 'budget_hours_modified',
        projectId: project.id,
        taskId: task.id,
        rubro: task.rubro,
        serviceHasStarted,
      },
    });
    addToast(`Horas presupuestadas actualizadas (${prevVal}h → ${cleanFinal}h) con registro en bitácora.`, 'info');
  };

  // Crear un nuevo Rubro en el servicio activo (con su actividad inicial)
  const handleCreateNewRubro = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanRubro = newRubroName.trim();
    const cleanProc = newRubroFirstProc.trim();
    if (!cleanRubro || !cleanProc) {
      addToast('Ingresa el nombre del rubro y su primera actividad.', 'error');
      return;
    }

    const maxRubroNum = groupedRubros.reduce(
      (max, g) => (g.number < 99 ? Math.max(max, g.number) : max),
      0
    );
    const nextRubroNum = maxRubroNum + 1;
    const nextActNum =
      serviceTasks.reduce((max, t) => Math.max(max, t.activityNumber || 0), 0) + 1;
    const validHours = Math.max(0, Number(newRubroFirstHours) || 0);
    const defaultAssigned =
      Array.isArray(project.assignedUserIds) && project.assignedUserIds.length > 0
        ? project.assignedUserIds
        : project.leadUserId
        ? [project.leadUserId]
        : [];
    const defaultLeadId = project.leadUserId || defaultAssigned[0] || user?.id || '';
    const leadObj = teamMembers.find((m) => m.id === defaultLeadId);

    addTask({
      projectId: project.id,
      companyId: project.clientId,
      companyName: client?.commercialName || client?.name || '',
      projectName: project.name,
      name: cleanProc,
      title: cleanProc,
      description: newRubroFirstPT.trim() || 'Papel de trabajo (PT)',
      rubro: cleanRubro,
      rubroNumber: nextRubroNum,
      procedimiento: cleanProc,
      papelTrabajo: newRubroFirstPT.trim() || 'Papel de trabajo (PT)',
      fase: newRubroFirstPhase,
      perfilSugerido: 'Staff',
      activityNumber: nextActNum,
      budgetedHours: validHours,
      plannedHours: validHours,
      plannedMinutes: Math.round(validHours * 60),
      loggedMinutes: 0,
      reviewStatus: 'pending',
      status: 'pending',
      priority: 'medium',
      isBillable: true,
      isActive: true,
      assignedUserIds: defaultAssigned,
      assignedToIds: defaultAssigned,
      assignedToId: defaultLeadId,
      assigned_to: defaultLeadId,
      leadUserId: defaultLeadId,
      leadUserName: leadObj?.name || project.leadUserName || '',
      created_by: user?.id || defaultLeadId,
    });

    syncProjectTotalBudget(undefined, undefined, validHours);
    setExpandedRubros((prev) => new Set(prev).add(nextRubroNum));
    setIsAddingRubro(false);
    setNewRubroName('');
    setNewRubroFirstProc('');
    setNewRubroFirstPT('');
    setNewRubroFirstHours(2);

    void logSystemMovement({
      eventType: 'SERVICE_SCOPE_UPDATED',
      actorId: user?.id || 'system',
      actorName: user?.name || 'Responsable',
      actorEmail: user?.email || '',
      actorRole: normalizeRole(user?.role),
      targetResource: `${project.name} • Rubro ${nextRubroNum}: ${cleanRubro}`,
      newValue: validHours,
      details: `Se agregó el nuevo rubro "${cleanRubro}" con la actividad "${cleanProc}" (${validHours}h presupuestadas).`,
      metadata: { action: 'rubro_added', projectId: project.id, rubroNumber: nextRubroNum },
    });
    addToast(`Rubro "${cleanRubro}" agregado al servicio.`, 'success');
  };

  // Agregar nueva actividad dentro de un rubro existente del servicio activo
  const handleCreateActivityInRubro = (grp: { number: number; name: string; tasks: TaskNode[] }) => {
    const cleanProc = newActProc.trim();
    if (!cleanProc) {
      addToast('Ingresa el procedimiento o nombre de la actividad.', 'error');
      return;
    }

    const nextActNum =
      serviceTasks.reduce((max, t) => Math.max(max, t.activityNumber || 0), 0) + 1;
    const validHours = Math.max(0, Number(newActHours) || 0);
    const defaultAssigned =
      Array.isArray(project.assignedUserIds) && project.assignedUserIds.length > 0
        ? project.assignedUserIds
        : project.leadUserId
        ? [project.leadUserId]
        : [];
    const defaultLeadId = project.leadUserId || defaultAssigned[0] || user?.id || '';
    const leadObj = teamMembers.find((m) => m.id === defaultLeadId);

    addTask({
      projectId: project.id,
      companyId: project.clientId,
      companyName: client?.commercialName || client?.name || '',
      projectName: project.name,
      name: cleanProc,
      title: cleanProc,
      description: newActPT.trim() || 'Papel de trabajo (PT)',
      rubro: grp.name,
      rubroNumber: grp.number,
      procedimiento: cleanProc,
      papelTrabajo: newActPT.trim() || 'Papel de trabajo (PT)',
      fase: newActPhase,
      perfilSugerido: 'Staff',
      activityNumber: nextActNum,
      budgetedHours: validHours,
      plannedHours: validHours,
      plannedMinutes: Math.round(validHours * 60),
      loggedMinutes: 0,
      reviewStatus: 'pending',
      status: 'pending',
      priority: 'medium',
      isBillable: true,
      isActive: true,
      assignedUserIds: defaultAssigned,
      assignedToIds: defaultAssigned,
      assignedToId: defaultLeadId,
      assigned_to: defaultLeadId,
      leadUserId: defaultLeadId,
      leadUserName: leadObj?.name || project.leadUserName || '',
      created_by: user?.id || defaultLeadId,
    });

    syncProjectTotalBudget(undefined, undefined, validHours);
    setAddingActivityRubroNum(null);
    setNewActProc('');
    setNewActPT('');
    setNewActHours(1);

    void logSystemMovement({
      eventType: 'SERVICE_SCOPE_UPDATED',
      actorId: user?.id || 'system',
      actorName: user?.name || 'Responsable',
      actorEmail: user?.email || '',
      actorRole: normalizeRole(user?.role),
      targetResource: `${project.name} • ${grp.name}`,
      newValue: validHours,
      details: `Se agregó la actividad "${cleanProc}" en el rubro "${grp.name}" (${validHours}h presupuestadas).`,
      metadata: { action: 'activity_added', projectId: project.id, rubroNumber: grp.number },
    });
    addToast(`Actividad agregada en "${grp.name}".`, 'success');
  };

  // Renombrar rubro existente en todas sus tareas
  const handleConfirmRenameRubro = (grp: { number: number; name: string; tasks: TaskNode[] }) => {
    const cleanName = renameRubroDraft.trim();
    if (!cleanName || cleanName === grp.name) {
      setRenamingRubroNum(null);
      return;
    }
    grp.tasks.forEach((t) => {
      updateTask(t.id, { rubro: cleanName });
    });
    setRenamingRubroNum(null);
    addToast(`Rubro renombrado a "${cleanName}".`, 'success');
  };

  // Eliminar una actividad del servicio activo
  const handleDeleteActivity = (task: TaskNode) => {
    const label = task.procedimiento || task.name || 'esta actividad';
    if (!window.confirm(`¿Eliminar la actividad "${label}" de este servicio?`)) return;
    const removedHours = Number(task.budgetedHours ?? task.plannedHours ?? 0);
    deleteTask(task.id);
    syncProjectTotalBudget(undefined, undefined, -removedHours);
    void logSystemMovement({
      eventType: 'SERVICE_SCOPE_UPDATED',
      actorId: user?.id || 'system',
      actorName: user?.name || 'Responsable',
      actorEmail: user?.email || '',
      actorRole: normalizeRole(user?.role),
      targetResource: `${project.name} • ${label}`,
      previousValue: removedHours,
      newValue: 0,
      details: `Actividad "${label}" eliminada del servicio (${removedHours}h presupuestadas removidas).`,
      metadata: { action: 'activity_deleted', projectId: project.id, taskId: task.id },
    });
    addToast('Actividad eliminada del servicio.', 'info');
  };

  // Cambio de estatus de revisión
  const handleUpdateReviewStatus = (taskId: string, status: ActivityReviewStatus) => {
    updateTask(taskId, {
      reviewStatus: status,
      status: status === 'completed' || status === 'lead_reviewed' ? 'completed' : 'in_progress',
    });
    addToast('Estatus de revisión actualizado', 'info');
  };

  // Guardar asignación de la actividad en modal
  const handleSaveTaskAssignment = (
    taskId: string,
    assignedUserIds: string[],
    leadUserId: string | null
  ) => {
    const leadMember = teamMembers.find((m) => m.id === leadUserId);
    updateTask(taskId, {
      assignedUserIds,
      assignedToIds: assignedUserIds,
      assigned_to: leadUserId || assignedUserIds[0] || '',
      assignedToId: leadUserId || assignedUserIds[0] || '',
      leadUserId: leadUserId || undefined,
      leadUserName: leadMember ? leadMember.name : undefined,
    });
    addToast('Asignación de actividad guardada', 'success');
    setAssigningTask(null);
  };

  // Guardar estructura como nueva plantilla
  const handleSaveAsTemplate = async () => {
    if (!newTemplateName.trim()) {
      addToast('Ingresa un nombre para la plantilla', 'error');
      return;
    }

    const templateRubros = groupedRubros.map((grp) => {
      return {
        number: grp.number,
        name: grp.name,
        activities: grp.tasks.map((t, idx) => ({
          activityNumber: t.activityNumber || idx + 1,
          rubro: grp.name,
          rubroNumber: grp.number,
          cuentaContable: t.cuentaContable,
          procedimiento: t.procedimiento || t.name || t.title || 'Procedimiento Oficial',
          papelTrabajo: t.papelTrabajo || 'PT diseñado por auditor',
          fase: (t.fase || 'Previa') as AuditPhase,
          perfilSugerido: (t.perfilSugerido || 'Staff') as any,
          budgetedHours: Number(t.budgetedHours || t.plannedHours || 0),
          unbudgetedHours: 0,
          status: 'pending' as const,
          reviewStatus: 'pending' as const,
          assignedUserIds: [],
          leadUserId: null,
          hoursByUser: {},
          totalActualHours: 0,
          comments: '',
        })),
      };
    });

    const newTemplate: ServiceTemplate = {
      id: `template-custom-${Date.now()}`,
      name: newTemplateName.trim(),
      description: newTemplateDesc.trim(),
      version: '1.0',
      totalActivities: serviceTasks.length,
      totalBudgetHours: metrics.budgetedTotal,
      rubros: templateRubros,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    try {
      await saveServiceTemplate(newTemplate);
      addToast(`Plantilla "${newTemplate.name}" guardada con éxito`, 'success');
      setIsTemplateModalOpen(false);
    } catch {
      addToast('Error al guardar la plantilla', 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* ============================================================ */}
      {/* 1. RESUMEN SUPERIOR DEL SERVICIO (MÉTRICAS Y ACCIONES) */}
      {/* ============================================================ */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs space-y-4">
        
        {/* Cabecera con Título, Botón Exportar y Botón Guardar Plantilla */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-sky-400">
                Plan de Auditoría y Supervisión Operativa
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 border border-blue-200 dark:bg-blue-950/60 dark:text-sky-300 dark:border-blue-900">
                {serviceTasks.length} Actividades Oficiales
              </span>
            </div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
              {project.name}
            </h4>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {/* Botón Permanente: Checklist de Actividades (Aplica / No Aplica) */}
            {allServiceTasks.length > 0 && (
              <button
                type="button"
                onClick={handleOpenChecklistModal}
                className="border border-blue-300 text-blue-800 hover:bg-blue-50 dark:border-blue-800 dark:text-sky-300 dark:hover:bg-blue-950/40 bg-white dark:bg-slate-800 text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1.5"
              >
                <span>Checklist de Actividades</span>
                {excludedTasksCount > 0 && (
                  <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-sky-300 tabular-nums">
                    {serviceTasks.length}/{allServiceTasks.length}
                  </span>
                )}
              </button>
            )}

            {/* Botón: Agregar Rubro al servicio activo */}
            <button
              type="button"
              onClick={() => setIsAddingRubro((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-800 dark:text-sky-300 bg-white dark:bg-slate-800 border border-blue-300 dark:border-blue-800 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg transition-colors cursor-pointer shadow-2xs"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>Agregar Rubro</span>
            </button>

            {/* Botón Discreto: Guardar Estructura como Plantilla */}
            <button
              type="button"
              onClick={() => setIsTemplateModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/60 rounded-lg transition-colors cursor-pointer shadow-2xs"
            >
              <BookmarkPlus className="w-3.5 h-3.5 text-blue-700 dark:text-sky-400" />
              <span>Guardar como Plantilla</span>
            </button>

            {/* Botón Primario: Exportar Plan de Trabajo .xlsx */}
            <button
              type="button"
              onClick={() => exportAuditPlanToExcel(project, client, serviceTasks, teamMembers)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg shadow-sm transition-all cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Exportar Plan de Trabajo .xlsx</span>
            </button>
          </div>
        </div>

        {/* Panel Inline para Agregar un Nuevo Rubro al Servicio Activo */}
        {isAddingRubro && (
          <form
            onSubmit={handleCreateNewRubro}
            className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-blue-200 dark:border-blue-900/60 rounded-xl space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                Nuevo Rubro del Servicio
              </span>
              <button
                type="button"
                onClick={() => setIsAddingRubro(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs">
              <div className="sm:col-span-4">
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                  Nombre del Rubro *
                </label>
                <input
                  type="text"
                  required
                  value={newRubroName}
                  onChange={(e) => setNewRubroName(e.target.value)}
                  placeholder="Ej. Cuentas por Pagar Especiales"
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white outline-none focus:border-blue-700"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                  Primera Actividad / Procedimiento *
                </label>
                <input
                  type="text"
                  required
                  value={newRubroFirstProc}
                  onChange={(e) => setNewRubroFirstProc(e.target.value)}
                  placeholder="Ej. Revisión analítica de saldos"
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white outline-none focus:border-blue-700"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                  Papel de Trabajo (PT)
                </label>
                <input
                  type="text"
                  value={newRubroFirstPT}
                  onChange={(e) => setNewRubroFirstPT(e.target.value)}
                  placeholder="Cédula analítica"
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white outline-none focus:border-blue-700"
                />
              </div>
              <div className="sm:col-span-1">
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                  Fase
                </label>
                <select
                  value={newRubroFirstPhase}
                  onChange={(e) => setNewRubroFirstPhase(e.target.value as AuditPhase)}
                  className="w-full px-1.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white outline-none focus:border-blue-700"
                >
                  <option value="Previa">Previa</option>
                  <option value="Final">Final</option>
                  <option value="Especialista">Esp.</option>
                </select>
              </div>
              <div className="sm:col-span-1">
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                  Hrs
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={newRubroFirstHours}
                  onChange={(e) => setNewRubroFirstHours(Math.max(0, parseFloat(e.target.value) || 0))}
                  className="w-full px-2 py-1.5 text-right font-bold tabular-nums bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white outline-none focus:border-blue-700"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsAddingRubro(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg shadow-xs cursor-pointer inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Guardar Rubro</span>
              </button>
            </div>
          </form>
        )}

        {/* Tarjetas de Métricas en Azul Corporativo */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          
          {/* Horas Presupuestadas vs Ejercidas */}
          <div className="p-3 rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/60">
            <span className="text-[10px] font-bold uppercase tracking-wider text-blue-800 dark:text-blue-300 block">
              Horas Presupuestadas
            </span>
            <div className="text-lg font-bold text-blue-950 dark:text-white mt-0.5 tabular-nums">
              {metrics.budgetedTotal}h
            </div>
            <div className="text-[11px] text-blue-700/80 dark:text-blue-400 mt-0.5">
              Ejercidas: <strong className="text-blue-900 dark:text-blue-200">{metrics.actualTotal}h</strong>
            </div>
          </div>

          {/* Variación (Presupuestadas - Ejercidas) */}
          <div className={`p-3 rounded-lg border ${
            metrics.variation < 0
              ? 'bg-amber-50/70 border-amber-200 dark:bg-amber-950/30 dark:border-amber-900/60'
              : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-800'
          }`}>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block">
              Variación de Horas
            </span>
            <div className={`text-lg font-bold mt-0.5 tabular-nums ${
              metrics.variation < 0 ? 'text-amber-700 dark:text-amber-400' : 'text-blue-800 dark:text-sky-400'
            }`}>
              {metrics.variation > 0 ? `+${metrics.variation}h` : `${metrics.variation}h`}
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 block">
              {metrics.variation < 0 ? 'Sobrepresupuesto' : 'Saldo disponible'}
            </span>
          </div>

          {/* Horas Previas vs Finales */}
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block">
              Fases de Auditoría
            </span>
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 mt-1 space-y-0.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Previa:</span>
                <span className="font-bold">{metrics.previaTotal}h</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Final:</span>
                <span className="font-bold">{metrics.finalTotal}h</span>
              </div>
            </div>
          </div>

          {/* Avance de Revisión */}
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block">
              Avance de PT Revisados
            </span>
            <div className="text-lg font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
              {metrics.percentDone}%
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {metrics.completedCount} de {metrics.totalCount} concluidos
            </div>
          </div>

        </div>

        {/* Barra de Filtros Rápidos */}
        <div className="pt-2 flex flex-wrap items-center gap-2 text-xs">
          
          {/* Búsqueda por texto */}
          <div className="relative min-w-[200px] flex-1">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Buscar procedimiento, PT o cuenta..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
          </div>

          {/* Filtro por Rubro */}
          <select
            value={rubroFilter}
            onChange={(e) => setRubroFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-1 focus:ring-blue-600"
          >
            <option value="all">Todos los Rubros ({groupedRubros.length})</option>
            {groupedRubros.map((g) => (
              <option key={g.number} value={String(g.number)}>
                {g.number === 0 ? '0. Planeación General' : `${g.number}. ${g.name}`} ({g.tasks.length})
              </option>
            ))}
          </select>

          {/* Filtro por Fase */}
          <select
            value={phaseFilter}
            onChange={(e) => setPhaseFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-1 focus:ring-blue-600"
          >
            <option value="all">Todas las Fases</option>
            <option value="Previa">Fase Previa</option>
            <option value="Final">Fase Final</option>
            <option value="Especialista">Especialista</option>
          </select>

          {/* Filtro por Estatus */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-1 focus:ring-blue-600"
          >
            <option value="all">Todos los Estatus</option>
            <option value="pending">Pendiente</option>
            <option value="staff_pt_done">PT Hecho Staff (75%)</option>
            <option value="lead_reviewed">Revisado (100%)</option>
          </select>

          {/* Filtro por Colaborador */}
          <select
            value={memberFilter}
            onChange={(e) => setMemberFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-1 focus:ring-blue-600"
          >
            <option value="all">Cualquier Colaborador</option>
            {eligibleMembers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>

          {/* Controles de expansión masiva */}
          <div className="flex items-center gap-1 ml-auto">
            <button
              type="button"
              onClick={expandAll}
              className="text-[11px] font-semibold text-blue-700 dark:text-sky-400 hover:underline px-1.5 py-1 cursor-pointer"
            >
              Expandir todos
            </button>
            <span className="text-slate-300 dark:text-slate-700">•</span>
            <button
              type="button"
              onClick={collapseAll}
              className="text-[11px] font-semibold text-slate-500 hover:underline px-1.5 py-1 cursor-pointer"
            >
              Colapsar
            </button>
          </div>

        </div>

      </div>

      {/* ============================================================ */}
      {/* 2. AGRUPACIÓN COLAPSABLE POR RUBRO (CUSTOMIZABLE) */}
      {/* ============================================================ */}
      <div className="space-y-3">
        {filteredRubros.length === 0 && (
          <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-6 text-center space-y-2.5">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              {serviceTasks.length === 0
                ? 'Este servicio aún no tiene rubros ni actividades registradas.'
                : 'No hay actividades que coincidan con los filtros seleccionados.'}
            </p>
            {serviceTasks.length === 0 && (
              <button
                type="button"
                onClick={() => setIsAddingRubro(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg shadow-xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Agregar Rubro</span>
              </button>
            )}
          </div>
        )}
        {filteredRubros.map((grp) => {
          const isExpanded = expandedRubros.has(grp.number);
          const rubroBudget = grp.tasks.reduce(
            (acc, t) => acc + Number(t.budgetedHours || t.plannedHours || 0),
            0
          );
          const rubroActual = grp.tasks.reduce(
            (acc, t) =>
              acc +
              Number(
                t.totalActualHours ||
                (taskActualHours[t.id] || 0) ||
                (t.loggedMinutes ? t.loggedMinutes / 60 : 0)
              ),
            0
          );
          const rubroVariation = Number((rubroBudget - rubroActual).toFixed(2));

          return (
            <div
              key={grp.number}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-2xs"
            >
              {/* Encabezado del Rubro (Acordeón + Renombrar + Agregar Actividad) */}
              <div className="w-full px-4 py-3 flex items-center justify-between text-left bg-slate-50/70 hover:bg-slate-100/70 dark:bg-slate-800/40 dark:hover:bg-slate-800/70 transition-colors">
                <div
                  onClick={() => toggleRubro(grp.number)}
                  className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer"
                >
                  <div className="p-1 rounded bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200 shrink-0">
                    {isExpanded ? (
                      <ChevronDown className="w-4 h-4" />
                    ) : (
                      <ChevronRight className="w-4 h-4" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      {renamingRubroNum === grp.number ? (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="flex items-center gap-1.5"
                        >
                          <input
                            type="text"
                            value={renameRubroDraft}
                            onChange={(e) => setRenameRubroDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleConfirmRenameRubro(grp);
                              if (e.key === 'Escape') setRenamingRubroNum(null);
                            }}
                            autoFocus
                            className="px-2 py-0.5 text-xs font-bold bg-white dark:bg-slate-900 border border-blue-600 rounded text-slate-900 dark:text-white outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleConfirmRenameRubro(grp)}
                            className="p-1 text-blue-700 hover:bg-blue-100 rounded cursor-pointer"
                            title="Guardar nombre"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingRubroNum(null)}
                            className="p-1 text-slate-400 hover:bg-slate-200 rounded cursor-pointer"
                            title="Cancelar"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <span className="font-bold text-xs text-slate-900 dark:text-white">
                            {grp.number === 0
                              ? '0. Planeación General y Cierre'
                              : `${grp.number}. ${grp.name}`}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRenamingRubroNum(grp.number);
                              setRenameRubroDraft(grp.name);
                            }}
                            className="p-0.5 text-slate-400 hover:text-blue-700 rounded cursor-pointer"
                            title="Renombrar rubro"
                          >
                            <Edit2 className="w-3 h-3" />
                          </button>
                        </>
                      )}
                      <span className="text-[10px] font-semibold px-2 py-0.2 rounded-full bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-sky-300">
                        {grp.tasks.length} actividades
                      </span>
                    </div>
                  </div>
                </div>

                {/* Métricas del Rubro + Acceso Rápido Agregar Actividad */}
                <div className="flex items-center gap-3 text-xs shrink-0 pl-3">
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedRubros((prev) => new Set(prev).add(grp.number));
                      setAddingActivityRubroNum(
                        addingActivityRubroNum === grp.number ? null : grp.number
                      );
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-blue-700 dark:text-sky-300 bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <Plus className="w-3 h-3 shrink-0" />
                    <span>Agregar Actividad</span>
                  </button>

                  <div className="text-right">
                    <div className="font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                      {rubroBudget.toFixed(1)}h est.
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      Real: {rubroActual.toFixed(1)}h (
                      <span className={rubroVariation < 0 ? 'text-amber-600 font-bold' : 'text-blue-700 dark:text-sky-400'}>
                        {rubroVariation >= 0 ? `+${rubroVariation}h` : `${rubroVariation}h`}
                      </span>)
                    </div>
                  </div>
                </div>
              </div>

              {/* Contenido Desplegado: Tabla de Procedimientos */}
              {isExpanded && (
                <div className="border-t border-slate-200 dark:border-slate-800 overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-100/60 dark:bg-slate-800/60 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                        <th className="py-2.5 px-3 w-10 text-center">No.</th>
                        <th className="py-2.5 px-3 min-w-[280px]">Procedimiento y Papel de Trabajo</th>
                        <th className="py-2.5 px-2.5 w-24">Fase / Perfil</th>
                        <th className="py-2.5 px-2.5 w-24 text-right">Hrs. Presup.</th>
                        <th className="py-2.5 px-3 min-w-[180px]">Responsable / Equipo</th>
                        <th className="py-2.5 px-2.5 w-24 text-right">Hrs. Reales</th>
                        <th className="py-2.5 px-3 w-40 text-center">Estatus Revisión</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {grp.tasks.map((task, idx) => {
                        const actNum = task.activityNumber || idx + 1;
                        const budgeted = Number(task.budgetedHours || task.plannedHours || 0);
                        const actual = Number(
                          task.totalActualHours ||
                          (taskActualHours[task.id] || 0) ||
                          (task.loggedMinutes ? task.loggedMinutes / 60 : 0)
                        );
                        const diff = Number((budgeted - actual).toFixed(2));

                        // Colaboradores y Encargado
                        const rawAssigned = task.assignedUserIds || task.assignedToIds || [];
                        const assignedMembers = teamMembers.filter((m) => rawAssigned.includes(m.id));
                        const leadMember = teamMembers.find((m) => m.id === task.leadUserId);
                        const leadName = task.leadUserName || leadMember?.name;

                        // Desglose por usuario si existe
                        const userHoursEntries = Object.entries(task.hoursByUser || {}).filter(
                          ([_, h]) => Number(h) > 0
                        );

                        return (
                          <tr
                            key={task.id}
                            className="hover:bg-blue-50/30 dark:hover:bg-slate-800/40 transition-colors"
                          >
                            {/* No. */}
                            <td className="py-2.5 px-3 text-center font-bold text-slate-400 tabular-nums">
                              {actNum}
                            </td>

                            {/* Procedimiento + Papel de Trabajo + Cuenta Contable (Editable Inline) */}
                            <td className="py-2.5 px-3">
                              {editingTaskId === task.id ? (
                                <div className="space-y-1.5">
                                  <input
                                    type="text"
                                    value={editTaskProc}
                                    onChange={(e) => setEditTaskProc(e.target.value)}
                                    placeholder="Procedimiento..."
                                    autoFocus
                                    className="w-full px-2 py-1 text-xs font-semibold bg-white dark:bg-slate-900 border border-blue-600 rounded text-slate-900 dark:text-white outline-none"
                                  />
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="text"
                                      value={editTaskPT}
                                      onChange={(e) => setEditTaskPT(e.target.value)}
                                      placeholder="Papel de trabajo (PT)..."
                                      className="flex-1 px-2 py-1 text-[11px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-slate-700 dark:text-slate-200 outline-none focus:border-blue-600"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const cleanP = editTaskProc.trim();
                                        if (cleanP) {
                                          updateTask(task.id, {
                                            procedimiento: cleanP,
                                            name: cleanP,
                                            title: cleanP,
                                            papelTrabajo: editTaskPT.trim() || 'Papel de trabajo (PT)',
                                          });
                                          addToast('Actividad actualizada.', 'success');
                                        }
                                        setEditingTaskId(null);
                                      }}
                                      className="p-1 text-blue-700 hover:bg-blue-100 rounded cursor-pointer"
                                      title="Guardar cambios"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingTaskId(null)}
                                      className="p-1 text-slate-400 hover:bg-slate-200 rounded cursor-pointer"
                                      title="Cancelar"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="group flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                                      {task.procedimiento || task.name || task.title}
                                    </div>
                                    <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-500 dark:text-slate-400 flex-wrap">
                                      <span className="italic truncate max-w-[200px]" title={task.papelTrabajo}>
                                        PT: {task.papelTrabajo || 'PT diseñado por auditor'}
                                      </span>
                                      {task.cuentaContable && (
                                        <>
                                          <span>•</span>
                                          <span className="font-mono text-[10px] text-blue-700 dark:text-sky-400">
                                            {task.cuentaContable}
                                          </span>
                                        </>
                                      )}
                                      {Array.isArray(task.handoverHistory) &&
                                        task.handoverHistory.length > 0 && (() => {
                                          const latest =
                                            task.handoverHistory[task.handoverHistory.length - 1];
                                          return (
                                            <button
                                              type="button"
                                              onClick={() => setHandoverHistoryTask(task)}
                                              title={`De: ${latest.fromUserName} → Para: ${latest.toUserName} (${new Date(latest.date).toLocaleDateString('es-MX')}) — ${latest.notes}`}
                                              className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100 dark:bg-blue-950/40 dark:text-sky-300 dark:border-blue-800 transition-colors cursor-pointer"
                                            >
                                              Relevo aplicado
                                            </button>
                                          );
                                        })()}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingTaskId(task.id);
                                      setEditTaskProc(task.procedimiento || task.name || task.title || '');
                                      setEditTaskPT(task.papelTrabajo || '');
                                    }}
                                    className="p-1 text-slate-300 group-hover:text-blue-700 hover:bg-blue-50 dark:hover:bg-slate-800 rounded transition-colors cursor-pointer shrink-0"
                                    title="Editar procedimiento y PT"
                                  >
                                    <Edit2 className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                            </td>

                            {/* Fase (Editable Inline) y Perfil Sugerido */}
                            <td className="py-2.5 px-2.5">
                              <select
                                value={task.fase || 'Previa'}
                                onChange={(e) =>
                                  updateTask(task.id, { fase: e.target.value as AuditPhase })
                                }
                                className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-transparent hover:border-slate-300 focus:border-blue-600 outline-none cursor-pointer"
                              >
                                <option value="Previa">Previa</option>
                                <option value="Final">Final</option>
                                <option value="Especialista">Especialista</option>
                              </select>
                              <div className="text-[10px] text-slate-400 mt-0.5">
                                {task.perfilSugerido || 'Staff'}
                              </div>
                            </td>

                            {/* Horas Presupuestadas (Editable Inline con Trazabilidad en audit_logs) */}
                            <td className="py-2.5 px-2.5 text-right">
                              <div className="inline-flex items-center gap-1 justify-end">
                                <input
                                  type="number"
                                  min="0"
                                  step="0.5"
                                  value={budgeted}
                                  onFocus={() => handleBudgetHoursFocus(task.id, budgeted)}
                                  onChange={(e) =>
                                    handleUpdateBudgetHours(task.id, parseFloat(e.target.value) || 0)
                                  }
                                  onBlur={(e) =>
                                    handleCommitBudgetHoursAudit(task, parseFloat(e.target.value) || 0)
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      (e.target as HTMLInputElement).blur();
                                    }
                                  }}
                                  className="w-14 px-1.5 py-0.5 text-right font-bold text-xs border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-600 tabular-nums"
                                />
                                <span className="text-[10px] text-slate-400 font-bold">h</span>
                              </div>
                            </td>

                            {/* Encargado Variable + Colaboradores Asignados */}
                            <td className="py-2.5 px-3">
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  {leadName ? (
                                    <div className="text-[11px] font-bold text-blue-900 dark:text-sky-300 flex items-center gap-1">
                                      <ShieldCheck className="w-3 h-3 text-blue-700 dark:text-sky-400 shrink-0" />
                                      <span className="truncate">{leadName}</span>
                                    </div>
                                  ) : (
                                    <span className="text-[11px] text-slate-400 italic">
                                      Sin responsable
                                    </span>
                                  )}

                                  {/* Avatares de Colaboradores asignados */}
                                  <div className="flex -space-x-1 items-center mt-1">
                                    {assignedMembers.length > 0 ? (
                                      assignedMembers.map((m) => (
                                        <div
                                          key={m.id}
                                          title={m.name}
                                          className="w-5 h-5 rounded-full bg-blue-50 dark:bg-blue-950 border border-white dark:border-slate-900 text-[9px] font-bold text-blue-800 dark:text-sky-300 flex items-center justify-center shrink-0"
                                        >
                                          {m.name.charAt(0).toUpperCase()}
                                        </div>
                                      ))
                                    ) : (
                                      <span className="text-[10px] text-slate-400">Sin equipo</span>
                                    )}
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => setAssigningTask(task)}
                                  className="p-1 text-slate-400 hover:text-blue-700 hover:bg-blue-50 dark:hover:bg-slate-800 rounded transition-colors cursor-pointer shrink-0"
                                  title="Gestionar asignaciones de esta actividad"
                                >
                                  <Users className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>

                            {/* Horas Reales Ejercidas y Variación */}
                            <td className="py-2.5 px-2.5 text-right">
                              <div className="font-bold text-slate-900 dark:text-white tabular-nums flex items-center justify-end gap-1">
                                <span>{actual.toFixed(2)}h</span>
                                {task.isManuallyModified && (
                                  <span
                                    title={
                                      task.manualAdjustment?.reason
                                        ? `Modificado manualmente por ${task.manualAdjustment.modifiedByName || 'Supervisor'}: "${task.manualAdjustment.reason}"`
                                        : 'Modificado de manera manual'
                                    }
                                    className="px-1 py-0.2 rounded text-[9px] font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-300/60 dark:border-amber-800 cursor-help"
                                  >
                                    Manual
                                  </span>
                                )}
                              </div>
                              <div className={`text-[10px] font-medium tabular-nums ${
                                diff < 0 ? 'text-amber-600 font-bold' : 'text-blue-700 dark:text-sky-400'
                              }`}>
                                {diff >= 0 ? `+${diff}h` : `${diff}h`}
                              </div>

                              {/* Tooltip o popup de desglose por colaborador si hay horas */}
                              {userHoursEntries.length > 0 && (
                                <div className="text-[9px] text-slate-400 mt-0.5 truncate max-w-[90px]" title={
                                  userHoursEntries
                                    .map(([uid, h]) => `${teamMembers.find(m => m.id === uid)?.name || uid}: ${h}h`)
                                    .join(' • ')
                                }>
                                  {userHoursEntries.length} collab.
                                </div>
                              )}
                            </td>

                            {/* Estatus de Revisión y Eliminación */}
                            <td className="py-2.5 px-3 text-center">
                              <div className="flex items-center gap-1.5 justify-center">
                                <select
                                  value={task.reviewStatus || 'pending'}
                                  onChange={(e) =>
                                    handleUpdateReviewStatus(task.id, e.target.value as ActivityReviewStatus)
                                  }
                                  className={`flex-1 py-1 px-2 text-[11px] font-bold rounded-lg border focus:outline-none cursor-pointer transition-colors ${
                                    task.reviewStatus === 'completed' || task.reviewStatus === 'lead_reviewed'
                                      ? 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-sky-300 dark:border-blue-800'
                                      : task.reviewStatus === 'staff_pt_done'
                                      ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                                      : 'bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                                  }`}
                                >
                                  <option value="pending">Pendiente</option>
                                  <option value="staff_pt_done">PT Hecho (75%)</option>
                                  <option value="lead_reviewed">Revisado (100%)</option>
                                </select>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteActivity(task)}
                                  className="p-1 text-slate-400 hover:text-rose-600 rounded transition-colors cursor-pointer shrink-0"
                                  title="Eliminar actividad del servicio"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>

                          </tr>
                        );
                      })}
                    </tbody>
                  </table>

                  {/* Formulario Inline para Agregar Actividad dentro de este Rubro */}
                  {addingActivityRubroNum === grp.number && (
                    <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-blue-50/40 dark:bg-slate-800/50 space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
                        <input
                          type="text"
                          value={newActProc}
                          onChange={(e) => setNewActProc(e.target.value)}
                          placeholder="Nuevo procedimiento / actividad *"
                          className="sm:col-span-5 px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white outline-none focus:border-blue-700"
                        />
                        <input
                          type="text"
                          value={newActPT}
                          onChange={(e) => setNewActPT(e.target.value)}
                          placeholder="Papel de trabajo (PT)"
                          className="sm:col-span-3 px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white outline-none focus:border-blue-700"
                        />
                        <select
                          value={newActPhase}
                          onChange={(e) => setNewActPhase(e.target.value as AuditPhase)}
                          className="sm:col-span-2 px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white outline-none focus:border-blue-700"
                        >
                          <option value="Previa">Previa</option>
                          <option value="Final">Final</option>
                          <option value="Especialista">Especialista</option>
                        </select>
                        <div className="sm:col-span-2 flex items-center gap-1">
                          <input
                            type="number"
                            min="0"
                            step="0.5"
                            value={newActHours}
                            onChange={(e) => setNewActHours(Math.max(0, parseFloat(e.target.value) || 0))}
                            className="w-full px-2 py-1.5 text-right font-bold tabular-nums bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white outline-none focus:border-blue-700"
                          />
                          <span className="text-[11px] font-bold text-slate-500">h</span>
                        </div>
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setAddingActivityRubroNum(null)}
                          className="px-3 py-1 text-xs font-medium text-slate-600 hover:bg-slate-200/70 rounded-lg cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCreateActivityInRubro(grp)}
                          className="px-3.5 py-1 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg shadow-xs cursor-pointer inline-flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Agregar Actividad</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* ============================================================ */}
      {/* 3. MODAL: ASIGNACIÓN DE COLABORADORES Y ENCARGADO */}
      {/* ============================================================ */}
      {assigningTask && (
        <TaskAssignmentModal
          task={assigningTask}
          eligibleMembers={eligibleMembers}
          onClose={() => setAssigningTask(null)}
          onSave={(assignedIds, leadId) => handleSaveTaskAssignment(assigningTask.id, assignedIds, leadId)}
        />
      )}

      {/* ============================================================ */}
      {/* 4. MODAL: GUARDAR ESTRUCTURA COMO NUEVA PLANTILLA */}
      {/* ============================================================ */}
      {isTemplateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl max-w-md w-full border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                Guardar estructura como Plantilla
              </h3>
              <button
                type="button"
                onClick={() => setIsTemplateModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Conserva los {serviceTasks.length} procedimientos y la calibración de horas ajustadas para este cliente como una nueva plantilla reutilizable en futuros servicios.
            </p>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Nombre de la Plantilla *
                </label>
                <input
                  type="text"
                  value={newTemplateName}
                  onChange={(e) => setNewTemplateName(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Descripción u Objetivo
                </label>
                <textarea
                  rows={2}
                  value={newTemplateDesc}
                  onChange={(e) => setNewTemplateDesc(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-600 resize-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsTemplateModalOpen(false)}
                className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveAsTemplate}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg shadow-sm cursor-pointer"
              >
                Guardar Plantilla
              </button>
            </div>
          </div>
        </div>
      )}
      {/* ============================================================ */}
      {/* 5. MODAL PERMANENTE: CHECKLIST DE ACTIVIDADES (ALCANCE) */}
      {/* ============================================================ */}
      {isChecklistModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-fade-in"
          onClick={() => !isSavingChecklist && setIsChecklistModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200 dark:border-slate-800 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cabecera Fija */}
            <div className="shrink-0 px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-sky-400 block">
                  Checklist de Alcance del Servicio
                </span>
                <h3 className="text-base font-bold text-slate-900 dark:text-white truncate mt-0.5">
                  {project.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Activa o desmarca actividades según apliquen al cliente. Las marcadas como No Aplica desaparecen del tablero y se descuentan del presupuesto.
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingChecklist}
                onClick={() => setIsChecklistModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Cuerpo Scrolleable */}
            <div className="p-6 overflow-y-auto flex-1">
              <ServiceApplicabilityChecklist
                groups={postCreationChecklistGroups}
                onToggleActivity={(taskId, nextVal) =>
                  setChecklistDraftMap((prev) => ({ ...prev, [taskId]: nextVal }))
                }
                onToggleRubro={(rubroKey, nextVal) => {
                  const targetGroup = postCreationChecklistGroups.find((g) => g.key === rubroKey);
                  if (!targetGroup) return;
                  setChecklistDraftMap((prev) => {
                    const next = { ...prev };
                    targetGroup.activities.forEach((a) => {
                      next[a.key] = nextVal;
                    });
                    return next;
                  });
                }}
                onToggleAll={(nextVal) => {
                  const next: Record<string, boolean> = {};
                  allServiceTasks.forEach((t) => {
                    next[t.id] = nextVal;
                  });
                  setChecklistDraftMap(next);
                }}
                maxHeightClass="max-h-[52vh]"
              />
            </div>

            {/* Pie Fijo */}
            <div className="shrink-0 px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isSavingChecklist}
                onClick={() => setIsChecklistModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isSavingChecklist}
                onClick={handleSavePostCreationChecklist}
                className="px-4.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg shadow-sm transition-colors cursor-pointer inline-flex items-center gap-1.5"
              >
                <Check className="w-4 h-4 stroke-[2.5]" />
                <span>{isSavingChecklist ? 'Guardando alcance...' : 'Guardar Checklist de Alcance'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* 6. MODAL DISCRETO: HISTORIAL DE RELEVO DE LA ACTIVIDAD */}
      {/* ============================================================ */}
      {handoverHistoryTask && Array.isArray(handoverHistoryTask.handoverHistory) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-fade-in"
          onClick={() => setHandoverHistoryTask(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:text-sky-400 block">
                  Historial de Relevo de Colaborador
                </span>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white mt-0.5 leading-snug">
                  {handoverHistoryTask.procedimiento || handoverHistoryTask.name}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setHandoverHistoryTask(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 max-h-[65vh] overflow-y-auto">
              {handoverHistoryTask.handoverHistory.map((entry) => (
                <div
                  key={entry.handoverId}
                  className="p-3.5 rounded-xl bg-blue-50/50 dark:bg-slate-800/60 border border-blue-200 dark:border-blue-900/60 space-y-1.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-bold text-slate-900 dark:text-white">
                      De: {entry.fromUserName} → Para: {entry.toUserName}
                    </span>
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      {new Date(entry.date).toLocaleString('es-MX', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  {typeof entry.frozenOutgoingHours === 'number' && entry.frozenOutgoingHours > 0 && (
                    <div className="text-[11px] text-blue-800 dark:text-sky-300 font-medium">
                      Horas históricas protegidas de {entry.fromUserName}:{' '}
                      <strong className="tabular-nums">{entry.frozenOutgoingHours.toFixed(2)}h</strong>
                    </div>
                  )}
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold pt-0.5">
                    Nota de entrega:
                  </div>
                  <p className="text-xs text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 leading-relaxed">
                    {entry.notes}
                  </p>
                </div>
              ))}
            </div>

            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex justify-end">
              <button
                type="button"
                onClick={() => setHandoverHistoryTask(null)}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Subcomponente de Modal para asignación ágil de Encargado y Colaboradores por actividad
 */
function TaskAssignmentModal({
  task,
  eligibleMembers,
  onClose,
  onSave,
}: {
  task: TaskNode;
  eligibleMembers: TeamMember[];
  onClose: () => void;
  onSave: (assignedIds: string[], leadId: string | null) => void;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>(
    task.assignedUserIds || task.assignedToIds || []
  );
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(
    task.leadUserId || null
  );

  const toggleMember = (id: string) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter((mId) => mId !== id));
      if (selectedLeadId === id) setSelectedLeadId(null);
    } else {
      setSelectedIds([...selectedIds, id]);
      if (!selectedLeadId) setSelectedLeadId(id);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="bg-white dark:bg-slate-900 rounded-xl max-w-md w-full border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-xl">
        <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:text-sky-400">
              Asignación de Actividad
            </span>
            <h4 className="font-bold text-xs text-slate-900 dark:text-white truncate max-w-xs">
              {task.procedimiento || task.name || task.title}
            </h4>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          Selecciona los colaboradores que ejecutarán esta actividad y designa quién fungirá como Responsable principal de su papel de trabajo.
        </p>

        {/* Lista de colaboradores */}
        <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
          {eligibleMembers.map((m) => {
            const isAssigned = selectedIds.includes(m.id);
            const isLead = selectedLeadId === m.id;

            return (
              <div
                key={m.id}
                className={`p-2.5 rounded-lg border text-xs flex items-center justify-between transition-colors ${
                  isAssigned
                    ? 'bg-blue-50/70 border-blue-200 dark:bg-blue-950/40 dark:border-blue-900'
                    : 'bg-white dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                }`}
              >
                <div
                  onClick={() => toggleMember(m.id)}
                  className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer"
                >
                  <div
                    className={`w-4 h-4 rounded border flex items-center justify-center ${
                      isAssigned
                        ? 'bg-blue-700 border-blue-700 text-white'
                        : 'border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    {isAssigned && <CheckCircle2 className="w-3 h-3" />}
                  </div>

                  <div className="min-w-0">
                    <div className="font-bold text-slate-800 dark:text-slate-100 truncate">
                      {m.name}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {m.role || 'Staff'} • {m.email}
                    </div>
                  </div>
                </div>

                {/* Botón para marcar como Encargado */}
                {isAssigned && (
                  <button
                    type="button"
                    onClick={() => setSelectedLeadId(isLead ? null : m.id)}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors cursor-pointer shrink-0 ${
                      isLead
                        ? 'bg-blue-700 text-white shadow-2xs'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-blue-100'
                    }`}
                  >
                    {isLead ? 'Responsable' : 'Hacer Responsable'}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Botones de acción */}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => onSave(selectedIds, selectedLeadId)}
            className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg shadow-sm cursor-pointer"
          >
            Guardar Asignaciones
          </button>
        </div>
      </div>
    </div>
  );
}
