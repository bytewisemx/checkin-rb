/**
 * Diccionario central de equivalencias entre atributos técnicos de Firestore (inglés/legacy)
 * y el estándar corporativo en español natural (camelCase sin acentos ni espacios).
 *
 * Se utiliza tanto en la capa de normalización (`normalizadorModelos.ts`) como en el
 * Capítulo 02 del Manual Técnico dentro de la Wiki de Consola TI.
 */

export type ModuloEquivalencia =
  | 'Tiempos y Asistencia'
  | 'Usuarios y Equipos'
  | 'Empresas y Proyectos'
  | 'Tareas y Kanban'
  | 'Solicitudes y Bitácora';

export type TipoDatoNatural =
  | 'texto'
  | 'numero'
  | 'booleano'
  | 'lista'
  | 'objeto'
  | 'marcaTiempo';

export interface EntradaDiccionarioAtributo {
  modulo: ModuloEquivalencia;
  coleccion: string;
  coleccionEspanol: string;
  atributoEspanol: string;
  llaveFirestore: string;
  llavesCompatibles: string[];
  tipoDato: TipoDatoNatural;
  etiquetaInterfaz: string;
  descripcion: string;
}

export const DICCIONARIO_EQUIVALENCIAS: EntradaDiccionarioAtributo[] = [
  // =========================================================================
  // 1. TIEMPOS Y ASISTENCIA
  // =========================================================================
  {
    modulo: 'Tiempos y Asistencia',
    coleccion: 'active_timers/{uid}',
    coleccionEspanol: 'cronometros_activos',
    atributoEspanol: 'tiempoTranscurridoSegundos',
    llaveFirestore: 'accumulatedSeconds',
    llavesCompatibles: ['tiempoTranscurridoSegundos', 'accumulatedSeconds', 'elapsedSeconds', 'time'],
    tipoDato: 'numero',
    etiquetaInterfaz: 'Tiempo transcurrido',
    descripcion: 'Segundos acumulados en el cronómetro de jornada o actividad en curso.',
  },
  {
    modulo: 'Tiempos y Asistencia',
    coleccion: 'users/{uid}',
    coleccionEspanol: 'usuarios',
    atributoEspanol: 'costoPorHora',
    llaveFirestore: 'hourlyCost',
    llavesCompatibles: ['costoPorHora', 'hourlyCost'],
    tipoDato: 'numero',
    etiquetaInterfaz: 'Costo por hora (MXN)',
    descripcion: 'Tarifa interna por hora en pesos mexicanos (confidencial para TI, Socio y Gerente).',
  },
  {
    modulo: 'Tiempos y Asistencia',
    coleccion: 'attendance/{id}',
    coleccionEspanol: 'asistencia',
    atributoEspanol: 'horaEntrada',
    llaveFirestore: 'checkIn',
    llavesCompatibles: ['horaEntrada', 'checkIn'],
    tipoDato: 'objeto',
    etiquetaInterfaz: 'Hora de entrada',
    descripcion: 'Marca de entrada con marca de tiempo, latitud, longitud y resultado facial.',
  },
  {
    modulo: 'Tiempos y Asistencia',
    coleccion: 'attendance/{id}',
    coleccionEspanol: 'asistencia',
    atributoEspanol: 'horaSalida',
    llaveFirestore: 'checkOut',
    llavesCompatibles: ['horaSalida', 'checkOut'],
    tipoDato: 'objeto',
    etiquetaInterfaz: 'Hora de salida',
    descripcion: 'Marca de cierre real de jornada o corte automático a las 23:59 / 12 horas.',
  },
  {
    modulo: 'Tiempos y Asistencia',
    coleccion: 'attendance/{id}',
    coleccionEspanol: 'asistencia',
    atributoEspanol: 'tiempoInvertidoMinutos',
    llaveFirestore: 'totalMinutes',
    llavesCompatibles: ['tiempoInvertidoMinutos', 'totalMinutes', 'totalDurationMinutes'],
    tipoDato: 'numero',
    etiquetaInterfaz: 'Tiempo invertido (Xh Ym)',
    descripcion: 'Total de minutos enteros trabajados durante la jornada.',
  },
  {
    modulo: 'Tiempos y Asistencia',
    coleccion: 'attendance/{id}',
    coleccionEspanol: 'asistencia',
    atributoEspanol: 'requiereRegularizacion',
    llaveFirestore: 'requiresRegularization',
    llavesCompatibles: ['requiereRegularizacion', 'requiresRegularization'],
    tipoDato: 'booleano',
    etiquetaInterfaz: 'Por regularizar',
    descripcion: 'Indica si la jornada cerró por corte automático y requiere hora de salida real.',
  },
  {
    modulo: 'Tiempos y Asistencia',
    coleccion: 'users/{uid}',
    coleccionEspanol: 'usuarios',
    atributoEspanol: 'descriptorFacial',
    llaveFirestore: 'faceDescriptor',
    llavesCompatibles: ['descriptorFacial', 'faceDescriptor'],
    tipoDato: 'lista',
    etiquetaInterfaz: 'Validación biométrica facial',
    descripcion: 'Vector numérico de 128 dimensiones para coincidencia facial local (sin guardar fotos).',
  },

  // =========================================================================
  // 2. USUARIOS Y EQUIPOS
  // =========================================================================
  {
    modulo: 'Usuarios y Equipos',
    coleccion: 'users/{uid}',
    coleccionEspanol: 'usuarios',
    atributoEspanol: 'nombre',
    llaveFirestore: 'firstName',
    llavesCompatibles: ['nombre', 'firstName', 'name'],
    tipoDato: 'texto',
    etiquetaInterfaz: 'Nombre',
    descripcion: 'Nombre o nombres de pila del integrante.',
  },
  {
    modulo: 'Usuarios y Equipos',
    coleccion: 'users/{uid}',
    coleccionEspanol: 'usuarios',
    atributoEspanol: 'apellido',
    llaveFirestore: 'lastName',
    llavesCompatibles: ['apellido', 'lastName'],
    tipoDato: 'texto',
    etiquetaInterfaz: 'Apellido',
    descripcion: 'Apellidos del integrante para directorio, reportes y actas.',
  },
  {
    modulo: 'Usuarios y Equipos',
    coleccion: 'users/{uid}',
    coleccionEspanol: 'usuarios',
    atributoEspanol: 'rol',
    llaveFirestore: 'role',
    llavesCompatibles: ['rol', 'role'],
    tipoDato: 'texto',
    etiquetaInterfaz: 'Perfil / Rol',
    descripcion: 'Nivel jerárquico del usuario: TI, Socio, Gerente, Supervisor, RH o Colaborador.',
  },
  {
    modulo: 'Usuarios y Equipos',
    coleccion: 'users/{uid}',
    coleccionEspanol: 'usuarios',
    atributoEspanol: 'idEquipo',
    llaveFirestore: 'teamId',
    llavesCompatibles: ['idEquipo', 'teamId'],
    tipoDato: 'texto',
    etiquetaInterfaz: 'Equipo asignado',
    descripcion: 'Identificador del equipo operativo principal (ej. team-prueba-01).',
  },
  {
    modulo: 'Usuarios y Equipos',
    coleccion: 'users/{uid}',
    coleccionEspanol: 'usuarios',
    atributoEspanol: 'idsEquipos',
    llaveFirestore: 'teamIds',
    llavesCompatibles: ['idsEquipos', 'teamIds'],
    tipoDato: 'lista',
    etiquetaInterfaz: 'Equipos vinculados',
    descripcion: 'Lista de identificadores de equipos autorizados para el usuario.',
  },
  {
    modulo: 'Usuarios y Equipos',
    coleccion: 'users/{uid}',
    coleccionEspanol: 'usuarios',
    atributoEspanol: 'idSupervisor',
    llaveFirestore: 'supervisorId',
    llavesCompatibles: ['idSupervisor', 'supervisorId', 'supervisor_id'],
    tipoDato: 'texto',
    etiquetaInterfaz: 'Supervisor directo',
    descripcion: 'Identificador del supervisor directo que revisa sus actividades.',
  },
  {
    modulo: 'Usuarios y Equipos',
    coleccion: 'users/{uid}',
    coleccionEspanol: 'usuarios',
    atributoEspanol: 'idGerente',
    llaveFirestore: 'gerenteId',
    llavesCompatibles: ['idGerente', 'gerenteId', 'managerId'],
    tipoDato: 'texto',
    etiquetaInterfaz: 'Gerente directo',
    descripcion: 'Identificador del gerente responsable del equipo o cuenta.',
  },
  {
    modulo: 'Usuarios y Equipos',
    coleccion: 'users/{uid}',
    coleccionEspanol: 'usuarios',
    atributoEspanol: 'equiposAsignados',
    llaveFirestore: 'assignedTeams',
    llavesCompatibles: ['equiposAsignados', 'assignedTeams'],
    tipoDato: 'lista',
    etiquetaInterfaz: 'Equipos bajo supervisión',
    descripcion: 'Equipos visibles para Recursos Humanos o gerencia multi-equipo.',
  },
  {
    modulo: 'Usuarios y Equipos',
    coleccion: 'users/{uid}',
    coleccionEspanol: 'usuarios',
    atributoEspanol: 'debeCambiarContrasena',
    llaveFirestore: 'mustChangePassword',
    llavesCompatibles: ['debeCambiarContrasena', 'mustChangePassword'],
    tipoDato: 'booleano',
    etiquetaInterfaz: 'Cambio de contraseña obligatorio',
    descripcion: 'Bloquea la navegación hasta que el usuario reemplace su clave temporal.',
  },
  {
    modulo: 'Usuarios y Equipos',
    coleccion: 'teams/{teamId}',
    coleccionEspanol: 'equipos',
    atributoEspanol: 'idsMiembros',
    llaveFirestore: 'memberIds',
    llavesCompatibles: ['idsMiembros', 'memberIds'],
    tipoDato: 'lista',
    etiquetaInterfaz: 'Integrantes del equipo',
    descripcion: 'Lista de identificadores de usuarios que pertenecen al equipo.',
  },

  // =========================================================================
  // 3. EMPRESAS Y PROYECTOS
  // =========================================================================
  {
    modulo: 'Empresas y Proyectos',
    coleccion: 'projects/{projectId}',
    coleccionEspanol: 'proyectos',
    atributoEspanol: 'idEmpresa',
    llaveFirestore: 'companyId',
    llavesCompatibles: ['idEmpresa', 'companyId', 'clientId'],
    tipoDato: 'texto',
    etiquetaInterfaz: 'Empresa',
    descripcion: 'Identificador de la empresa cliente propietaria del servicio o proyecto.',
  },
  {
    modulo: 'Empresas y Proyectos',
    coleccion: 'companies/{companyId}',
    coleccionEspanol: 'empresas',
    atributoEspanol: 'rfc',
    llaveFirestore: 'taxId',
    llavesCompatibles: ['rfc', 'taxId'],
    tipoDato: 'texto',
    etiquetaInterfaz: 'RFC',
    descripcion: 'Registro Federal de Contribuyentes de la empresa cliente.',
  },
  {
    modulo: 'Empresas y Proyectos',
    coleccion: 'companies/{companyId}',
    coleccionEspanol: 'empresas',
    atributoEspanol: 'nombreComercial',
    llaveFirestore: 'commercialName',
    llavesCompatibles: ['nombreComercial', 'commercialName', 'name'],
    tipoDato: 'texto',
    etiquetaInterfaz: 'Nombre comercial',
    descripcion: 'Nombre corto de marca con el que se identifica al cliente.',
  },
  {
    modulo: 'Empresas y Proyectos',
    coleccion: 'companies/{companyId}',
    coleccionEspanol: 'empresas',
    atributoEspanol: 'sector',
    llaveFirestore: 'industry',
    llavesCompatibles: ['sector', 'industry'],
    tipoDato: 'texto',
    etiquetaInterfaz: 'Sector',
    descripcion: 'Giro o industria económica de la empresa.',
  },
  {
    modulo: 'Empresas y Proyectos',
    coleccion: 'companies/{companyId}',
    coleccionEspanol: 'empresas',
    atributoEspanol: 'domicilioFiscal',
    llaveFirestore: 'fiscalAddress',
    llavesCompatibles: ['domicilioFiscal', 'fiscalAddress'],
    tipoDato: 'texto',
    etiquetaInterfaz: 'Domicilio fiscal',
    descripcion: 'Dirección fiscal registrada para la entidad cliente.',
  },
  {
    modulo: 'Empresas y Proyectos',
    coleccion: 'projects/{projectId}',
    coleccionEspanol: 'proyectos',
    atributoEspanol: 'horasPresupuestadas',
    llaveFirestore: 'totalBudgetHours',
    llavesCompatibles: ['horasPresupuestadas', 'budgetHours', 'budgetedHours', 'totalBudgetHours', 'plannedHours'],
    tipoDato: 'numero',
    etiquetaInterfaz: 'Presupuesto de horas',
    descripcion: 'Total de horas autorizadas para la ejecución completa del servicio.',
  },
  {
    modulo: 'Empresas y Proyectos',
    coleccion: 'projects/{projectId}',
    coleccionEspanol: 'proyectos',
    atributoEspanol: 'idsEncargadosServicio',
    llaveFirestore: 'serviceLeadIds',
    llavesCompatibles: ['idsEncargadosServicio', 'serviceLeadIds'],
    tipoDato: 'lista',
    etiquetaInterfaz: 'Encargados del servicio',
    descripcion: 'Colaboradores o supervisores designados como Encargados para revisar actividades.',
  },
  {
    modulo: 'Empresas y Proyectos',
    coleccion: 'projects/{projectId}',
    coleccionEspanol: 'proyectos',
    atributoEspanol: 'mapaSupervisionEncargados',
    llaveFirestore: 'supervisedByMap',
    llavesCompatibles: ['mapaSupervisionEncargados', 'supervisedByMap'],
    tipoDato: 'objeto',
    etiquetaInterfaz: 'Mapa de revisión',
    descripcion: 'Relación entre cada colaborador asignado y el Encargado responsable de revisarlo.',
  },

  // =========================================================================
  // 4. TAREAS Y KANBAN
  // =========================================================================
  {
    modulo: 'Tareas y Kanban',
    coleccion: 'tasks/{taskId}',
    coleccionEspanol: 'tareas',
    atributoEspanol: 'estatus',
    llaveFirestore: 'status',
    llavesCompatibles: ['estatus', 'status'],
    tipoDato: 'texto',
    etiquetaInterfaz: 'Estatus',
    descripcion: 'Estado operativo: Pendiente, En Proceso, En Revisión o Finalizada.',
  },
  {
    modulo: 'Tareas y Kanban',
    coleccion: 'tasks/{taskId}',
    coleccionEspanol: 'tareas',
    atributoEspanol: 'prioridad',
    llaveFirestore: 'priority',
    llavesCompatibles: ['prioridad', 'priority'],
    tipoDato: 'texto',
    etiquetaInterfaz: 'Prioridad',
    descripcion: 'Nivel de urgencia de la actividad: Baja, Media, Alta o Urgente.',
  },
  {
    modulo: 'Tareas y Kanban',
    coleccion: 'tasks/{taskId}',
    coleccionEspanol: 'tareas',
    atributoEspanol: 'fechaVencimiento',
    llaveFirestore: 'dueDate',
    llavesCompatibles: ['fechaVencimiento', 'dueDate', 'deadline'],
    tipoDato: 'texto',
    etiquetaInterfaz: 'Fecha de vencimiento',
    descripcion: 'Fecha límite programada para entregar o revisar la actividad.',
  },
  {
    modulo: 'Tareas y Kanban',
    coleccion: 'tasks/{taskId}',
    coleccionEspanol: 'tareas',
    atributoEspanol: 'ordenManual',
    llaveFirestore: 'manualOrder',
    llavesCompatibles: ['ordenManual', 'manualOrder'],
    tipoDato: 'numero',
    etiquetaInterfaz: 'Orden personalizado',
    descripcion: 'Posición ordinal elegida por el colaborador al reordenar su tablero Kanban.',
  },
  {
    modulo: 'Tareas y Kanban',
    coleccion: 'tasks/{taskId}',
    coleccionEspanol: 'tareas',
    atributoEspanol: 'horasPorUsuario',
    llaveFirestore: 'hoursByUser',
    llavesCompatibles: ['horasPorUsuario', 'hoursByUser'],
    tipoDato: 'objeto',
    etiquetaInterfaz: 'Horas por colaborador',
    descripcion: 'Mapa inmutable de horas trabajadas por cada integrante (protegido en relevos).',
  },
  {
    modulo: 'Tareas y Kanban',
    coleccion: 'tasks/{taskId}',
    coleccionEspanol: 'tareas',
    atributoEspanol: 'esAplicable',
    llaveFirestore: 'isApplicable',
    llavesCompatibles: ['esAplicable', 'isApplicable'],
    tipoDato: 'booleano',
    etiquetaInterfaz: 'Aplica en alcance',
    descripcion: 'Control del checklist de alcance: si es falso, la actividad se oculta del servicio.',
  },
  {
    modulo: 'Tareas y Kanban',
    coleccion: 'tasks/{taskId}',
    coleccionEspanol: 'tareas',
    atributoEspanol: 'fechaCreacion',
    llaveFirestore: 'createdAt',
    llavesCompatibles: ['fechaCreacion', 'createdAt', 'created_at'],
    tipoDato: 'marcaTiempo',
    etiquetaInterfaz: 'Creado',
    descripcion: 'Fecha y hora exacta de creación del registro.',
  },
  {
    modulo: 'Tareas y Kanban',
    coleccion: 'tasks/{taskId}',
    coleccionEspanol: 'tareas',
    atributoEspanol: 'fechaActualizacion',
    llaveFirestore: 'updatedAt',
    llavesCompatibles: ['fechaActualizacion', 'updatedAt', 'updated_at'],
    tipoDato: 'marcaTiempo',
    etiquetaInterfaz: 'Actualizado',
    descripcion: 'Fecha y hora de la última modificación persistida.',
  },

  // =========================================================================
  // 5. SOLICITUDES Y BITÁCORA
  // =========================================================================
  {
    modulo: 'Solicitudes y Bitácora',
    coleccion: 'account_requests/{id}',
    coleccionEspanol: 'solicitudes_cuenta',
    atributoEspanol: 'rolSolicitado',
    llaveFirestore: 'requestedRole',
    llavesCompatibles: ['rolSolicitado', 'requestedRole'],
    tipoDato: 'texto',
    etiquetaInterfaz: 'Rol solicitado',
    descripcion: 'Perfil corporativo requerido por Gerencia o Socio para aprovisionamiento por TI.',
  },
  {
    modulo: 'Solicitudes y Bitácora',
    coleccion: 'audit_logs/{id}',
    coleccionEspanol: 'bitacora_movimientos',
    atributoEspanol: 'tipoEvento',
    llaveFirestore: 'eventType',
    llavesCompatibles: ['tipoEvento', 'eventType', 'actionType'],
    tipoDato: 'texto',
    etiquetaInterfaz: 'Tipo de movimiento',
    descripcion: 'Categoría auditable del evento registrado en el sistema.',
  },
  {
    modulo: 'Solicitudes y Bitácora',
    coleccion: 'audit_logs/{id}',
    coleccionEspanol: 'bitacora_movimientos',
    atributoEspanol: 'valorAnterior',
    llaveFirestore: 'previousValue',
    llavesCompatibles: ['valorAnterior', 'previousValue'],
    tipoDato: 'texto',
    etiquetaInterfaz: 'Valor anterior',
    descripcion: 'Estado previo a una modificación administrativa, de tiempo o de permisos.',
  },
  {
    modulo: 'Solicitudes y Bitácora',
    coleccion: 'audit_logs/{id}',
    coleccionEspanol: 'bitacora_movimientos',
    atributoEspanol: 'valorNuevo',
    llaveFirestore: 'newValue',
    llavesCompatibles: ['valorNuevo', 'newValue'],
    tipoDato: 'texto',
    etiquetaInterfaz: 'Valor nuevo',
    descripcion: 'Estado resultante después de guardar la modificación.',
  },
];

export function traducirEstatusTarea(estatus?: string | null): string {
  switch ((estatus || '').toLowerCase()) {
    case 'pending':
    case 'pendiente':
      return 'Pendiente';
    case 'progress':
    case 'in_progress':
    case 'en_proceso':
      return 'En Proceso';
    case 'review':
    case 'en_revision':
      return 'En Revisión';
    case 'completed':
    case 'finalizada':
      return 'Finalizada';
    default:
      return 'Pendiente';
  }
}

export function traducirPrioridadTarea(prioridad?: string | null): string {
  switch ((prioridad || '').toLowerCase()) {
    case 'urgent':
    case 'urgente':
      return 'Urgente';
    case 'high':
    case 'alta':
      return 'Alta';
    case 'medium':
    case 'media':
      return 'Media';
    case 'low':
    case 'baja':
    default:
      return 'Baja';
  }
}

export function traducirEstatusRegistro(estatus?: string | null): string {
  switch ((estatus || '').toLowerCase()) {
    case 'inactive':
    case 'inactivo':
    case 'suspended':
      return 'Inactiva';
    case 'pending':
    case 'pendiente':
    case 'pending_it':
      return 'Pendiente';
    case 'active':
    case 'activo':
    default:
      return 'Activa';
  }
}
