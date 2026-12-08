import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db, isFirebaseConfigured } from './firebase';
import { trackFirestoreWrite } from './firestoreTelemetry';
import { logSystemMovement } from './auditLogger';
import { useRayonerStore } from '../store/useRayonerStore';
import type {
  HandoverRecord,
  Project,
  TaskAssignment,
  TaskHandoverEntry,
  TaskNode,
  TeamMember,
} from '../types/rayoner';

export interface MemberProjectHandoverSummary {
  /** Horas históricas totales trabajadas por el colaborador saliente en este proyecto (congeladas) */
  frozenHistoricalHours: number;
  /** Actividades aplicables pendientes o en ejecución donde el saliente está asignado */
  activeAssignedTasks: TaskNode[];
  /** Actividades aplicables donde el saliente tiene responsabilidad de Encargado/Revisor */
  reviewLeadTasks: TaskNode[];
  /** Indica si el saliente tiene el rol operativo de Encargado en el proyecto */
  isProjectServiceLead: boolean;
  /** Colaboradores supervisados directamente por el saliente dentro del servicio */
  supervisedMemberIds: string[];
  /** Mapa de horas históricas exactas del saliente por tarea */
  hoursByTaskId: Record<string, number>;
}

function normalizeIdArray(values?: Array<string | null | undefined>): string[] {
  if (!Array.isArray(values)) return [];
  return Array.from(
    new Set(
      values
        .map((v) => (typeof v === 'string' ? v.trim() : ''))
        .filter(Boolean)
    )
  );
}

/**
 * Determina si una tarea está asignada operativamente a un usuario específico
 */
function isTaskAssignedToMember(
  task: TaskNode,
  memberId: string,
  memberEmail: string,
  assignments: TaskAssignment[]
): boolean {
  const emailNorm = memberEmail.trim().toLowerCase();
  if (task.assignedToId === memberId || task.assigned_to === memberId) return true;
  if (Array.isArray(task.assignedUserIds) && task.assignedUserIds.includes(memberId)) return true;
  if (Array.isArray(task.assignedToIds) && task.assignedToIds.includes(memberId)) return true;
  if (emailNorm && task.assignedToEmail?.trim().toLowerCase() === emailNorm) return true;
  if (assignments.some((a) => a.taskId === task.id && a.userId === memberId)) return true;
  return false;
}

/**
 * Calcula las horas históricas exactas registradas por un colaborador en una tarea específica,
 * sin perder registros legacy donde aún no existía `hoursByUser`.
 */
export function resolveMemberTaskHistoricalHours(
  task: TaskNode,
  memberId: string,
  taskActualHours: Record<string, number>,
  userTaskActualHours: Record<string, number>,
  assignments: TaskAssignment[]
): number {
  if (task.hoursByUser && typeof task.hoursByUser[memberId] === 'number') {
    return Number(Math.max(0, task.hoursByUser[memberId]).toFixed(2));
  }

  const fromUserMap = userTaskActualHours[`${task.id}_${memberId}`];
  if (typeof fromUserMap === 'number' && fromUserMap > 0) {
    return Number(fromUserMap.toFixed(2));
  }

  // Fallback legacy: si la tarea no tiene desglose `hoursByUser` pero el colaborador era el único asignado
  const hasAnyHoursMap =
    task.hoursByUser &&
    Object.values(task.hoursByUser).some((h) => Number(h) > 0);
  if (!hasAnyHoursMap) {
    const owners = normalizeIdArray([
      task.assignedToId,
      task.assigned_to,
      ...(task.assignedUserIds || []),
      ...(task.assignedToIds || []),
      ...assignments.filter((a) => a.taskId === task.id).map((a) => a.userId),
    ]);
    if (owners.length === 1 && owners[0] === memberId) {
      const total =
        Number(task.totalActualHours || 0) ||
        Number(taskActualHours[task.id] || 0) ||
        (typeof task.loggedMinutes === 'number' ? task.loggedMinutes / 60 : 0);
      return Number(Math.max(0, total).toFixed(2));
    }
  }

  return 0;
}

/**
 * Genera el resumen previo al traspaso de un colaborador saliente dentro de un servicio.
 */
export function computeMemberProjectHandoverSummary(params: {
  project: Project;
  tasks: TaskNode[];
  assignments: TaskAssignment[];
  taskActualHours: Record<string, number>;
  userTaskActualHours: Record<string, number>;
  outgoingMember: TeamMember;
}): MemberProjectHandoverSummary {
  const { project, tasks, assignments, taskActualHours, userTaskActualHours, outgoingMember } = params;
  const memberId = outgoingMember.id;
  const memberEmail = (outgoingMember.email || '').trim().toLowerCase();

  const projectTasks = tasks.filter(
    (t) => t.projectId === project.id && t.isApplicable !== false
  );

  const hoursByTaskId: Record<string, number> = {};
  let totalHistorical = 0;

  projectTasks.forEach((task) => {
    const hrs = resolveMemberTaskHistoricalHours(
      task,
      memberId,
      taskActualHours,
      userTaskActualHours,
      assignments
    );
    if (hrs > 0) {
      hoursByTaskId[task.id] = hrs;
      totalHistorical += hrs;
    }
  });

  // Actividades Pendientes y En Ejecución (incluye en revisión mientras no estén finalizadas)
  const activeAssignedTasks = projectTasks.filter(
    (t) =>
      t.status !== 'completed' &&
      isTaskAssignedToMember(t, memberId, memberEmail, assignments)
  );

  const reviewLeadTasks = projectTasks.filter(
    (t) => t.status !== 'completed' && t.leadUserId === memberId
  );

  const isProjectServiceLead =
    project.leadUserId === memberId ||
    (Array.isArray(project.serviceLeadIds) && project.serviceLeadIds.includes(memberId));

  const supervisedMemberIds = Object.entries(project.supervisedByMap || {})
    .filter(([, leadId]) => leadId === memberId)
    .map(([collabId]) => collabId);

  return {
    frozenHistoricalHours: Number(totalHistorical.toFixed(2)),
    activeAssignedTasks,
    reviewLeadTasks,
    isProjectServiceLead,
    supervisedMemberIds,
    hoursByTaskId,
  };
}

export interface ExecuteMemberHandoverParams {
  project: Project;
  fromMember: TeamMember;
  toMember: TeamMember;
  transferActiveTasks: boolean;
  transferReviewResponsibilities: boolean;
  keepOutgoingReadOnly: boolean;
  handoverNotes: string;
  actor: {
    uid: string;
    name: string;
    email?: string;
    role: string;
  };
}

export interface ExecuteMemberHandoverResult {
  success: boolean;
  handoverRecord?: HandoverRecord;
  updatedProject?: Project;
  transferredCount: number;
  transferredReviewCount: number;
  error?: string;
}

/**
 * Ejecuta de forma atómica el Traspaso de Colaborador (Relevo):
 * 1. Congela e blinda `hoursByUser[fromMember.id]` sin borrar ni transferir horas trabajadas.
 * 2. Transfiere actividades Pendientes/En Ejecución conservando su progreso y estado.
 * 3. Transfiere responsabilidades de Encargado / Revisión si fue seleccionado.
 * 4. Configura acceso del saliente (Solo Lectura Histórica o Remoción del acceso activo).
 * 5. Persiste el acta digital en `projects/{projectId}/handovers/{handoverId}`, actualiza
 *    `projects/{projectId}` y `tasks/{taskId}` en Firestore, sincroniza Zustand y registra
 *    `PROJECT_MEMBER_HANDOVER` en `audit_logs`.
 */
export async function executeMemberHandover(
  params: ExecuteMemberHandoverParams
): Promise<ExecuteMemberHandoverResult> {
  const {
    project,
    fromMember,
    toMember,
    transferActiveTasks,
    transferReviewResponsibilities,
    keepOutgoingReadOnly,
    actor,
  } = params;

  const cleanNotes = (params.handoverNotes || '').trim();
  if (!cleanNotes) {
    return {
      success: false,
      transferredCount: 0,
      transferredReviewCount: 0,
      error: 'Las notas de entrega y contexto operativo son obligatorias.',
    };
  }
  if (fromMember.id === toMember.id) {
    return {
      success: false,
      transferredCount: 0,
      transferredReviewCount: 0,
      error: 'El colaborador entrante debe ser diferente al colaborador saliente.',
    };
  }

  const store = useRayonerStore.getState();
  const { tasks, assignments, taskActualHours, userTaskActualHours, teamMembers } = store;

  const summary = computeMemberProjectHandoverSummary({
    project,
    tasks,
    assignments,
    taskActualHours,
    userTaskActualHours,
    outgoingMember: fromMember,
  });

  const nowIso = new Date().toISOString();
  const handoverId = `hnd-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

  const activeTaskIdsSet = new Set(summary.activeAssignedTasks.map((t) => t.id));
  const reviewTaskIdsSet = new Set(summary.reviewLeadTasks.map((t) => t.id));

  const updatedTasksById = new Map<string, TaskNode>();
  const transferredTaskIds: string[] = [];
  let transferredReviewCount = 0;

  const projectTasks = tasks.filter(
    (t) => t.projectId === project.id && t.isApplicable !== false
  );

  projectTasks.forEach((task) => {
    const shouldTransferExec = transferActiveTasks && activeTaskIdsSet.has(task.id);
    const shouldTransferReview = transferReviewResponsibilities && reviewTaskIdsSet.has(task.id);

    if (!shouldTransferExec && !shouldTransferReview) return;

    // 1. INTEGRIDAD HISTÓRICA ABSOLUTA:
    // Jamás se borran ni mueven las horas del saliente. Si tenía horas legacy sin clave en hoursByUser, se congelan aquí.
    const nextHoursByUser: Record<string, number> = { ...(task.hoursByUser || {}) };
    const frozenTaskHours = summary.hoursByTaskId[task.id] || 0;
    if (frozenTaskHours > 0 && nextHoursByUser[fromMember.id] === undefined) {
      nextHoursByUser[fromMember.id] = frozenTaskHours;
    }
    // El colaborador entrante comienza a sumar sus propias horas a partir de su acumulado previo (o 0)
    if (nextHoursByUser[toMember.id] === undefined) {
      nextHoursByUser[toMember.id] = 0;
    }

    // 2. Actualizar asignaciones operativas sin tocar progreso, estatus ni tiempo registrado
    let nextAssignedIds = normalizeIdArray([
      ...(task.assignedUserIds || []),
      ...(task.assignedToIds || []),
      task.assignedToId,
      task.assigned_to,
    ]);
    let nextAssignedToId = task.assignedToId || task.assigned_to;
    let nextAssignedToName = task.assignedToName;
    let nextAssignedToEmail = task.assignedToEmail;

    if (shouldTransferExec) {
      nextAssignedIds = normalizeIdArray([
        ...nextAssignedIds.filter((uid) => uid !== fromMember.id),
        toMember.id,
      ]);
      if (
        !nextAssignedToId ||
        nextAssignedToId === fromMember.id ||
        (fromMember.email &&
          nextAssignedToEmail?.toLowerCase() === fromMember.email.toLowerCase())
      ) {
        nextAssignedToId = toMember.id;
        nextAssignedToName = toMember.name;
        nextAssignedToEmail = (toMember.email || '').trim().toLowerCase();
      }
      transferredTaskIds.push(task.id);
    }

    // 3. Actualizar Encargado / Revisor de la actividad si aplica
    let nextLeadUserId = task.leadUserId;
    let nextLeadUserName = task.leadUserName;
    if (shouldTransferReview && task.leadUserId === fromMember.id) {
      nextLeadUserId = toMember.id;
      nextLeadUserName = toMember.name;
      transferredReviewCount += 1;
    }

    // 4. Adjuntar historial de relevo en la actividad para badge "Relevo aplicado"
    const scope: TaskHandoverEntry['scope'] =
      shouldTransferExec && shouldTransferReview
        ? 'both'
        : shouldTransferReview
        ? 'review'
        : 'execution';

    const handoverEntry: TaskHandoverEntry = {
      handoverId,
      fromUserId: fromMember.id,
      fromUserName: fromMember.name,
      toUserId: toMember.id,
      toUserName: toMember.name,
      date: nowIso,
      notes: cleanNotes,
      scope,
      previousProgress: typeof task.progress === 'number' ? task.progress : undefined,
      frozenOutgoingHours: frozenTaskHours,
    };

    const nextHandoverHistory = [
      ...(Array.isArray(task.handoverHistory) ? task.handoverHistory : []),
      handoverEntry,
    ];

    const updatedTask: TaskNode = {
      ...task,
      assigned_to: nextAssignedToId,
      assignedToId: nextAssignedToId,
      assignedToName: nextAssignedToName,
      assignedToEmail: nextAssignedToEmail,
      assignedUserIds: nextAssignedIds,
      assignedToIds: nextAssignedIds,
      leadUserId: nextLeadUserId,
      leadUserName: nextLeadUserName,
      hoursByUser: nextHoursByUser,
      handoverHistory: nextHandoverHistory,
    };

    updatedTasksById.set(task.id, updatedTask);
  });

  // 5. Actualizar estructura del equipo y accesos en el Proyecto
  const currentAssigned = normalizeIdArray([
    ...(project.assignedUserIds || []),
    ...(project.assignedToIds || []),
  ]);
  const nextProjectAssigned = normalizeIdArray([
    ...currentAssigned.filter((uid) => uid !== fromMember.id),
    toMember.id,
  ]);
  const nextProjectAssignedEmails = normalizeIdArray(
    nextProjectAssigned.map(
      (uid) => teamMembers.find((m) => m.id === uid)?.email?.trim().toLowerCase() || ''
    )
  );

  const currentServiceLeads = normalizeIdArray([
    ...(project.serviceLeadIds || []),
    ...(project.leadUserId ? [project.leadUserId] : []),
  ]);
  let nextServiceLeads = currentServiceLeads.filter((uid) => uid !== fromMember.id);
  let nextProjectLeadUserId = project.leadUserId;
  let nextProjectLeadUserName = project.leadUserName;

  if (transferReviewResponsibilities && summary.isProjectServiceLead) {
    nextServiceLeads = normalizeIdArray([...nextServiceLeads, toMember.id]);
    if (project.leadUserId === fromMember.id) {
      nextProjectLeadUserId = toMember.id;
      nextProjectLeadUserName = toMember.name;
    }
  } else if (project.leadUserId === fromMember.id) {
    // Asegurar que el proyecto siempre conserve un responsable activo válido
    nextProjectLeadUserId = nextServiceLeads[0] || toMember.id;
    const fallbackLead = teamMembers.find((m) => m.id === nextProjectLeadUserId);
    nextProjectLeadUserName = fallbackLead?.name || toMember.name;
    nextServiceLeads = normalizeIdArray([...nextServiceLeads, nextProjectLeadUserId]);
  }

  // Reasignar mapa de supervisión (`supervisedByMap`) si el saliente revisaba a otros
  const nextSupervisedByMap: Record<string, string> = {};
  Object.entries(project.supervisedByMap || {}).forEach(([collabId, leadId]) => {
    if (collabId === fromMember.id) return;
    if (leadId === fromMember.id) {
      if (transferReviewResponsibilities && collabId !== toMember.id) {
        nextSupervisedByMap[collabId] = toMember.id;
      } else if (nextServiceLeads[0] && nextServiceLeads[0] !== collabId) {
        nextSupervisedByMap[collabId] = nextServiceLeads[0];
      }
    } else {
      nextSupervisedByMap[collabId] = leadId;
    }
  });
  // Si el entrante NO es encargado, vincularlo al encargado del saliente o principal
  if (!nextServiceLeads.includes(toMember.id) && nextServiceLeads[0]) {
    nextSupervisedByMap[toMember.id] =
      project.supervisedByMap?.[fromMember.id] &&
      project.supervisedByMap[fromMember.id] !== fromMember.id &&
      project.supervisedByMap[fromMember.id] !== toMember.id
        ? project.supervisedByMap[fromMember.id]
        : nextServiceLeads[0];
  }

  // Acceso del colaborador saliente: Solo Lectura Histórica vs Remoción
  const currentReadonly = normalizeIdArray(project.readonlyHistoricalUserIds || []);
  const nextReadonlyHistoricalUserIds = keepOutgoingReadOnly
    ? normalizeIdArray([
        ...currentReadonly.filter((uid) => uid !== toMember.id),
        fromMember.id,
      ])
    : currentReadonly.filter((uid) => uid !== fromMember.id && uid !== toMember.id);

  const handoverRecord: HandoverRecord = {
    id: handoverId,
    projectId: project.id,
    projectName: project.name,
    fromUserId: fromMember.id,
    fromUserName: fromMember.name,
    fromUserRole: summary.isProjectServiceLead
      ? 'Encargado'
      : fromMember.roleTitle || fromMember.role || 'Colaborador',
    toUserId: toMember.id,
    toUserName: toMember.name,
    toUserRole:
      transferReviewResponsibilities && summary.isProjectServiceLead
        ? 'Encargado'
        : toMember.roleTitle || toMember.role || 'Colaborador',
    handoverDate: nowIso,
    notes: cleanNotes,
    frozenHoursOfOutgoing: summary.frozenHistoricalHours,
    transferredActivitiesCount: transferredTaskIds.length,
    transferredTaskIds,
    transferredReviewCount:
      transferredReviewCount +
      (transferReviewResponsibilities && summary.isProjectServiceLead ? 1 : 0),
    outgoingAccessMode: keepOutgoingReadOnly ? 'readonly_historical' : 'removed',
    executedByUid: actor.uid,
    executedByName: actor.name,
    executedByRole: actor.role,
  };

  const nextProjectHandoverHistory = [
    handoverRecord,
    ...(Array.isArray(project.handoverHistory) ? project.handoverHistory : []),
  ];

  const updatedProject: Project = {
    ...project,
    assignedUserIds: nextProjectAssigned,
    assignedToIds: nextProjectAssigned,
    assignedUserEmails: nextProjectAssignedEmails,
    leadUserId: nextProjectLeadUserId,
    leadUserName: nextProjectLeadUserName,
    serviceLeadIds: nextServiceLeads,
    supervisedByMap: nextSupervisedByMap,
    readonlyHistoricalUserIds: nextReadonlyHistoricalUserIds,
    handoverHistory: nextProjectHandoverHistory,
  };

  // 6. Actualizar asignaciones locales (`assignments`) sin tocar jamás `userTaskActualHours` del saliente
  const nextAssignments: TaskAssignment[] = [];
  const transferredExecSet = new Set(transferredTaskIds);
  assignments.forEach((asg) => {
    if (transferredExecSet.has(asg.taskId) && asg.userId === fromMember.id) {
      // Reemplazar asignación activa por el entrante (solo si no existe ya)
      const alreadyHasIncoming = assignments.some(
        (other) => other.taskId === asg.taskId && other.userId === toMember.id
      );
      if (!alreadyHasIncoming) {
        nextAssignments.push({
          ...asg,
          id: `asg-hnd-${Date.now()}-${asg.taskId}-${toMember.id}`,
          userId: toMember.id,
          userName: toMember.name,
          userRoleTitle: toMember.roleTitle || 'Colaborador',
        });
      }
      return;
    }
    nextAssignments.push(asg);
  });

  // Asegurar asignación para cada tarea transferida si no existía entrada en `assignments`
  transferredTaskIds.forEach((tid) => {
    if (!nextAssignments.some((a) => a.taskId === tid && a.userId === toMember.id)) {
      const tObj = updatedTasksById.get(tid);
      nextAssignments.push({
        id: `asg-hnd-${Date.now()}-${tid}-${toMember.id}`,
        taskId: tid,
        userId: toMember.id,
        userName: toMember.name,
        userRoleTitle: toMember.roleTitle || 'Colaborador',
        allocatedHours: Number(tObj?.budgetedHours || tObj?.plannedHours || 1),
        blockOnLimit: false,
      });
    }
  });

  // 7. Sincronizar estado local de Zustand inmediatamente (protegiendo `userTaskActualHours` históricos)
  useRayonerStore.setState((state) => {
    const nextUserTaskActualHours = { ...state.userTaskActualHours };
    // Blindar horas del saliente en el mapa local si venían de fallback legacy
    Object.entries(summary.hoursByTaskId).forEach(([tid, hrs]) => {
      if (hrs > 0 && !nextUserTaskActualHours[`${tid}_${fromMember.id}`]) {
        nextUserTaskActualHours[`${tid}_${fromMember.id}`] = hrs;
      }
    });

    return {
      projects: state.projects.map((p) => (p.id === project.id ? updatedProject : p)),
      tasks: state.tasks.map((t) => updatedTasksById.get(t.id) || t),
      assignments: nextAssignments,
      userTaskActualHours: nextUserTaskActualHours,
    };
  });

  // 8. Persistir atómicamente en Firestore:
  //    - projects/{projectId}/handovers/{handoverId}
  //    - projects/{projectId}
  //    - tasks/{taskId} (en lotes de hasta 380 ops)
  if (isFirebaseConfigured() && db) {
    try {
      const updatedTaskList = Array.from(updatedTasksById.values());
      const CHUNK_SIZE = 380;
      const chunks: TaskNode[][] = [];
      for (let i = 0; i < updatedTaskList.length; i += CHUNK_SIZE) {
        chunks.push(updatedTaskList.slice(i, i + CHUNK_SIZE));
      }
      if (chunks.length === 0) chunks.push([]);

      for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
        const batch = writeBatch(db);
        let opsCount = 0;

        if (cIdx === 0) {
          // Acta digital en subcolección `projects/{projectId}/handovers/{handoverId}`
          const handoverDocRef = doc(db, 'projects', project.id, 'handovers', handoverId);
          batch.set(handoverDocRef, {
            ...handoverRecord,
            createdAt: serverTimestamp(),
          });
          opsCount += 1;

          // Documento padre del proyecto
          const projectDocRef = doc(db, 'projects', project.id);
          batch.set(
            projectDocRef,
            {
              assignedUserIds: updatedProject.assignedUserIds,
              assignedToIds: updatedProject.assignedToIds,
              assignedUserEmails: updatedProject.assignedUserEmails,
              leadUserId: updatedProject.leadUserId,
              leadUserName: updatedProject.leadUserName,
              serviceLeadIds: updatedProject.serviceLeadIds,
              supervisedByMap: updatedProject.supervisedByMap,
              readonlyHistoricalUserIds: updatedProject.readonlyHistoricalUserIds,
              handoverHistory: updatedProject.handoverHistory,
              updatedAt: nowIso,
            },
            { merge: true }
          );
          opsCount += 1;
        }

        chunks[cIdx].forEach((task) => {
          const taskDocRef = doc(db!, 'tasks', task.id);
          batch.set(
            taskDocRef,
            {
              assigned_to: task.assigned_to || '',
              assignedTo: task.assignedToId || '',
              assignedToId: task.assignedToId || '',
              assignedToName: task.assignedToName || '',
              assignedToEmail: task.assignedToEmail || '',
              assignedUserIds: task.assignedUserIds || [],
              assignedToIds: task.assignedToIds || [],
              leadUserId: task.leadUserId || '',
              leadUserName: task.leadUserName || '',
              hoursByUser: task.hoursByUser || {},
              handoverHistory: task.handoverHistory || [],
              updatedAt: nowIso,
            },
            { merge: true }
          );
          opsCount += 1;
        });

        await batch.commit();
        trackFirestoreWrite(opsCount);
      }
    } catch (dbErr: any) {
      console.error('[handoverService] Error al persistir relevo en Firestore:', dbErr);
      return {
        success: false,
        transferredCount: transferredTaskIds.length,
        transferredReviewCount,
        error: dbErr?.message || 'Error al persistir el traspaso en Firestore.',
      };
    }
  }

  // 9. Registrar en Bitácora Global (`audit_logs`) bajo `PROJECT_MEMBER_HANDOVER`
  const accessLabel = keepOutgoingReadOnly
    ? 'Saliente conservado en Solo Lectura Histórica'
    : 'Saliente removido del acceso activo';

  await logSystemMovement({
    eventType: 'PROJECT_MEMBER_HANDOVER',
    actorId: actor.uid,
    actorName: actor.name,
    actorEmail: actor.email || '',
    actorRole: actor.role,
    targetResource: `Servicio: ${project.name}`,
    targetUserId: toMember.id,
    targetUserName: `${fromMember.name} → ${toMember.name}`,
    previousValue: `${fromMember.name} (${summary.frozenHistoricalHours}h congeladas)`,
    newValue: `${toMember.name} (${transferredTaskIds.length} act. transferidas)`,
    details: `Relevo de colaborador ejecutado en "${project.name}": De ${fromMember.name} para ${toMember.name}. ${transferredTaskIds.length} actividades activas transferidas conservando avance, ${summary.frozenHistoricalHours}h históricas protegidas para ${fromMember.name}. ${accessLabel}. Nota de entrega: "${cleanNotes}".`,
    metadata: {
      handoverId,
      projectId: project.id,
      projectName: project.name,
      fromUserId: fromMember.id,
      fromUserName: fromMember.name,
      toUserId: toMember.id,
      toUserName: toMember.name,
      frozenHoursOfOutgoing: summary.frozenHistoricalHours,
      transferredActivitiesCount: transferredTaskIds.length,
      transferredTaskIds,
      transferredReviewCount: handoverRecord.transferredReviewCount,
      outgoingAccessMode: handoverRecord.outgoingAccessMode,
      notes: cleanNotes,
    },
  });

  return {
    success: true,
    handoverRecord,
    updatedProject,
    transferredCount: transferredTaskIds.length,
    transferredReviewCount: handoverRecord.transferredReviewCount,
  };
}
