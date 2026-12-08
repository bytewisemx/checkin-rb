import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { doc, setDoc, deleteDoc } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../services/firebase';
import {
  saveCompanyToFirestore,
  deleteCompanyFromFirestore,
  saveProjectToFirestore,
  deleteProjectFromFirestore,
} from '../services/companyService';
import { saveProjectWithActivitiesBatch } from '../services/projectService';
import {
  saveTaskToFirestore,
  updateTaskProgressInFirestore,
  deleteTaskFromFirestore,
  addTaskNoteInFirestore,
  adjustTaskTimeInFirestore,
} from '../services/taskService';
import { trackFirestoreWrite, trackFirestoreDelete } from '../services/firestoreTelemetry';
import { useNotificationStore } from './useNotificationStore';
import type {
  ClientGroup,
  Client,
  Project,
  TaskNode,
  TaskAssignment,
  GeofenceConfig,
  ActiveWorker,
  TeamMember,
  TaskStatusType,
  TaskNote,
} from '../types/rayoner';
import type { ServiceTemplateActivity } from '../types/serviceTemplate';
import type { UserRole } from '../services/rbac';

// Canal WebSocket / BroadcastChannel local para sincronización en tiempo real entre pestañas (Supervisor <-> Empleado)
const rayonerRealtimeChannel =
  typeof window !== 'undefined' && 'BroadcastChannel' in window
    ? new BroadcastChannel('rb_rayoner_realtime_channel')
    : null;

function broadcastRayonerSync(eventType: string, payload?: unknown) {
  try {
    rayonerRealtimeChannel?.postMessage({ type: eventType, payload, timestamp: Date.now() });
  } catch {
    // Ignore broadcast errors
  }
}

interface RayonerState {
  // Datos
  groups: ClientGroup[];
  clients: Client[];
  projects: Project[];
  tasks: TaskNode[];
  assignments: TaskAssignment[];
  geofences: Record<string, GeofenceConfig>;
  taskActualHours: Record<string, number>;
  userTaskActualHours: Record<string, number>;
  activeWorkers: ActiveWorker[];
  clipboardTask: TaskNode | null;
  teamMembers: TeamMember[];
  supervisorInviteCodes: Record<string, string>;
  supervisorsMetadata?: Record<string, { name: string; title: string; created_by_ti_id?: string }>;

  // Acciones Clientes y Grupos
  addGroup: (name: string, isInternal?: boolean) => void;
  addClient: (groupId: string, name: string, taxId?: string) => string;
  updateClient: (id: string, data: Partial<Client>) => void;
  deleteClient: (id: string) => void;

  // Acciones Proyectos
  addProject: (project: Omit<Project, 'id'>) => string;
  addProjectWithActivities: (
    project: Omit<Project, 'id'>,
    activities: ServiceTemplateActivity[]
  ) => string;
  updateProject: (id: string, data: Partial<Project>) => void;
  deleteProject: (id: string) => void;
  updateGeofence: (projectId: string, geofence: GeofenceConfig) => void;

  // Acciones Tareas y Subtareas (Ciclo de Vida Sincronizado + Notificaciones Bidireccionales)
  addTask: (task: Omit<TaskNode, 'id'>, notifyAssignee?: boolean) => string;
  addSubtask: (parentTaskId: string, name: string, plannedHours?: number) => string;
  updateTask: (id: string, data: Partial<TaskNode>) => void;
  addTaskNote: (
    taskId: string,
    note: {
      text: string;
      linkUrl?: string;
      authorId: string;
      authorName: string;
      authorRole?: string;
    }
  ) => void;
  toggleTaskActive: (id: string) => void;
  deleteTask: (id: string) => void;
  copyTask: (taskId: string) => void;
  pasteTask: (targetProjectId: string, parentTaskId?: string | null) => string | null;

  // Acciones de Asignación y Presupuesto
  setAssignmentsForTask: (taskId: string, assignments: TaskAssignment[], supervisorId?: string, supervisorName?: string) => void;
  getTeamMembersBySupervisor: (supervisorId?: string, role?: string) => TeamMember[];

  // Acciones de Permisos de Colaboradores
  toggleUserClientPermission: (userId: string, clientId: string) => void;
  updateUserClients: (userId: string, clientIds: string[]) => void;

  // Acciones de Cronómetro y Cierre de Jornada del Colaborador
  startWorkerTimer: (workerData: ActiveWorker) => void;
  stopWorkerTimer: (userId: string) => void;
  recordDayAllocations: (userId: string, allocations: Array<{ taskId: string; hours: number }>) => void;
  createAndAssignTask: (projectId: string, taskName: string, plannedHours: number, userId: string, userName: string, supervisorId?: string, supervisorName?: string) => string;
  moveTaskStatus: (taskId: string, newStatus: TaskStatusType, actorUserId?: string, actorName?: string) => void;
  updateTaskActualHours: (taskId: string, userId: string, hours: number) => void;
  adjustTaskTimeManually: (
    taskId: string,
    adjustedMinutes: number,
    reason: string,
    actor: { id: string; name?: string; email?: string }
  ) => Promise<boolean>;
  finalizeTaskWithHours: (taskId: string, userId: string, finalHours?: number, userName?: string) => void;
  requestTaskRevision: (taskId: string, note?: string, supervisorId?: string, supervisorName?: string) => void;
  approveTaskRevision: (taskId: string, supervisorId?: string, supervisorName?: string) => void;
  addExtraordinaryTask: (taskData: { name: string; description?: string; plannedHours?: number; category?: string; userId: string; userName: string; supervisorId?: string }) => string;

  // Acciones de Invitación y Registro Jerárquico
  corporateMasterKeys: string[];
  validateMasterCorporateKey: (inputKey: string) => boolean;
  addMasterCorporateKey: (newKey: string) => void;
  getSupervisorCode: (supervisorId: string) => string;
  setSupervisorCode: (supervisorId: string, newCode: string) => void;
  validateSupervisorCode: (code: string) => { supervisorId: string; supervisorName: string; supervisorTitle: string } | null;
  registerSupervisorProfile: (supervisor: { id: string; name: string; email?: string; title: string; code: string; created_by_ti_id?: string }) => void;
  registerCollaborator: (member: { id: string; name: string; email: string; team?: string; roleTitle?: string; role?: UserRole; supervisorId?: string; created_by_ti_id?: string }) => void;
}

const initialGroups: ClientGroup[] = [];

const initialClients: Client[] = [];

const initialProjects: Project[] = [];

const initialTasks: TaskNode[] = [];

const initialAssignments: TaskAssignment[] = [];

const initialGeofences: Record<string, GeofenceConfig> = {};

const initialTaskActualHours: Record<string, number> = {};

const initialUserTaskActualHours: Record<string, number> = {};

const initialActiveWorkers: ActiveWorker[] = [];

// Directorio Jerárquico del Equipo Base Limpio (6 Perfiles Oficiales con IDs determinísticos)
const initialTeamMembers: TeamMember[] = [
  {
    id: 'demo_ti',
    name: 'TI Prueba',
    email: 'ti.root@russellbedford.mx',
    role: 'TI',
    roleTitle: 'Administrador TI',
    team: 'Sin equipo (Acceso Global)',
    status: 'active',
    workedMinutesToday: 0,
    isLate: false,
    minutesLate: 0,
    allowedClientIds: [],
    currentRank: 'diamante',
    monthlyPoints: 1850,
  },
  {
    id: 'demo_socio',
    name: 'Socio Prueba',
    email: 'socio.prueba@russellbedford.mx',
    role: 'Socio',
    roleTitle: 'Socio (Nivel Máximo)',
    team: 'Equipo Prueba',
    teamId: 'team-prueba-01',
    assignedTeams: ['team-prueba-01'],
    status: 'active',
    workedMinutesToday: 0,
    isLate: false,
    minutesLate: 0,
    allowedClientIds: [],
    created_by_ti_id: 'demo_ti',
    currentRank: 'diamante',
    monthlyPoints: 1720,
  },
  {
    id: 'demo_gerente',
    name: 'Gerente Prueba',
    email: 'gerente.prueba@russellbedford.mx',
    role: 'Gerente',
    roleTitle: 'Gerencia',
    team: 'Equipo Prueba',
    teamId: 'team-prueba-01',
    status: 'active',
    workedMinutesToday: 0,
    isLate: false,
    minutesLate: 0,
    allowedClientIds: [],
    created_by_ti_id: 'demo_ti',
    currentRank: 'oro',
    monthlyPoints: 1280,
  },
  {
    id: 'demo_rh',
    name: 'RH Prueba',
    email: 'rh.prueba@russellbedford.mx',
    role: 'RH',
    roleTitle: 'Recursos Humanos (Par de Gerencia)',
    team: 'Equipo Prueba',
    teamId: 'team-prueba-01',
    status: 'active',
    workedMinutesToday: 0,
    isLate: false,
    minutesLate: 0,
    allowedClientIds: [],
    created_by_ti_id: 'demo_ti',
    currentRank: 'oro',
    monthlyPoints: 1150,
  },
  {
    id: 'demo_supervisor',
    name: 'Supervisor Prueba',
    email: 'supervisor.prueba@russellbedford.mx',
    role: 'Supervisor',
    roleTitle: 'Supervisión',
    team: 'Equipo Prueba',
    teamId: 'team-prueba-01',
    status: 'active',
    workedMinutesToday: 0,
    isLate: false,
    minutesLate: 0,
    allowedClientIds: [],
    created_by_ti_id: 'demo_ti',
    assigned_team_members: ['demo_colaborador'],
    currentRank: 'plata',
    monthlyPoints: 840,
  },
  {
    id: 'demo_colaborador',
    name: 'Colaborador Prueba',
    email: 'colaborador.prueba@russellbedford.mx',
    role: 'Empleado',
    roleTitle: 'Operación',
    team: 'Equipo Prueba',
    teamId: 'team-prueba-01',
    status: 'active',
    workedMinutesToday: 0,
    isLate: false,
    minutesLate: 0,
    allowedClientIds: [],
    supervisor_id: 'demo_supervisor',
    supervisorId: 'demo_supervisor',
    currentRank: 'bronce',
    monthlyPoints: 40,
  },
];

export const useRayonerStore = create<RayonerState>()(
  persist(
    (set, get) => ({
      groups: initialGroups,
      clients: initialClients,
      projects: initialProjects,
      tasks: initialTasks,
      assignments: initialAssignments,
      geofences: initialGeofences,
      taskActualHours: initialTaskActualHours,
      userTaskActualHours: initialUserTaskActualHours,
      activeWorkers: initialActiveWorkers,
      clipboardTask: null,
      teamMembers: initialTeamMembers,
      supervisorInviteCodes: {
        'admin-99': 'SUP-RB-9901',
      },
      supervisorsMetadata: {
        'admin-99': { name: 'Supervisor Prueba', title: 'Socio / Supervisor Líder (Prueba)', created_by_ti_id: 'ti-root-01' },
      },
      corporateMasterKeys: ['RB-SOCIO-2026', 'SUPERVISOR2026', 'RB2026', 'RB-MASTER-2026'],

      addGroup: (name, isInternal = false) => {
        const id = `grp-${Date.now()}`;
        set((state) => ({ groups: [...state.groups, { id, name, isInternal }] }));
        broadcastRayonerSync('GROUP_ADDED');
      },

      addClient: (groupId, name, taxId = '') => {
        const id = `cmp-${Date.now()}`;
        const code = (taxId || id).trim().toUpperCase();
        set((state) => ({
          clients: [...state.clients, { id, groupId, name, code, taxId, isActive: true }],
        }));
        void saveCompanyToFirestore({
          id,
          name,
          code,
          taxId,
          status: 'active',
          createdBy: 'demo_socio',
          createdByRole: 'Socio',
        });
        broadcastRayonerSync('CLIENT_ADDED');
        return id;
      },

      updateClient: (id, data) => {
        set((state) => ({
          clients: state.clients.map((c) => (c.id === id ? { ...c, ...data } : c)),
        }));
        if (data.name) {
          void saveCompanyToFirestore({
            id,
            name: data.name,
            code: data.code || data.taxId || id.toUpperCase(),
            taxId: data.taxId || '',
            contactName: data.contactName || '',
            status: data.isActive === false ? 'inactive' : 'active',
            createdBy: data.createdBy || 'demo_socio',
            createdByRole: data.createdByRole || 'Socio',
            isUpdate: true,
          });
        }
        broadcastRayonerSync('CLIENT_UPDATED');
      },

      deleteClient: (id) => {
        set((state) => ({
          clients: state.clients.filter((c) => c.id !== id),
          projects: state.projects.filter((p) => p.clientId !== id),
        }));
        void deleteCompanyFromFirestore(id);
        broadcastRayonerSync('CLIENT_DELETED');
      },

      addProject: (projectData) => {
        const id = `prj-${Date.now()}`;
        const plannedMinutes =
          typeof projectData.plannedMinutes === 'number'
            ? Math.max(0, Math.round(projectData.plannedMinutes))
            : Math.max(0, Math.round((projectData.totalBudgetHours || 0) * 60));
        const leadMember = get().teamMembers.find((m) => m.id === projectData.leadUserId);
        const teamIds = Array.from(
          new Set(
            [
              ...(projectData.teamIds || []),
              projectData.teamId || '',
              leadMember?.teamId || '',
              ...(leadMember?.assignedTeams || []),
            ]
              .map((v) => String(v || '').trim())
              .filter(Boolean)
          )
        );
        const assignedToIds = Array.from(
          new Set([
            ...(projectData.assignedToIds || []),
            ...(projectData.assignedUserIds || []),
          ])
        );
        const normalizedProject: Project = {
          ...projectData,
          id,
          teamId: teamIds[0] || undefined,
          teamIds,
          supervisorId: projectData.supervisorId || projectData.leadUserId || undefined,
          gerenteId: projectData.gerenteId || undefined,
          assignedToIds,
          assignedUserIds: assignedToIds,
          plannedMinutes,
          totalBudgetHours: Number((plannedMinutes / 60).toFixed(4)),
          isActive: projectData.isActive !== false,
        };
        set((state) => ({
          projects: [...state.projects, normalizedProject],
        }));
        void saveProjectToFirestore(normalizedProject);
        broadcastRayonerSync('PROJECT_ADDED');
        return id;
      },

      addProjectWithActivities: (projectData, activities) => {
        const projectId = get().addProject(projectData);
        const nowIso = new Date().toISOString();
        const stateSnap = get();
        const projObj = stateSnap.projects.find((p) => p.id === projectId);
        const companyObj = stateSnap.clients.find((c) => c.id === projObj?.clientId);

        const newTasks: TaskNode[] = activities.map((act, index) => {
          const taskId = `tsk-${Date.now()}-${index + 1}-${Math.random().toString(36).substring(2, 6)}`;
          const plannedHours = act.budgetedHours || 0;
          const plannedMin = Math.max(0, Math.round(plannedHours * 60));

          return {
            id: taskId,
            projectId,
            name: act.procedimiento,
            title: act.procedimiento,
            rubro: act.rubro,
            rubroNumber: act.rubroNumber,
            cuentaContable: act.cuentaContable,
            procedimiento: act.procedimiento,
            papelTrabajo: act.papelTrabajo,
            fase: act.fase,
            perfilSugerido: act.perfilSugerido,
            activityNumber: act.activityNumber,
            budgetedHours: plannedHours,
            plannedHours,
            plannedMinutes: plannedMin,
            loggedMinutes: 0,
            totalActualHours: 0,
            hoursByUser: {},
            status: 'pending',
            reviewStatus: 'pending',
            priority: 'medium',
            isBillable: true,
            isActive: true,
            isApplicable: act.isApplicable !== false,
            companyId: projObj?.clientId || '',
            companyName: companyObj?.commercialName || companyObj?.name || '',
            projectName: projObj?.name || '',
            created_by: projectData.leadUserId || 'demo_gerente',
            gerenteId: projectData.gerenteId || projectData.leadUserId,
            supervisorId: projectData.supervisorId,
            teamId: projectData.teamId,
            teamIds: projectData.teamIds,
            leadUserId: act.leadUserId || undefined,
            leadUserName: (act as any).leadUserName || undefined,
            assignedUserIds: act.assignedUserIds || [],
            assignedToIds: act.assignedUserIds || [],
            assigned_to: act.leadUserId || (act.assignedUserIds && act.assignedUserIds[0]) || '',
            created_at: nowIso,
            completed_at: null,
          };
        });

        set((state) => ({
          tasks: [...state.tasks, ...newTasks],
        }));

        // Persistencia atómica de proyecto + 150+ actividades mediante writeBatch en Firestore
        const finalProj = get().projects.find((p) => p.id === projectId);
        if (finalProj) {
          void saveProjectWithActivitiesBatch(finalProj, newTasks);
        }

        broadcastRayonerSync('TASKS_BATCH_ADDED');
        return projectId;
      },

      updateProject: (id, data) => {
        let updatedProj: Project | null = null;
        set((state) => ({
          projects: state.projects.map((p) => {
            if (p.id !== id) return p;
            const nextHours = data.totalBudgetHours ?? p.totalBudgetHours;
            const plannedMinutes =
              typeof data.plannedMinutes === 'number'
                ? Math.max(0, Math.round(data.plannedMinutes))
                : Math.max(0, Math.round((nextHours || 0) * 60));
            const assignedToIds = Array.from(
              new Set([
                ...(data.assignedToIds ?? data.assignedUserIds ?? p.assignedToIds ?? p.assignedUserIds ?? []),
              ])
            );
            updatedProj = {
              ...p,
              ...data,
              assignedToIds,
              assignedUserIds: assignedToIds,
              plannedMinutes,
              totalBudgetHours: Number((plannedMinutes / 60).toFixed(4)),
            };
            return updatedProj;
          }),
        }));
        if (updatedProj) {
          void saveProjectToFirestore(updatedProj);
        }
        broadcastRayonerSync('PROJECT_UPDATED');
      },

      deleteProject: (id) => {
        set((state) => ({
          projects: state.projects.filter((p) => p.id !== id),
          tasks: state.tasks.filter((t) => t.projectId !== id),
        }));
        void deleteProjectFromFirestore(id);
        broadcastRayonerSync('PROJECT_DELETED');
      },

      updateGeofence: (projectId, geofence) => {
        set((state) => ({
          geofences: { ...state.geofences, [projectId]: geofence },
        }));
      },

      addTask: (taskData, notifyAssignee = false) => {
        const id = `tsk-${Date.now()}`;
        const nowIso = new Date().toISOString();
        const titleStr = taskData.title || taskData.name || 'Nueva Tarea';
        const stateSnapshot = get();
        const projForCompany = stateSnapshot.projects.find((p) => p.id === taskData.projectId);
        const companyId = taskData.companyId || projForCompany?.clientId || '';
        const companyObj = stateSnapshot.clients.find((c) => c.id === companyId);
        const unifiedAssigneeId = taskData.assignedToId || taskData.assigned_to || '';
        const memberObj = stateSnapshot.teamMembers.find(
          (m) =>
            m.id === unifiedAssigneeId ||
            (taskData.assignedToEmail &&
              m.email.toLowerCase() === taskData.assignedToEmail.toLowerCase())
        );
        const resolvedEmail = (
          taskData.assignedToEmail ||
          memberObj?.email ||
          ''
        )
          .trim()
          .toLowerCase();
        const resolvedName = (taskData.assignedToName || memberObj?.name || '').trim();
        const plannedMin =
          typeof taskData.plannedMinutes === 'number'
            ? Math.max(0, Math.round(taskData.plannedMinutes))
            : Math.max(0, Math.round((taskData.plannedHours || 0) * 60));

        const resolvedTeamIds = Array.from(
          new Set(
            [
              ...(taskData.teamIds || []),
              taskData.teamId || '',
              ...(projForCompany?.teamIds || []),
              projForCompany?.teamId || '',
              memberObj?.teamId || '',
            ]
              .map((v) => String(v || '').trim())
              .filter(Boolean)
          )
        );
        const resolvedAssignedIds = Array.from(
          new Set(
            [
              ...(taskData.assignedToIds || []),
              ...(taskData.assignedUserIds || []),
              unifiedAssigneeId,
            ]
              .map((v) => String(v || '').trim())
              .filter(Boolean)
          )
        );

        const newTask: TaskNode = {
          ...taskData,
          id,
          title: titleStr,
          name: titleStr,
          companyId,
          companyName: taskData.companyName || companyObj?.commercialName || companyObj?.name || '',
          projectName: taskData.projectName || projForCompany?.name || '',
          teamId: resolvedTeamIds[0] || undefined,
          teamIds: resolvedTeamIds,
          gerenteId: taskData.gerenteId || projForCompany?.gerenteId || undefined,
          supervisorId: taskData.supervisorId || projForCompany?.supervisorId || taskData.created_by || undefined,
          assigned_to: unifiedAssigneeId,
          assignedToId: unifiedAssigneeId,
          assignedToIds: resolvedAssignedIds,
          assignedUserIds: resolvedAssignedIds,
          assignedToEmail: resolvedEmail,
          assignedToName: resolvedName,
          leadUserId: taskData.leadUserId || unifiedAssigneeId || undefined,
          leadUserName: taskData.leadUserName || resolvedName || undefined,
          created_by: taskData.created_by || '',
          status: taskData.status || 'pending',
          created_at: taskData.created_at || nowIso,
          completed_at: taskData.completed_at ?? null,
          plannedHours: Number((plannedMin / 60).toFixed(4)),
          plannedMinutes: plannedMin,
          budgetedHours: taskData.budgetedHours ?? Number((plannedMin / 60).toFixed(4)),
          loggedMinutes: taskData.loggedMinutes ?? 0,
          isActive: true,
          isApplicable: taskData.isApplicable !== false,
        };

        set((state) => ({
          tasks: [...state.tasks, newTask],
        }));

        void saveTaskToFirestore({
          id,
          title: titleStr,
          description: newTask.description || '',
          companyId: newTask.companyId || '',
          companyName: newTask.companyName || '',
          projectId: newTask.projectId || '',
          projectName: newTask.projectName || '',
          teamId: newTask.teamId || '',
          teamIds: resolvedTeamIds,
          gerenteId: newTask.gerenteId || '',
          assignedTo: unifiedAssigneeId,
          assignedToId: unifiedAssigneeId,
          assignedToIds: resolvedAssignedIds,
          assignedUserIds: resolvedAssignedIds,
          leadUserId: newTask.leadUserId,
          leadUserName: newTask.leadUserName,
          assigned_to: unifiedAssigneeId,
          assignedToEmail: resolvedEmail,
          assignedToName: resolvedName,
          supervisorId: newTask.supervisorId || newTask.created_by || '',
          created_by: newTask.created_by || '',
          status: newTask.status || 'pending',
          priority: newTask.priority || 'medium',
          plannedMinutes: plannedMin,
          loggedMinutes: newTask.loggedMinutes ?? 0,
          dueDate: newTask.dueDate || '',
          locationMode: newTask.locationMode || 'office',
          locationAddress: newTask.locationAddress || '',
          locationRadiusMeters: newTask.locationRadiusMeters || 150,
          isBillable: newTask.isBillable !== false,
          isActive: true,
          isApplicable: newTask.isApplicable !== false,
          isExtraordinary: Boolean(newTask.isExtraordinary),
          extraordinaryCategory: newTask.extraordinaryCategory || '',
          rubro: newTask.rubro,
          rubroNumber: newTask.rubroNumber,
          cuentaContable: newTask.cuentaContable,
          procedimiento: newTask.procedimiento,
          papelTrabajo: newTask.papelTrabajo,
          fase: newTask.fase,
          perfilSugerido: newTask.perfilSugerido,
          activityNumber: newTask.activityNumber,
          budgetedHours: newTask.budgetedHours,
          reviewStatus: newTask.reviewStatus || 'pending',
          createdAt: nowIso,
        });

        if (notifyAssignee && unifiedAssigneeId) {
          useNotificationStore.getState().addNotification({
            recipient_id: unifiedAssigneeId,
            sender_id: newTask.created_by || 'demo_supervisor',
            type: 'task_assigned',
            title: 'Nueva Tarea Asignada',
            message: `Tu supervisor te ha asignado la tarea "${newTask.title}" en ${projForCompany?.name || 'Russell Bedford'}.`,
            taskId: id,
            taskTitle: newTask.title,
            projectName: projForCompany?.name,
            authorName: 'Supervisor',
          });
        }

        broadcastRayonerSync('TASK_ADDED', { taskId: id });
        return id;
      },

      addSubtask: (parentTaskId, name, plannedHours = 4) => {
        const parent = get().tasks.find((t) => t.id === parentTaskId);
        if (!parent) return '';

        const id = `sub-${Date.now()}`;
        const nowIso = new Date().toISOString();
        const newSubtask: TaskNode = {
          id,
          title: name,
          name,
          assigned_to: parent.assigned_to || '',
          created_by: parent.created_by || '',
          status: 'pending',
          created_at: nowIso,
          completed_at: null,
          projectId: parent.projectId,
          parentTaskId,
          plannedHours,
          priority: parent.priority,
          isBillable: parent.isBillable,
          isActive: true,
        };

        set((state) => ({ tasks: [...state.tasks, newSubtask] }));
        broadcastRayonerSync('SUBTASK_ADDED', { taskId: id });
        return id;
      },

      updateTask: (id, data) => {
        const stateSnapshot = get();
        const existing = stateSnapshot.tasks.find((t) => t.id === id);
        if (!existing) return;

        const nextTitle = data.title ?? data.name ?? existing.title ?? existing.name;
        const nextStatus = data.status ?? existing.status ?? 'pending';
        const nextCompletedAt =
          nextStatus === 'completed'
            ? existing.completed_at || new Date().toISOString()
            : data.status !== undefined
            ? null
            : existing.completed_at;
        const nextProjectId = data.projectId ?? existing.projectId;
        const projObj = stateSnapshot.projects.find((p) => p.id === nextProjectId);
        const nextCompanyId = data.companyId ?? projObj?.clientId ?? existing.companyId ?? '';
        const companyObj = stateSnapshot.clients.find((c) => c.id === nextCompanyId);
        const unifiedAssigneeId =
          data.assignedToId ?? data.assigned_to ?? existing.assignedToId ?? existing.assigned_to ?? '';
        const memberObj = stateSnapshot.teamMembers.find(
          (m) =>
            m.id === unifiedAssigneeId ||
            (data.assignedToEmail && m.email.toLowerCase() === data.assignedToEmail.toLowerCase())
        );
        const resolvedEmail = (
          data.assignedToEmail ??
          memberObj?.email ??
          existing.assignedToEmail ??
          ''
        )
          .trim()
          .toLowerCase();
        const resolvedName = (
          data.assignedToName ??
          memberObj?.name ??
          existing.assignedToName ??
          ''
        ).trim();
        const nextPlannedHours = data.plannedHours ?? existing.plannedHours ?? 0;
        const plannedMin =
          typeof data.plannedMinutes === 'number'
            ? Math.max(0, Math.round(data.plannedMinutes))
            : Math.max(0, Math.round(nextPlannedHours * 60));

        const mergedTask: TaskNode = {
          ...existing,
          ...data,
          title: nextTitle,
          name: nextTitle,
          projectId: nextProjectId,
          projectName: data.projectName ?? projObj?.name ?? existing.projectName ?? '',
          companyId: nextCompanyId,
          companyName:
            data.companyName ??
            companyObj?.commercialName ??
            companyObj?.name ??
            existing.companyName ??
            '',
          assigned_to: unifiedAssigneeId,
          assignedToId: unifiedAssigneeId,
          assignedToEmail: resolvedEmail,
          assignedToName: resolvedName,
          plannedHours: Number((plannedMin / 60).toFixed(4)),
          plannedMinutes: plannedMin,
          status: nextStatus,
          completed_at: nextCompletedAt,
        };

        set((state) => ({
          tasks: state.tasks.map((t) => (t.id === id ? mergedTask : t)),
        }));

        void saveTaskToFirestore({
          id: mergedTask.id,
          title: mergedTask.title || mergedTask.name,
          description: mergedTask.description || '',
          companyId: mergedTask.companyId || '',
          companyName: mergedTask.companyName || '',
          projectId: mergedTask.projectId || '',
          projectName: mergedTask.projectName || '',
          teamId: mergedTask.teamId || '',
          teamIds: mergedTask.teamIds || [],
          gerenteId: mergedTask.gerenteId || '',
          assignedTo: unifiedAssigneeId,
          assignedToId: unifiedAssigneeId,
          assignedToIds: mergedTask.assignedToIds || mergedTask.assignedUserIds || (unifiedAssigneeId ? [unifiedAssigneeId] : []),
          assignedUserIds: mergedTask.assignedUserIds || mergedTask.assignedToIds || (unifiedAssigneeId ? [unifiedAssigneeId] : []),
          leadUserId: mergedTask.leadUserId,
          leadUserName: mergedTask.leadUserName,
          assigned_to: unifiedAssigneeId,
          assignedToEmail: resolvedEmail,
          assignedToName: resolvedName,
          supervisorId: mergedTask.supervisorId || mergedTask.created_by || '',
          created_by: mergedTask.created_by || '',
          status: mergedTask.status || 'pending',
          priority: mergedTask.priority || 'medium',
          plannedMinutes: plannedMin,
          loggedMinutes: mergedTask.loggedMinutes ?? Math.round((stateSnapshot.taskActualHours[id] || 0) * 60),
          dueDate: mergedTask.dueDate || '',
          locationMode: mergedTask.locationMode || 'office',
          locationAddress: mergedTask.locationAddress || '',
          locationRadiusMeters: mergedTask.locationRadiusMeters || 150,
          isBillable: mergedTask.isBillable !== false,
          isActive: mergedTask.isActive !== false,
          isApplicable: mergedTask.isApplicable !== false,
          rubro: mergedTask.rubro,
          rubroNumber: mergedTask.rubroNumber,
          cuentaContable: mergedTask.cuentaContable,
          procedimiento: mergedTask.procedimiento,
          papelTrabajo: mergedTask.papelTrabajo,
          fase: mergedTask.fase,
          perfilSugerido: mergedTask.perfilSugerido,
          activityNumber: mergedTask.activityNumber,
          budgetedHours: mergedTask.budgetedHours,
          unbudgetedHours: mergedTask.unbudgetedHours,
          reviewStatus: mergedTask.reviewStatus,
          hoursByUser: mergedTask.hoursByUser,
          totalActualHours: mergedTask.totalActualHours,
          comments: mergedTask.comments,
          isManuallyModified: mergedTask.isManuallyModified,
          manualAdjustment: mergedTask.manualAdjustment,
          handoverHistory: mergedTask.handoverHistory,
          createdAt: mergedTask.created_at || new Date().toISOString(),
        });

        broadcastRayonerSync('TASK_UPDATED', { taskId: id });
      },

      addTaskNote: (
        taskId: string,
        note: {
          text: string;
          linkUrl?: string;
          authorId: string;
          authorName: string;
          authorRole?: string;
        }
      ) => {
        const noteId = `note-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
        const nowIso = new Date().toISOString();
        const newNote: TaskNote = {
          id: noteId,
          text: note.text.trim(),
          linkUrl: note.linkUrl?.trim() || undefined,
          authorId: note.authorId,
          authorName: note.authorName,
          authorRole: note.authorRole,
          createdAt: nowIso,
        };

        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  notes: [newNote, ...(t.notes || [])],
                }
              : t
          ),
        }));

        void addTaskNoteInFirestore(taskId, newNote);
        broadcastRayonerSync('TASK_NOTE_ADDED', { taskId, note: newNote });
      },

      toggleTaskActive: (id) => {
        set((state) => ({
          tasks: state.tasks.map((t) => (t.id === id ? { ...t, isActive: !t.isActive } : t)),
        }));
        broadcastRayonerSync('TASK_TOGGLED', { taskId: id });
      },

      deleteTask: (id) => {
        set((state) => ({
          tasks: state.tasks.filter((t) => t.id !== id && t.parentTaskId !== id),
          assignments: state.assignments.filter((a) => a.taskId !== id),
        }));
        void deleteTaskFromFirestore(id);
        broadcastRayonerSync('TASK_DELETED', { taskId: id });
      },

      copyTask: (taskId) => {
        const task = get().tasks.find((t) => t.id === taskId);
        if (task) {
          set({ clipboardTask: { ...task } });
        }
      },

      pasteTask: (targetProjectId, parentTaskId = null) => {
        const { clipboardTask } = get();
        if (!clipboardTask) return null;

        const id = `tsk-p-${Date.now()}`;
        const copyName = `${clipboardTask.name} (Copia)`;
        const clonedTask: TaskNode = {
          ...clipboardTask,
          id,
          title: copyName,
          name: copyName,
          projectId: targetProjectId,
          parentTaskId,
          created_at: new Date().toISOString(),
          completed_at: null,
          status: 'pending',
        };

        set((state) => ({ tasks: [...state.tasks, clonedTask] }));
        broadcastRayonerSync('TASK_PASTED', { taskId: id });
        return id;
      },

      setAssignmentsForTask: (taskId, newAssignments, supervisorId = 'admin-99', supervisorName = 'Supervisor') => {
        const primaryAssigneeId = newAssignments[0]?.userId;
        const currentTask = get().tasks.find((t) => t.id === taskId);
        const currentProject = get().projects.find((p) => p.id === currentTask?.projectId);

        set((state) => ({
          assignments: [
            ...state.assignments.filter((a) => a.taskId !== taskId),
            ...newAssignments,
          ],
          tasks: state.tasks.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  assigned_to: primaryAssigneeId || t.assigned_to,
                  created_by: t.created_by || supervisorId,
                }
              : t
          ),
        }));

        // Evento 1: Emitir notificación en tiempo real a cada empleado asignado
        newAssignments.forEach((asg) => {
          if (asg.userId) {
            useNotificationStore.getState().addNotification({
              recipient_id: asg.userId,
              sender_id: supervisorId,
              type: 'task_assigned',
              title: 'Nueva Tarea Asignada',
              message: `${supervisorName} te ha asignado la tarea "${currentTask?.title || currentTask?.name || 'Tarea'}" (${asg.allocatedHours}h) en ${currentProject?.name || 'Russell Bedford'}.`,
              taskId,
              taskTitle: currentTask?.title || currentTask?.name,
              projectName: currentProject?.name,
              authorName: supervisorName,
            });
          }
        });

        broadcastRayonerSync('ASSIGNMENTS_UPDATED', { taskId });
      },

      getTeamMembersBySupervisor: (supervisorId, role) => {
        const all = get().teamMembers;
        const normRole = (role || '').trim().toUpperCase();
        const operationalMembers = all.filter((m) => {
          const r = (m.role || '').trim().toUpperCase();
          return r !== 'TI' && r !== 'RH';
        });
        const collaboratorsOnly = operationalMembers.filter((m) => {
          const r = (m.role || '').trim().toUpperCase();
          return r === 'EMPLEADO' || r === 'COLABORADOR' || !r;
        });

        // TI, Socio y Gerente: acceso a los colaboradores de la línea operativa (y personal operativo)
        if (normRole === 'TI' || normRole === 'SOCIO' || normRole === 'GERENTE') {
          if (collaboratorsOnly.length > 0) {
            // Colaboradores primero, luego el resto de la línea operativa
            const rest = operationalMembers.filter(
              (m) => !collaboratorsOnly.some((c) => c.id === m.id)
            );
            return [...collaboratorsOnly, ...rest];
          }
          return operationalMembers.length > 0 ? operationalMembers : all;
        }

        // Supervisor: colaboradores vinculados a su equipo o supervisión
        if (normRole === 'SUPERVISOR') {
          const direct = collaboratorsOnly.filter(
            (m) =>
              m.supervisor_id === supervisorId ||
              m.supervisorId === supervisorId ||
              m.teamId === 'team-prueba-01' ||
              m.team === 'Equipo Prueba'
          );
          return direct.length > 0 ? direct : collaboratorsOnly;
        }

        // RH: miembros de los equipos de gestión
        if (normRole === 'RH') {
          return all.filter((m) => m.team === 'Equipo Prueba' || m.teamId === 'team-prueba-01');
        }
        return collaboratorsOnly;
      },

      toggleUserClientPermission: (userId, clientId) => {
        set((state) => ({
          teamMembers: state.teamMembers.map((m) => {
            if (m.id !== userId) return m;
            const hasPermission = m.allowedClientIds.includes(clientId);
            const updatedClients = hasPermission
              ? m.allowedClientIds.filter((id) => id !== clientId)
              : [...m.allowedClientIds, clientId];
            return { ...m, allowedClientIds: updatedClients };
          }),
        }));
        broadcastRayonerSync('PERMISSIONS_UPDATED', { userId });
      },

      updateUserClients: (userId, clientIds) => {
        set((state) => ({
          teamMembers: state.teamMembers.map((m) =>
            m.id === userId ? { ...m, allowedClientIds: clientIds } : m
          ),
        }));
        broadcastRayonerSync('PERMISSIONS_UPDATED', { userId });
      },

      startWorkerTimer: (workerData) => {
        const startedAt = workerData.startedAt || workerData.startedAtMs || Date.now();
        const accumulatedSeconds = workerData.accumulatedSeconds || 0;
        const workerWithDefaults: ActiveWorker = {
          ...workerData,
          startedAt,
          startedAtMs: typeof startedAt === 'number' ? startedAt : new Date(startedAt).getTime(),
          accumulatedSeconds,
          isRunning: true,
        };

        set((state) => ({
          activeWorkers: [
            ...state.activeWorkers.filter((w) => w.userId !== workerData.userId),
            workerWithDefaults,
          ],
        }));
        broadcastRayonerSync('TIMER_STARTED', workerWithDefaults);

        // Persistir en Firestore en la colección active_timers/{userId}
        if (isFirebaseConfigured() && db) {
          const timerRef = doc(db, 'active_timers', workerData.userId);
          setDoc(
            timerRef,
            {
              userId: workerData.userId,
              userName: workerData.userName,
              taskId: workerData.taskId,
              taskName: workerData.taskName,
              projectName: workerData.projectName,
              clientName: workerData.clientName,
              startedAt: typeof startedAt === 'number' ? startedAt : new Date(startedAt).toISOString(),
              accumulatedSeconds,
              isRunning: true,
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          )
            .then(() => trackFirestoreWrite(1))
            .catch(console.warn);
        }
      },

      stopWorkerTimer: (userId) => {
        set((state) => ({
          activeWorkers: state.activeWorkers.filter((w) => w.userId !== userId),
        }));
        broadcastRayonerSync('TIMER_STOPPED', { userId });

        // Eliminar registro en `active_timers/{userId}` en Firestore (con fallback a isRunning: false)
        if (isFirebaseConfigured() && db && userId) {
          const timerRef = doc(db, 'active_timers', userId);
          deleteDoc(timerRef)
            .then(() => trackFirestoreDelete(1))
            .catch(() => {
              setDoc(
                timerRef,
                {
                  isRunning: false,
                  updatedAt: new Date().toISOString(),
                },
                { merge: true }
              )
                .then(() => trackFirestoreWrite(1))
                .catch(console.warn);
            });
        }
      },

      recordDayAllocations: (userId, allocations) => {
        set((state) => {
          const updatedTaskActual = { ...state.taskActualHours };
          const updatedUserTaskActual = { ...state.userTaskActualHours };
          let totalAddedMinutes = 0;

          allocations.forEach(({ taskId, hours }) => {
            if (hours > 0) {
              updatedTaskActual[taskId] = Number(((updatedTaskActual[taskId] || 0) + hours).toFixed(2));
              const userKey = `${taskId}_${userId}`;
              updatedUserTaskActual[userKey] = Number(((updatedUserTaskActual[userKey] || 0) + hours).toFixed(2));
              totalAddedMinutes += Math.round(hours * 60);
            }
          });

          const updatedTeamMembers = state.teamMembers.map((m) => {
            if (m.id === userId) {
              return {
                ...m,
                workedMinutesToday: (m.workedMinutesToday || 0) + totalAddedMinutes,
              };
            }
            return m;
          });

          return {
            taskActualHours: updatedTaskActual,
            userTaskActualHours: updatedUserTaskActual,
            teamMembers: updatedTeamMembers,
            activeWorkers: state.activeWorkers.filter((w) => w.userId !== userId),
          };
        });
        broadcastRayonerSync('DAY_ALLOCATIONS_RECORDED', { userId });
      },

      createAndAssignTask: (
        projectId,
        taskName,
        plannedHours,
        userId,
        userName,
        supervisorId = 'demo_supervisor',
        supervisorName = 'Supervisor Prueba'
      ) => {
        const id = `tsk-${Date.now()}`;
        const nowIso = new Date().toISOString();
        const stateSnap = get();
        const projObj = stateSnap.projects.find((p) => p.id === projectId);
        const companyObj = stateSnap.clients.find((c) => c.id === projObj?.clientId);
        const memberObj = stateSnap.teamMembers.find((m) => m.id === userId);
        const plannedMin = Math.max(0, Math.round((plannedHours || 0) * 60));

        const newTask: TaskNode = {
          id,
          title: taskName,
          name: taskName,
          companyId: projObj?.clientId || '',
          companyName: companyObj?.commercialName || companyObj?.name || '',
          projectName: projObj?.name || '',
          assigned_to: userId,
          assignedToId: userId,
          assignedToEmail: (memberObj?.email || '').toLowerCase(),
          assignedToName: userName || memberObj?.name || '',
          created_by: supervisorId,
          status: 'pending',
          created_at: nowIso,
          completed_at: null,
          projectId,
          parentTaskId: null,
          plannedHours,
          plannedMinutes: plannedMin,
          loggedMinutes: 0,
          priority: 'medium',
          isBillable: true,
          isActive: true,
        };

        const newAssignment: TaskAssignment = {
          id: `asg-${Date.now()}`,
          taskId: id,
          userId,
          userName,
          userRoleTitle: 'Colaborador Operativo',
          allocatedHours: plannedHours,
          blockOnLimit: true,
        };

        set((state) => ({
          tasks: [...state.tasks, newTask],
          assignments: [...state.assignments, newAssignment],
        }));

        void saveTaskToFirestore({
          id,
          title: taskName,
          companyId: newTask.companyId || '',
          companyName: newTask.companyName || '',
          projectId,
          projectName: newTask.projectName || '',
          assignedTo: userId,
          assignedToId: userId,
          assigned_to: userId,
          assignedToEmail: newTask.assignedToEmail || '',
          assignedToName: newTask.assignedToName || '',
          supervisorId,
          created_by: supervisorId,
          status: 'pending',
          priority: 'medium',
          plannedMinutes: plannedMin,
          loggedMinutes: 0,
          createdAt: nowIso,
        });

        // Evento 1: Notificación de Asignación (Supervisor -> Empleado)
        useNotificationStore.getState().addNotification({
          recipient_id: userId,
          sender_id: supervisorId,
          type: 'task_assigned',
          title: 'Nueva Tarea Asignada',
          message: `El supervisor ${supervisorName} te ha asignado la tarea "${taskName}".`,
          taskId: id,
          taskTitle: taskName,
          authorName: supervisorName,
        });

        broadcastRayonerSync('TASK_CREATED_AND_ASSIGNED', { taskId: id, assigned_to: userId });
        return id;
      },

      moveTaskStatus: (taskId, newStatus, actorUserId, actorName) => {
        const currentTask = get().tasks.find((t) => t.id === taskId);
        const nowIso = new Date().toISOString();
        const normalizedStatus: TaskStatusType =
          newStatus === 'progress' ? 'in_progress' : newStatus;

        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  status: normalizedStatus,
                  completed_at: normalizedStatus === 'completed' ? nowIso : null,
                }
              : t
          ),
        }));

        void updateTaskProgressInFirestore(taskId, {
          status: normalizedStatus,
          completedAt: normalizedStatus === 'completed' ? nowIso : null,
        });

        // Si el cambio es a completed, disparar Evento 2 (Empleado -> Supervisor)
        if (normalizedStatus === 'completed' && currentTask) {
          const currentProject = get().projects.find((p) => p.id === currentTask.projectId);
          useNotificationStore.getState().addNotification({
            recipient_id: currentTask.created_by || 'demo_supervisor',
            sender_id: actorUserId || currentTask.assigned_to || '',
            type: 'task_completed',
            title: 'Tarea Completada por Colaborador',
            message: `${actorName || 'El colaborador'} ha marcado como completada la tarea "${currentTask.title || currentTask.name}" en ${currentProject?.name || 'Russell Bedford'}.`,
            taskId,
            taskTitle: currentTask.title || currentTask.name,
            projectName: currentProject?.name,
            authorName: actorName || 'Colaborador',
          });
        }

        broadcastRayonerSync('TASK_STATUS_CHANGED', { taskId, status: normalizedStatus });
      },

      updateTaskActualHours: (taskId, userId, hours) => {
        let updatedTaskMinutes = 0;
        set((state) => {
          const userKey = `${taskId}_${userId}`;
          const prevUserHours = state.userTaskActualHours[userKey] || 0;
          const diff = hours - prevUserHours;
          const currentTotalTask = state.taskActualHours[taskId] || 0;
          const nextTaskHours = Math.max(0, Number((currentTotalTask + diff).toFixed(4)));
          updatedTaskMinutes = Math.round(nextTaskHours * 60);

          return {
            taskActualHours: {
              ...state.taskActualHours,
              [taskId]: nextTaskHours,
            },
            userTaskActualHours: {
              ...state.userTaskActualHours,
              [userKey]: Math.max(0, Number(hours.toFixed(4))),
            },
            tasks: state.tasks.map((t) =>
              t.id === taskId ? { ...t, loggedMinutes: updatedTaskMinutes } : t
            ),
          };
        });
        void updateTaskProgressInFirestore(taskId, {
          loggedMinutes: updatedTaskMinutes,
        });
        broadcastRayonerSync('TASK_HOURS_UPDATED', { taskId, userId, hours });
      },

      adjustTaskTimeManually: async (taskId, adjustedMinutes, reason, actor) => {
        const task = get().tasks.find((t) => t.id === taskId);
        if (!task) return false;

        const currentMins = task.loggedMinutes !== undefined
          ? task.loggedMinutes
          : Math.round((get().taskActualHours[taskId] || task.plannedHours || 0) * 60);

        const res = await adjustTaskTimeInFirestore(
          taskId,
          currentMins,
          adjustedMinutes,
          reason,
          actor,
          {
            title: task.name || task.title,
            projectId: task.projectId,
            projectName: task.projectName,
            companyId: task.companyId,
            companyName: task.companyName,
          }
        );

        if (res.success && res.adjustment) {
          const totalHours = Number((adjustedMinutes / 60).toFixed(2));
          const modifiedByUid = actor.id;

          set((state) => ({
            tasks: state.tasks.map((t) => {
              if (t.id !== taskId) return t;
              const updatedHoursByUser = { ...(t.hoursByUser || {}) };
              if (modifiedByUid) {
                updatedHoursByUser[modifiedByUid] = totalHours;
              }
              return {
                ...t,
                loggedMinutes: adjustedMinutes,
                totalActualHours: totalHours,
                hoursByUser: updatedHoursByUser,
                isManuallyModified: true,
                manualAdjustment: res.adjustment,
              };
            }),
            taskActualHours: {
              ...state.taskActualHours,
              [taskId]: totalHours,
            },
            userTaskActualHours: {
              ...state.userTaskActualHours,
              [taskId]: totalHours,
            },
          }));

          broadcastRayonerSync('TASK_UPDATED', { taskId });
          return true;
        }
        return false;
      },

      finalizeTaskWithHours: (taskId, userId, finalHours, userName) => {
        const currentTask = get().tasks.find((t) => t.id === taskId);
        const currentProject = get().projects.find((p) => p.id === currentTask?.projectId);
        const memberName =
          userName ||
          get().teamMembers.find((m) => m.id === userId)?.name ||
          'Colaborador';
        const nowIso = new Date().toISOString();

        set((state) => {
          const updatedTasks = state.tasks.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  status: 'completed' as const,
                  completed_at: nowIso,
                }
              : t
          );

          if (finalHours !== undefined) {
            const userKey = `${taskId}_${userId}`;
            const prevUserHours = state.userTaskActualHours[userKey] || 0;
            const diff = finalHours - prevUserHours;
            const currentTotalTask = state.taskActualHours[taskId] || 0;

            return {
              tasks: updatedTasks,
              taskActualHours: {
                ...state.taskActualHours,
                [taskId]: Math.max(0, Number((currentTotalTask + diff).toFixed(2))),
              },
              userTaskActualHours: {
                ...state.userTaskActualHours,
                [userKey]: Math.max(0, Number(finalHours.toFixed(2))),
              },
              activeWorkers: state.activeWorkers.filter(
                (w) => !(w.userId === userId && w.taskId === taskId)
              ),
            };
          }

          return {
            tasks: updatedTasks,
            activeWorkers: state.activeWorkers.filter(
              (w) => !(w.userId === userId && w.taskId === taskId)
            ),
          };
        });

        const updatedLoggedMinutes =
          finalHours !== undefined
            ? Math.max(0, Math.round((get().taskActualHours[taskId] || finalHours) * 60))
            : undefined;

        void updateTaskProgressInFirestore(taskId, {
          status: 'completed',
          completedAt: nowIso,
          ...(updatedLoggedMinutes !== undefined ? { loggedMinutes: updatedLoggedMinutes } : {}),
        });

        // Evento 2: Finalización de tarea (Empleado -> Supervisor created_by)
        useNotificationStore.getState().addNotification({
          recipient_id: currentTask?.created_by || 'admin-99',
          sender_id: userId,
          type: 'task_completed',
          title: 'Tarea Finalizada por Empleado',
          message: `${memberName} finalizó la tarea "${currentTask?.title || currentTask?.name || 'Tarea'}" en ${currentProject?.name || 'Russell Bedford'}${finalHours !== undefined ? ` con ${finalHours}h imputadas` : ''}.`,
          taskId,
          taskTitle: currentTask?.title || currentTask?.name,
          projectName: currentProject?.name,
          authorName: memberName,
        });

        broadcastRayonerSync('TASK_COMPLETED', {
          taskId,
          completedBy: userId,
          createdBy: currentTask?.created_by || 'admin-99',
        });
      },

      requestTaskRevision: (taskId, note, supervisorId = 'admin-99', supervisorName = 'Supervisor Prueba') => {
        const currentTask = get().tasks.find((t) => t.id === taskId);

        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  status: 'review' as const,
                  completed_at: null,
                  supervisorReviewNote:
                    note || 'Favor de volver a revisar los entregables de esta tarea.',
                }
              : t
          ),
        }));

        useNotificationStore.getState().addNotification({
          recipient_id: currentTask?.assigned_to || '',
          sender_id: supervisorId,
          type: 'task_review',
          title: 'Tarea en Revisión - Observación de Supervisor',
          message: `El Supervisor retornó a revisión la tarea "${currentTask?.title || currentTask?.name || 'Tarea'}": "${note || 'Favor de volver a revisar los cálculos y entregables correspondientes.'}"`,
          taskId,
          taskTitle: currentTask?.title || currentTask?.name,
          authorName: supervisorName,
        });

        broadcastRayonerSync('TASK_REVISION_REQUESTED', { taskId });
      },

      approveTaskRevision: (taskId, supervisorId = 'admin-99', supervisorName = 'Supervisor Prueba') => {
        const currentTask = get().tasks.find((t) => t.id === taskId);
        const nowIso = new Date().toISOString();

        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  status: 'completed' as const,
                  completed_at: nowIso,
                  supervisorReviewNote: undefined,
                }
              : t
          ),
        }));

        useNotificationStore.getState().addNotification({
          recipient_id: currentTask?.assigned_to || '',
          sender_id: supervisorId,
          type: 'task_completed',
          title: 'Tarea Aprobada por Supervisor',
          message: `El Supervisor aprobó definitivamente la tarea "${currentTask?.title || currentTask?.name || 'Tarea'}". Quedó marcada como Finalizada.`,
          taskId,
          taskTitle: currentTask?.title || currentTask?.name,
          authorName: supervisorName,
        });

        broadcastRayonerSync('TASK_REVISION_APPROVED', { taskId });
      },

      addExtraordinaryTask: (taskData) => {
        const newTaskId = `tsk-extra-${Date.now()}`;
        const nowIso = new Date().toISOString();
        const supervisorId = taskData.supervisorId || 'demo_supervisor';
        const memberObj = get().teamMembers.find((m) => m.id === taskData.userId);
        const resolvedEmail = (memberObj?.email || '').trim().toLowerCase();
        const plannedMin = Math.max(15, Math.round((taskData.plannedHours || 1) * 60));

        const newTask: TaskNode = {
          id: newTaskId,
          title: taskData.name,
          name: taskData.name,
          assigned_to: taskData.userId,
          assignedToId: taskData.userId,
          assignedToEmail: resolvedEmail,
          assignedToName: taskData.userName || memberObj?.name || 'Colaborador',
          created_by: supervisorId,
          status: 'pending',
          created_at: nowIso,
          completed_at: null,
          projectId: 'prj-extraordinario',
          parentTaskId: null,
          description:
            taskData.description || 'Tarea extraordinaria no asociada a ninguna empresa asignada.',
          plannedHours: Number((plannedMin / 60).toFixed(4)),
          plannedMinutes: plannedMin,
          loggedMinutes: 0,
          priority: 'medium',
          isBillable: false,
          isActive: true,
          dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
          isExtraordinary: true,
          extraordinaryCategory: taskData.category || 'Tarea Extraordinaria',
        };

        const newAssignment: TaskAssignment = {
          id: `asg-extra-${Date.now()}`,
          taskId: newTaskId,
          userId: taskData.userId,
          userName: taskData.userName,
          userRoleTitle: 'Colaborador',
          allocatedHours: newTask.plannedHours,
          blockOnLimit: false,
        };

        set((state) => ({
          tasks: [newTask, ...state.tasks],
          assignments: [...state.assignments, newAssignment],
        }));

        // Persistir tarea extraordinaria en colección `tasks` de Firestore (identificadores unificados y minutos enteros)
        void saveTaskToFirestore({
          id: newTaskId,
          title: taskData.name,
          description: newTask.description || '',
          companyId: '',
          companyName: 'Extraordinaria',
          projectId: 'prj-extraordinario',
          projectName: 'Tareas Extraordinarias',
          assignedTo: taskData.userId,
          assignedToId: taskData.userId,
          assigned_to: taskData.userId,
          assignedToEmail: resolvedEmail,
          assignedToName: newTask.assignedToName || '',
          supervisorId,
          created_by: supervisorId,
          status: 'pending',
          priority: 'medium',
          plannedMinutes: plannedMin,
          loggedMinutes: 0,
          isExtraordinary: true,
          extraordinaryCategory: newTask.extraordinaryCategory || 'Tarea Extraordinaria',
          createdAt: nowIso,
        });

        useNotificationStore.getState().addNotification({
          recipient_id: supervisorId,
          sender_id: taskData.userId,
          type: 'new_task',
          title: 'Nueva Tarea Extraordinaria Registrada',
          message: `${taskData.userName || 'Colaborador'} registró la tarea extraordinaria "${taskData.name}" (${taskData.plannedHours || 5}h - ${taskData.category || 'General'}).`,
          taskId: newTaskId,
          taskTitle: taskData.name,
          projectName: 'Tareas Extraordinarias',
          authorName: taskData.userName || 'Colaborador',
        });

        broadcastRayonerSync('EXTRAORDINARY_TASK_ADDED', { taskId: newTaskId });
        return newTaskId;
      },

      validateMasterCorporateKey: (inputKey) => {
        const normalized = inputKey.trim().toUpperCase();
        if (!normalized) return false;
        const keys = get().corporateMasterKeys || [
          'RB-SOCIO-2026',
          'SUPERVISOR2026',
          'RB2026',
          'RB-MASTER-2026',
        ];
        return keys.some((k) => k.toUpperCase() === normalized);
      },

      addMasterCorporateKey: (newKey) => {
        const clean = newKey.trim().toUpperCase();
        if (!clean) return;
        set((state) => ({
          corporateMasterKeys: [
            ...(state.corporateMasterKeys || [
              'RB-SOCIO-2026',
              'SUPERVISOR2026',
              'RB2026',
              'RB-MASTER-2026',
            ]),
            clean,
          ],
        }));
      },

      getSupervisorCode: (supervisorId) => {
        const codes = get().supervisorInviteCodes || {};
        if (codes[supervisorId]) return codes[supervisorId];
        return 'SUP-RB-9901';
      },

      setSupervisorCode: (supervisorId, newCode) => {
        set((state) => ({
          supervisorInviteCodes: {
            ...state.supervisorInviteCodes,
            [supervisorId]: newCode.trim().toUpperCase(),
          },
        }));
      },

      validateSupervisorCode: (inputCode) => {
        const normalized = inputCode.trim().toUpperCase();
        if (!normalized) return null;

        const codes = get().supervisorInviteCodes || {};
        const meta = get().supervisorsMetadata || {};

        for (const [supId, code] of Object.entries(codes)) {
          if (code.toUpperCase() === normalized) {
            if (meta[supId]) {
              return {
                supervisorId: supId,
                supervisorName: meta[supId].name,
                supervisorTitle: meta[supId].title,
              };
            }
            return {
              supervisorId: supId,
              supervisorName: 'Supervisor Prueba',
              supervisorTitle: 'Socio / Supervisor Líder (Prueba)',
            };
          }
        }

        if (
          normalized === 'SUP-RB-9901' ||
          normalized === 'RB-SUPERVISOR-2026' ||
          normalized === 'RB2026'
        ) {
          return {
            supervisorId: 'admin-99',
            supervisorName: 'Supervisor Prueba',
            supervisorTitle: 'Socio / Supervisor Líder (Prueba)',
          };
        }

        return null;
      },

      registerSupervisorProfile: (supervisor) => {
        set((state) => {
          const existsInTeam = state.teamMembers.some((m) => m.id === supervisor.id);
          const newSupervisorMember: TeamMember = {
            id: supervisor.id,
            name: supervisor.name,
            email: supervisor.email || `${supervisor.name.toLowerCase().replace(/\s+/g, '.')}@russellbedford.mx`,
            role: 'Supervisor',
            roleTitle: supervisor.title,
            team: 'Dirección y Supervisión',
            status: 'active',
            workedMinutesToday: 0,
            entryTime: '09:00',
            isLate: false,
            minutesLate: 0,
            allowedClientIds: state.clients.map((c) => c.id),
            created_by_ti_id: supervisor.created_by_ti_id || 'ti-root-01',
            assigned_team_members: [],
          };

          return {
            supervisorInviteCodes: {
              ...state.supervisorInviteCodes,
              [supervisor.id]: supervisor.code.trim().toUpperCase(),
            },
            supervisorsMetadata: {
              ...(state.supervisorsMetadata || {}),
              [supervisor.id]: {
                name: supervisor.name,
                title: supervisor.title,
                created_by_ti_id: supervisor.created_by_ti_id || 'ti-root-01',
              },
            },
            teamMembers: existsInTeam
              ? state.teamMembers.map((m) =>
                  m.id === supervisor.id
                    ? {
                        ...m,
                        name: supervisor.name,
                        role: 'Supervisor',
                        roleTitle: supervisor.title,
                        created_by_ti_id: supervisor.created_by_ti_id || 'ti-root-01',
                      }
                    : m
                )
              : [...state.teamMembers, newSupervisorMember],
          };
        });
        broadcastRayonerSync('SUPERVISOR_REGISTERED', { id: supervisor.id });
      },

      registerCollaborator: (member) => {
        set((state) => {
          const supId = member.supervisorId || 'admin-99';
          const exists = state.teamMembers.some(
            (m) => m.id === member.id || m.email.toLowerCase() === member.email.toLowerCase()
          );

          let updatedMembers: TeamMember[];

          if (exists) {
            updatedMembers = state.teamMembers.map((m) =>
              m.id === member.id || m.email.toLowerCase() === member.email.toLowerCase()
                ? {
                    ...m,
                    name: member.name,
                    email: member.email,
                    team: member.team || m.team,
                    role: member.role || 'Empleado',
                    supervisor_id: supId,
                    supervisorId: supId,
                  }
                : m
            );
          } else {
            const newMember: TeamMember = {
              id: member.id,
              name: member.name,
              email: member.email,
              role: member.role || 'Empleado',
              roleTitle: member.roleTitle || 'Empleado Operativo',
              team: member.team || 'Sin equipo asignado',
              status: 'active',
              workedMinutesToday: 0,
              entryTime: '09:00',
              isLate: false,
              minutesLate: 0,
              allowedClientIds: [],
              supervisor_id: supId,
              supervisorId: supId,
            };
            updatedMembers = [...state.teamMembers, newMember];
          }

          // Vincular en assigned_team_members del supervisor correspondiente
          updatedMembers = updatedMembers.map((m) => {
            if (m.id === supId && m.role === 'Supervisor') {
              const currentList = m.assigned_team_members || [];
              if (!currentList.includes(member.id)) {
                return {
                  ...m,
                  assigned_team_members: [...currentList, member.id],
                };
              }
            }
            return m;
          });

          return {
            teamMembers: updatedMembers,
          };
        });
        broadcastRayonerSync('COLLABORATOR_REGISTERED', { id: member.id });
      },
    }),
    {
      name: 'rayoner-supervisor-storage-v3',
      // Jamás persistir activeWorkers en localStorage: es estado efímero 100% Real-Time de Firestore `active_timers`
      partialize: (state) => ({
        groups: state.groups,
        clients: state.clients,
        projects: state.projects,
        tasks: state.tasks,
        assignments: state.assignments,
        geofences: state.geofences,
        taskActualHours: state.taskActualHours,
        userTaskActualHours: state.userTaskActualHours,
        teamMembers: state.teamMembers,
        supervisorInviteCodes: state.supervisorInviteCodes,
        supervisorsMetadata: state.supervisorsMetadata,
        corporateMasterKeys: state.corporateMasterKeys,
      }),
    }
  )
);

// Suscripción en tiempo real entre pestañas para reflejar cambios en tareas/estados sin recargar la página
if (typeof window !== 'undefined') {
  rayonerRealtimeChannel?.addEventListener('message', () => {
    useRayonerStore.persist.rehydrate();
  });

  window.addEventListener('storage', (e) => {
    if (e.key === 'rayoner-supervisor-storage-v3') {
      useRayonerStore.persist.rehydrate();
    }
  });
}
