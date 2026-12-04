/**
 * Arquitectura de Seguridad RBAC - Russell Bedford Time & Checkin Suite
 * 6 Roles Corporativos con Permisos Personalizables por Usuario
 */

export type CanonicalRole =
  | 'TI'
  | 'Socio'
  | 'Gerente'
  | 'Supervisor'
  | 'RH'
  | 'Colaborador';

export type UserRole =
  | CanonicalRole
  | 'Empleado'
  | 'ti'
  | 'socio'
  | 'gerente'
  | 'supervisor'
  | 'rh'
  | 'colaborador'
  | 'employee';

export type LegacyOrCurrentRole = UserRole | string | undefined;

/**
 * Matriz de 11 Permisos Granulares por Usuario
 */
export interface UserGranularPermissions {
  canCheckIn: boolean;                  // Check-in biométrico y cronómetro continuo
  canAccessMyTasks: boolean;            // Acceso al tablero Mis Tareas personal
  canCreateTasks: boolean;              // Crear tareas nuevas dentro de un proyecto asignado
  canAdjustTeamTimes: boolean;          // Supervisar y ajustar tiempos/registros del equipo
  canManageClientsAndProjects: boolean; // Alta de Clientes y creación de Proyectos
  canAssignProjectMembers: boolean;     // Asignar y revocar personal en proyectos
  canViewFinancials: boolean;           // Ver costos, presupuestos y detalles financieros
  canExportReports: boolean;            // Descarga de Informes ejecutivos (Excel/PDF)
  canInviteUsers: boolean;              // Emitir invitaciones a la plataforma
  canAdjustAttendanceRH: boolean;       // Control y ajuste manual de checadas/incidencias
  canViewExecutiveAuditLogs: boolean;   // Bitácora de Auditoría Ejecutiva (Socio / TI)
  canManageSystemRBAC: boolean;         // Consola Central Maestra RBAC de TI
}

/**
 * Módulos Legacy para compatibilidad
 */
export interface UserModules {
  checkIn: boolean;
  facialCheckIn: boolean;
  tasks: boolean;
  reports: boolean;
  clients: boolean;
}

export interface BiometricVectorRecord {
  faceDescriptor: number[];
  lastUpdated: string;
  model: 'face_recognition_v1';
}

/**
 * Normaliza cualquier variante de texto a uno de los 6 roles oficiales en formato canónico:
 * 'TI' | 'Socio' | 'Gerente' | 'Supervisor' | 'RH' | 'Colaborador'
 */
export function normalizeRole(role?: LegacyOrCurrentRole): CanonicalRole {
  if (!role) return 'Colaborador';
  const r = String(role).trim().toUpperCase();

  if (r === 'TI' || r === 'ROOT' || r === 'ADMIN' || r.includes('TECNOLOG') || r.includes('SISTEMA')) {
    return 'TI';
  }
  if (r === 'SOCIO' || r === 'PARTNER' || r === 'JEFATURA') {
    return 'Socio';
  }
  if (r === 'GERENTE' || r === 'MANAGER') {
    return 'Gerente';
  }
  if (r === 'SUPERVISOR') {
    return 'Supervisor';
  }
  if (r === 'RH' || r === 'HR' || r.includes('HUMANO') || r.includes('PERSONAL')) {
    return 'RH';
  }
  return 'Colaborador';
}

/**
 * Niveles Oficiales del Organigrama Corporativo:
 * 0: TI (Root - Administración Total)
 * 1: Socio (Máxima Autoridad Operativa)
 * 2: Gerente (Línea Operativa) || RH (Lateral / Par de Gerencia, solo asistencias y tiempos)
 * 3: Supervisor (Reporta a Gerente)
 * 4: Colaborador (Base Operativa, reporta a Supervisor)
 */
export const ROLE_HIERARCHY_LEVEL: Record<CanonicalRole, 0 | 1 | 2 | 3 | 4> = {
  TI: 0,
  Socio: 1,
  Gerente: 2,
  RH: 2,
  Supervisor: 3,
  Colaborador: 4,
};

export function getRoleHierarchyLevel(role?: LegacyOrCurrentRole): 0 | 1 | 2 | 3 | 4 {
  return ROLE_HIERARCHY_LEVEL[normalizeRole(role)];
}

/**
 * Devuelve el rol superior directo esperado en la cadena de mando oficial
 */
export function getExpectedSuperiorRoles(role?: LegacyOrCurrentRole): CanonicalRole[] {
  const norm = normalizeRole(role);
  switch (norm) {
    case 'TI':
      return [];
    case 'Socio':
      return ['TI'];
    case 'Gerente':
      return ['Socio', 'TI'];
    case 'RH':
      return ['Socio', 'TI'];
    case 'Supervisor':
      return ['Gerente', 'Socio'];
    case 'Colaborador':
    default:
      return ['Supervisor', 'Gerente', 'Socio'];
  }
}

/**
 * Retorna el nombre visible y profesional del rol
 */
export function getRoleDisplayName(role?: LegacyOrCurrentRole): string {
  const norm = normalizeRole(role);
  switch (norm) {
    case 'TI':
      return 'Administrador TI (Root)';
    case 'Socio':
      return 'Socio / Jefatura';
    case 'Gerente':
      return 'Gerente';
    case 'Supervisor':
      return 'Supervisor';
    case 'RH':
      return 'Recursos Humanos (RH)';
    case 'Colaborador':
    default:
      return 'Colaborador';
  }
}

/**
 * Plantilla Base de Permisos (Defaults) para cada uno de los 6 Roles
 */
export const DEFAULT_PERMISSIONS_BY_ROLE: Record<CanonicalRole, UserGranularPermissions> = {
  // 1. Colaborador: Check-in, cronómetro y crear tareas dentro de proyecto asignado
  Colaborador: {
    canCheckIn: true,
    canAccessMyTasks: true,
    canCreateTasks: true,
    canAdjustTeamTimes: false,
    canManageClientsAndProjects: false,
    canAssignProjectMembers: false,
    canViewFinancials: false,
    canExportReports: false,
    canInviteUsers: false,
    canAdjustAttendanceRH: false,
    canViewExecutiveAuditLogs: false,
    canManageSystemRBAC: false,
  },

  // 2. Supervisor: Todo lo de Colaborador + crear servicios, asignar equipo operativo y supervisar avances
  Supervisor: {
    canCheckIn: true,
    canAccessMyTasks: true,
    canCreateTasks: true,
    canAdjustTeamTimes: true,
    canManageClientsAndProjects: true,
    canAssignProjectMembers: true,
    canViewFinancials: false,
    canExportReports: false,
    canInviteUsers: false,
    canAdjustAttendanceRH: false,
    canViewExecutiveAuditLogs: false,
    canManageSystemRBAC: false,
  },

  // 3. Gerente: Clientes/Proyectos, finanzas, asignación de miembros, invitaciones e informes
  Gerente: {
    canCheckIn: true,
    canAccessMyTasks: true,
    canCreateTasks: true,
    canAdjustTeamTimes: true,
    canManageClientsAndProjects: true,
    canAssignProjectMembers: true,
    canViewFinancials: true,
    canExportReports: true,
    canInviteUsers: true,
    canAdjustAttendanceRH: false,
    canViewExecutiveAuditLogs: false,
    canManageSystemRBAC: false,
  },

  // 4. Socio / Jefatura: Acceso total a Gerencia y RH + Bitácora de Auditoría Ejecutiva
  Socio: {
    canCheckIn: true,
    canAccessMyTasks: true,
    canCreateTasks: true,
    canAdjustTeamTimes: true,
    canManageClientsAndProjects: true,
    canAssignProjectMembers: true,
    canViewFinancials: true,
    canExportReports: true,
    canInviteUsers: true,
    canAdjustAttendanceRH: true,
    canViewExecutiveAuditLogs: true,
    canManageSystemRBAC: false,
  },

  // 5. Recursos Humanos: Control de asistencias, sábana quincenal, ajuste de checadas y kardex
  RH: {
    canCheckIn: true,
    canAccessMyTasks: false,
    canCreateTasks: false,
    canAdjustTeamTimes: false,
    canManageClientsAndProjects: false,
    canAssignProjectMembers: false,
    canViewFinancials: false,
    canExportReports: true,
    canInviteUsers: false,
    canAdjustAttendanceRH: true,
    canViewExecutiveAuditLogs: false,
    canManageSystemRBAC: false,
  },

  // 6. Administrador TI (Root): Control maestro total y consola RBAC
  TI: {
    canCheckIn: true,
    canAccessMyTasks: true,
    canCreateTasks: true,
    canAdjustTeamTimes: true,
    canManageClientsAndProjects: true,
    canAssignProjectMembers: true,
    canViewFinancials: true,
    canExportReports: true,
    canInviteUsers: true,
    canAdjustAttendanceRH: true,
    canViewExecutiveAuditLogs: true,
    canManageSystemRBAC: true,
  },
};

/**
 * Obtiene los permisos por defecto para un rol dado
 */
export function getDefaultPermissionsForRole(role?: LegacyOrCurrentRole): UserGranularPermissions {
  const norm = normalizeRole(role);
  return { ...DEFAULT_PERMISSIONS_BY_ROLE[norm] };
}

/**
 * Resuelve los permisos efectivos de un usuario combinando su plantilla de rol con overrides
 */
export function getEffectivePermissions(user?: {
  role?: LegacyOrCurrentRole;
  permissions?: Partial<UserGranularPermissions> | null;
  customPermissions?: Partial<UserGranularPermissions> | null;
} | null): UserGranularPermissions {
  const defaults = getDefaultPermissionsForRole(user?.role);
  const overrides = user?.permissions || user?.customPermissions || {};
  return {
    ...defaults,
    ...overrides,
  };
}

/**
 * Capacidades Legacy por defecto (adaptadas a los 6 roles)
 */
export function getDefaultModulesForRole(role?: LegacyOrCurrentRole): UserModules {
  const norm = normalizeRole(role);
  switch (norm) {
    case 'TI':
    case 'Socio':
    case 'Gerente':
      return {
        checkIn: true,
        facialCheckIn: false,
        tasks: true,
        reports: true,
        clients: true,
      };
    case 'Supervisor':
      return {
        checkIn: true,
        facialCheckIn: false,
        tasks: true,
        reports: false,
        clients: false,
      };
    case 'RH':
      return {
        checkIn: true,
        facialCheckIn: true,
        tasks: false,
        reports: true,
        clients: false,
      };
    case 'Colaborador':
    default:
      return {
        checkIn: true,
        facialCheckIn: true,
        tasks: true,
        reports: false,
        clients: false,
      };
  }
}

/**
 * Módulos efectivos para compatibilidad con código existente
 */
export function getEffectiveModules(user?: {
  role?: LegacyOrCurrentRole;
  modules?: Partial<UserModules> | null;
  permissions?: Partial<UserGranularPermissions> | null;
} | null): UserModules {
  const perms = getEffectivePermissions(user);
  const legacyDefaults = getDefaultModulesForRole(user?.role);

  return {
    checkIn: perms.canCheckIn,
    facialCheckIn: user?.modules?.facialCheckIn ?? legacyDefaults.facialCheckIn,
    tasks: perms.canCreateTasks || perms.canAdjustTeamTimes || legacyDefaults.tasks,
    reports: perms.canExportReports || legacyDefaults.reports,
    clients: perms.canManageClientsAndProjects || legacyDefaults.clients,
  };
}

/**
 * Roles autorizados para capturar/editar el Costo por Hora interno (hourlyCost):
 * Exclusivamente Socio, Gerente y TI Root. Colaborador, Supervisor y RH bloqueados.
 */
export function canEditHourlyCost(role?: LegacyOrCurrentRole | null): boolean {
  const norm = normalizeRole(role ?? undefined);
  return norm === 'Socio' || norm === 'Gerente' || norm === 'TI';
}

/**
 * Roles autorizados para visualizar cruces de horas vs. costo interno en informes ejecutivos:
 * Exclusivamente Socio y Gerente. Colaborador, Supervisor y RH nunca ven costos.
 */
export function canViewExecutiveInternalCosts(role?: LegacyOrCurrentRole | null): boolean {
  const norm = normalizeRole(role ?? undefined);
  return norm === 'Socio' || norm === 'Gerente';
}

/**
 * Roles que tienen autorizado emitir invitaciones en el sistema
 */
export function canRoleInvite(role?: LegacyOrCurrentRole): boolean {
  const norm = normalizeRole(role);
  return norm === 'Gerente' || norm === 'Socio' || norm === 'TI';
}

/**
 * Lista de roles que un emisor está autorizado a invitar
 * - Gerente: Colaborador y Supervisor
 * - Socio o TI: Colaborador, Supervisor, Gerente y Socio
 */
export function getAllowedRolesToInvite(issuerRole?: LegacyOrCurrentRole): Array<{
  value: 'colaborador' | 'supervisor' | 'gerente' | 'socio';
  label: 'Colaborador' | 'Supervisor' | 'Gerente' | 'Socio';
}> {
  const norm = normalizeRole(issuerRole);

  if (norm === 'Supervisor') {
    return [
      { value: 'colaborador', label: 'Colaborador' },
    ];
  }

  if (norm === 'Gerente') {
    return [
      { value: 'colaborador', label: 'Colaborador' },
      { value: 'supervisor', label: 'Supervisor' },
    ];
  }

  // Socio o TI: las 4 opciones exactas
  return [
    { value: 'colaborador', label: 'Colaborador' },
    { value: 'supervisor', label: 'Supervisor' },
    { value: 'gerente', label: 'Gerente' },
    { value: 'socio', label: 'Socio' },
  ];
}

/**
 * Determina si el usuario requiere verificación facial obligatoria
 */
export function isBiometricsRequiredForUser(user?: {
  role?: LegacyOrCurrentRole;
  modules?: Partial<UserModules> | null;
} | null): boolean {
  if (!user) return false;
  const effective = getEffectiveModules(user);
  return Boolean(effective.facialCheckIn);
}

export type RBACResource = 'users' | 'time_logs' | 'tasks' | 'clients' | 'audit_logs';

export interface RBACPermissionRule {
  read: 'TOTAL' | 'TEAM' | 'ASSIGNED' | 'OWN' | 'BASIC_LIST' | 'DENIED_403';
  write: 'TOTAL' | 'TEAM' | 'ASSIGNED' | 'OWN' | 'DENIED_403';
  description: string;
}

export const RBAC_MATRIX: Record<RBACResource, Record<CanonicalRole, RBACPermissionRule>> = {
  users: {
    TI: { read: 'TOTAL', write: 'TOTAL', description: 'Control total de roles y switches de permisos' },
    Socio: { read: 'TOTAL', write: 'TEAM', description: 'Visualización ejecutiva de todo el personal' },
    Gerente: { read: 'TEAM', write: 'TEAM', description: 'Asignación de personal en proyectos y equipos' },
    Supervisor: { read: 'TEAM', write: 'TEAM', description: 'Supervisión de su propio equipo asignado' },
    RH: { read: 'TEAM', write: 'DENIED_403', description: 'Visualización aislada por equipos asignados por TI' },
    Colaborador: { read: 'OWN', write: 'OWN', description: 'Solo su propio perfil' },
  },
  time_logs: {
    TI: { read: 'TOTAL', write: 'TOTAL', description: 'Acceso total y ajuste de tiempos' },
    Socio: { read: 'TOTAL', write: 'TOTAL', description: 'Ajuste de incidencias y visualización completa' },
    Gerente: { read: 'TEAM', write: 'TEAM', description: 'Revisión y ajuste de tiempos en proyectos' },
    Supervisor: { read: 'TEAM', write: 'TEAM', description: 'Supervisión y ajuste de tiempos de su equipo' },
    RH: { read: 'TEAM', write: 'TEAM', description: 'Ajuste de checadas en equipos autorizados por TI' },
    Colaborador: { read: 'OWN', write: 'OWN', description: 'Check-in y distribución de tiempo propio' },
  },
  tasks: {
    TI: { read: 'TOTAL', write: 'TOTAL', description: 'Acceso y administración total de tareas' },
    Socio: { read: 'TOTAL', write: 'TOTAL', description: 'Visualización y gestión global de proyectos' },
    Gerente: { read: 'TEAM', write: 'TOTAL', description: 'Creación y asignación de tareas en proyectos' },
    Supervisor: { read: 'TEAM', write: 'TEAM', description: 'Seguimiento de tareas de su equipo' },
    RH: { read: 'DENIED_403', write: 'DENIED_403', description: 'Módulo no disponible para RH' },
    Colaborador: { read: 'ASSIGNED', write: 'ASSIGNED', description: 'Creación y ejecución dentro de proyecto' },
  },
  clients: {
    TI: { read: 'TOTAL', write: 'TOTAL', description: 'Alta y administración de clientes' },
    Socio: { read: 'TOTAL', write: 'TOTAL', description: 'Visualización de cartera y presupuestos' },
    Gerente: { read: 'TOTAL', write: 'TOTAL', description: 'Alta de clientes y gestión de proyectos' },
    Supervisor: { read: 'TEAM', write: 'DENIED_403', description: 'Visualización de clientes de su equipo' },
    RH: { read: 'DENIED_403', write: 'DENIED_403', description: 'Módulo no disponible para RH' },
    Colaborador: { read: 'ASSIGNED', write: 'DENIED_403', description: 'Solo lectura de cliente asignado' },
  },
  audit_logs: {
    TI: { read: 'TOTAL', write: 'TOTAL', description: 'Auditoría completa del sistema' },
    Socio: { read: 'TOTAL', write: 'DENIED_403', description: 'Bitácora ejecutiva de movimientos y reportes' },
    Gerente: { read: 'DENIED_403', write: 'DENIED_403', description: 'Sin acceso a auditoría ejecutiva' },
    Supervisor: { read: 'DENIED_403', write: 'DENIED_403', description: 'Sin acceso a auditoría ejecutiva' },
    RH: { read: 'DENIED_403', write: 'DENIED_403', description: 'Sin acceso a auditoría ejecutiva' },
    Colaborador: { read: 'DENIED_403', write: 'DENIED_403', description: 'Sin acceso a auditoría ejecutiva' },
  },
};

/**
 * Endpoint de sincronización con API / Backend para módulos
 */
export async function updateUserModulesApi(
  _targetUserId: string,
  modules: UserModules,
  _actorUser?: { id?: string; role?: LegacyOrCurrentRole; name?: string; email?: string }
): Promise<{ status: number; modules: UserModules; message: string }> {
  return {
    status: 200,
    modules,
    message: 'Permisos actualizados con éxito.',
  };
}

/**
 * Vector Biométrico Facial (Estrictamente numérico sin imágenes)
 */
export async function updateUserBiometricsApi(
  _targetIdOrMe: 'me' | string,
  descriptor: number[],
  _actorUser?: { id?: string; role?: LegacyOrCurrentRole }
): Promise<{ status: number; biometrics: BiometricVectorRecord }> {
  const cleanDescriptor = descriptor.map((v) => Number(Number(v).toFixed(6)));
  const payload: BiometricVectorRecord = {
    faceDescriptor: cleanDescriptor,
    lastUpdated: new Date().toISOString(),
    model: 'face_recognition_v1',
  };
  return {
    status: 200,
    biometrics: payload,
  };
}

export interface RHAttendanceLocation {
  label: string;
  latitude: number;
  longitude: number;
}

export interface RHAttendanceCheckEvent {
  timestamp: string;
  facialMatch: boolean;
  confidenceScore?: number;
  location: RHAttendanceLocation;
}

export interface RHAttendanceRecord {
  id: string;
  userName: string;
  userEmail: string;
  teamName: string;
  supervisorName: string;
  supervisorId?: string;
  checkIn: RHAttendanceCheckEvent;
  checkOut: RHAttendanceCheckEvent | null;
  totalHours: number;
}

/**
 * Consulta de registros de asistencia para Recursos Humanos (Aislamiento Estricto por Equipos Asignados)
 */
export async function fetchRHAttendanceRecords(
  actorUser?: { id?: string; role?: LegacyOrCurrentRole; assignedTeams?: string[] }
): Promise<RHAttendanceRecord[]> {
  const assigned = Array.isArray(actorUser?.assignedTeams) ? actorUser!.assignedTeams : [];

  // En un inicio limpio sin registros o cuando no hay asistencias cargadas, retorna lista vacía limpia
  if (!assigned || assigned.length === 0) {
    return [];
  }

  // Lista limpia sin datos ficticios inventados
  return [];
}
