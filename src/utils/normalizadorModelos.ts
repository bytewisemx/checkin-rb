/**
 * Capa de compatibilidad y adaptadores de lectura/escritura entre documentos de Firestore
 * (llaves en inglés o español) y los modelos estandarizados en español natural.
 *
 * Garantiza cero pérdida de datos al leer documentos históricos y mantiene
 * compatibilidad total con las reglas de seguridad (`firestore.rules`) y n8n al escribir.
 */

import type {
  AsistenciaModelo,
  BitacoraModelo,
  EmpresaModelo,
  EquipoModelo,
  EstatusRegistro,
  EstatusTarea,
  PrioridadTarea,
  ProyectoModelo,
  RolCorporativo,
  SolicitudCuentaModelo,
  TareaModelo,
  UsuarioModelo,
} from '../types/modelos';

function tomarPrimero<T>(...valores: Array<T | undefined | null>): T | undefined {
  for (const val of valores) {
    if (val !== undefined && val !== null) return val;
  }
  return undefined;
}

function normalizarMarcaTiempoIso(val: any): string | undefined {
  if (!val) return undefined;
  if (typeof val === 'string') return val;
  if (typeof val === 'number') return new Date(val).toISOString();
  if (typeof val?.toDate === 'function') {
    const d = val.toDate();
    return d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString() : undefined;
  }
  return undefined;
}

function normalizarRolCorporativo(raw?: string | null): RolCorporativo {
  const r = String(raw || '').trim().toLowerCase();
  if (r === 'ti' || r === 'admin_ti' || r === 'admin') return 'TI';
  if (r === 'socio' || r === 'partner') return 'Socio';
  if (r === 'gerente' || r === 'manager') return 'Gerente';
  if (r === 'supervisor') return 'Supervisor';
  if (r === 'rh' || r === 'hr') return 'RH';
  return 'Colaborador';
}

function normalizarEstatusRegistro(raw?: any, activoBool?: boolean): EstatusRegistro {
  if (activoBool === false) return 'inactivo';
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'inactive' || s === 'inactivo' || s === 'inactiva') return 'inactivo';
  if (s === 'pending' || s === 'pendiente' || s === 'pending_it') return 'pendiente';
  return 'activo';
}

function normalizarEstatusTarea(raw?: string | null): EstatusTarea {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'completed' || s === 'finalizada') return 'finalizada';
  if (s === 'review' || s === 'en_revision') return 'en_revision';
  if (s === 'in_progress' || s === 'progress' || s === 'en_proceso') return 'en_proceso';
  return 'pendiente';
}

function normalizarPrioridadTarea(raw?: string | null): PrioridadTarea {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'urgent' || s === 'urgente') return 'urgente';
  if (s === 'high' || s === 'alta') return 'alta';
  if (s === 'medium' || s === 'media') return 'media';
  return 'baja';
}

// ============================================================================
// ADAPTADORES DE LECTURA (Inglés/Legacy + Español -> Modelo Español Natural)
// ============================================================================

export function normalizarUsuario(doc: Record<string, any>): UsuarioModelo {
  const nombre = String(tomarPrimero(doc.nombre, doc.firstName, '') || '');
  const apellido = String(tomarPrimero(doc.apellido, doc.lastName, '') || '');
  const nombreCompleto = String(
    tomarPrimero(doc.nombreCompleto, doc.name, `${nombre} ${apellido}`.trim(), 'Usuario') ||
      'Usuario'
  );
  const idEquipo = (tomarPrimero(doc.idEquipo, doc.teamId, null) as string | null) ?? null;
  const idsEquiposRaw = tomarPrimero(doc.idsEquipos, doc.teamIds);
  const idsEquipos = Array.isArray(idsEquiposRaw)
    ? idsEquiposRaw.map(String)
    : idEquipo
      ? [idEquipo]
      : [];
  const equiposAsignadosRaw = tomarPrimero(doc.equiposAsignados, doc.assignedTeams);
  const descriptorRaw = tomarPrimero(
    doc.descriptorFacial,
    doc.faceDescriptor,
    doc.biometrics?.faceDescriptor
  );

  return {
    id: String(tomarPrimero(doc.id, doc.uid, '') || ''),
    nombre,
    apellido,
    nombreCompleto,
    correo: String(tomarPrimero(doc.correo, doc.email, '') || '').toLowerCase(),
    rol: normalizarRolCorporativo(tomarPrimero(doc.rol, doc.role)),
    idEquipo,
    idsEquipos,
    equiposAsignados: Array.isArray(equiposAsignadosRaw) ? equiposAsignadosRaw.map(String) : [],
    idSupervisor: (tomarPrimero(doc.idSupervisor, doc.supervisorId, doc.supervisor_id, null) as string | null) ?? null,
    idGerente: (tomarPrimero(doc.idGerente, doc.gerenteId, doc.managerId, null) as string | null) ?? null,
    idSocio: (tomarPrimero(doc.idSocio, doc.socioId, doc.partnerId, null) as string | null) ?? null,
    costoPorHora: Number(tomarPrimero(doc.costoPorHora, doc.hourlyCost, 0) || 0),
    descriptorFacial: Array.isArray(descriptorRaw) ? descriptorRaw.map(Number) : null,
    debeCambiarContrasena: Boolean(tomarPrimero(doc.debeCambiarContrasena, doc.mustChangePassword, false)),
    rangoActual: (tomarPrimero(doc.rangoActual, doc.currentRank, 'bronce') as UsuarioModelo['rangoActual']) || 'bronce',
    puntosMensuales: Number(tomarPrimero(doc.puntosMensuales, doc.monthlyPoints, 0) || 0),
    temporadaRango: tomarPrimero(doc.temporadaRango, doc.rankSeason),
    fotoPerfilUrl: tomarPrimero(doc.fotoPerfilUrl, doc.photoURL, doc.profileImage, null),
    estatus: normalizarEstatusRegistro(tomarPrimero(doc.estatus, doc.status), doc.isActive),
    fechaCreacion: normalizarMarcaTiempoIso(tomarPrimero(doc.fechaCreacion, doc.createdAt)),
    fechaActualizacion: normalizarMarcaTiempoIso(tomarPrimero(doc.fechaActualizacion, doc.updatedAt)),
  };
}

export function normalizarEquipo(doc: Record<string, any>): EquipoModelo {
  const idsMiembros = tomarPrimero(doc.idsMiembros, doc.memberIds);
  return {
    id: String(doc.id || ''),
    nombre: String(tomarPrimero(doc.nombre, doc.name, 'Equipo') || 'Equipo'),
    clave: String(tomarPrimero(doc.clave, doc.code, '') || ''),
    idGerente: tomarPrimero(doc.idGerente, doc.gerenteId),
    idSupervisor: tomarPrimero(doc.idSupervisor, doc.supervisorId),
    idLider: String(tomarPrimero(doc.idLider, doc.leaderId, '') || ''),
    nombreLider: String(tomarPrimero(doc.nombreLider, doc.leaderName, '') || ''),
    rolLider: tomarPrimero(doc.rolLider, doc.leaderRole),
    idsMiembros: Array.isArray(idsMiembros) ? idsMiembros.map(String) : [],
    estatus: normalizarEstatusRegistro(tomarPrimero(doc.estatus, doc.status)),
    descripcion: tomarPrimero(doc.descripcion, doc.description),
    fechaCreacion: normalizarMarcaTiempoIso(tomarPrimero(doc.fechaCreacion, doc.createdAt)),
    fechaActualizacion: normalizarMarcaTiempoIso(tomarPrimero(doc.fechaActualizacion, doc.updatedAt)),
  };
}

export function normalizarEmpresa(doc: Record<string, any>): EmpresaModelo {
  return {
    id: String(doc.id || ''),
    idGrupo: tomarPrimero(doc.idGrupo, doc.groupId),
    nombre: String(tomarPrimero(doc.nombre, doc.name, '') || ''),
    nombreComercial: String(tomarPrimero(doc.nombreComercial, doc.commercialName, doc.nombre, doc.name, '') || ''),
    clave: String(tomarPrimero(doc.clave, doc.code, '') || ''),
    logoUrl: String(tomarPrimero(doc.logoUrl, '') || ''),
    rfc: String(tomarPrimero(doc.rfc, doc.taxId, '') || ''),
    regimenFiscal: String(tomarPrimero(doc.regimenFiscal, doc.taxRegime, '') || ''),
    sector: String(tomarPrimero(doc.sector, doc.industry, '') || ''),
    domicilioFiscal: String(tomarPrimero(doc.domicilioFiscal, doc.fiscalAddress, '') || ''),
    nombreContacto: String(tomarPrimero(doc.nombreContacto, doc.contactName, '') || ''),
    cargoContacto: String(tomarPrimero(doc.cargoContacto, doc.contactRole, '') || ''),
    correoContacto: String(tomarPrimero(doc.correoContacto, doc.contactEmail, '') || ''),
    telefonoContacto: String(tomarPrimero(doc.telefonoContacto, doc.contactPhone, '') || ''),
    fechaInicio: String(tomarPrimero(doc.fechaInicio, doc.startDate, '') || ''),
    fechaVigencia: String(tomarPrimero(doc.fechaVigencia, doc.renewalDate, '') || ''),
    notas: String(tomarPrimero(doc.notas, doc.notes, '') || ''),
    estatus: normalizarEstatusRegistro(tomarPrimero(doc.estatus, doc.status), doc.isActive),
    creadoPor: tomarPrimero(doc.creadoPor, doc.createdBy),
    fechaCreacion: normalizarMarcaTiempoIso(tomarPrimero(doc.fechaCreacion, doc.createdAt)),
    fechaActualizacion: normalizarMarcaTiempoIso(tomarPrimero(doc.fechaActualizacion, doc.updatedAt)),
  };
}

export function normalizarProyecto(doc: Record<string, any>): ProyectoModelo {
  const horasPresupuestadas = Number(
    tomarPrimero(
      doc.horasPresupuestadas,
      doc.totalBudgetHours,
      doc.budgetHours,
      doc.budgetedHours,
      doc.plannedHours,
      0
    ) || 0
  );
  const minutosPlaneados = Number(
    tomarPrimero(doc.minutosPlaneados, doc.plannedMinutes, Math.round(horasPresupuestadas * 60)) || 0
  );
  const idsEquipos = tomarPrimero(doc.idsEquipos, doc.teamIds);
  const idsEncargados = tomarPrimero(doc.idsEncargadosServicio, doc.serviceLeadIds);
  const idsAsignados = tomarPrimero(doc.idsUsuariosAsignados, doc.assignedUserIds, doc.assignedToIds);
  const correosAsignados = tomarPrimero(doc.correosUsuariosAsignados, doc.assignedUserEmails);
  const idsLectura = tomarPrimero(doc.idsSoloLecturaHistorica, doc.readonlyHistoricalUserIds);

  return {
    id: String(doc.id || ''),
    idEmpresa: String(tomarPrimero(doc.idEmpresa, doc.companyId, doc.clientId, '') || ''),
    nombreEmpresa: tomarPrimero(doc.nombreEmpresa, doc.companyName),
    nombre: String(tomarPrimero(doc.nombre, doc.name, '') || ''),
    clave: String(tomarPrimero(doc.clave, doc.code, '') || ''),
    idEncargadoPrincipal: String(tomarPrimero(doc.idEncargadoPrincipal, doc.leadUserId, '') || ''),
    nombreEncargadoPrincipal: String(tomarPrimero(doc.nombreEncargadoPrincipal, doc.leadUserName, '') || ''),
    idGerente: tomarPrimero(doc.idGerente, doc.gerenteId, doc.managerId),
    idSocio: tomarPrimero(doc.idSocio, doc.socioId, doc.partnerId),
    idSupervisor: tomarPrimero(doc.idSupervisor, doc.supervisorId),
    idEquipo: tomarPrimero(doc.idEquipo, doc.teamId),
    idsEquipos: Array.isArray(idsEquipos) ? idsEquipos.map(String) : [],
    idsEncargadosServicio: Array.isArray(idsEncargados) ? idsEncargados.map(String) : [],
    mapaSupervisionEncargados:
      (tomarPrimero(doc.mapaSupervisionEncargados, doc.supervisedByMap) as Record<string, string>) || {},
    idsUsuariosAsignados: Array.isArray(idsAsignados) ? idsAsignados.map(String) : [],
    correosUsuariosAsignados: Array.isArray(correosAsignados) ? correosAsignados.map(String) : [],
    idsSoloLecturaHistorica: Array.isArray(idsLectura) ? idsLectura.map(String) : [],
    horasPresupuestadas,
    minutosPlaneados,
    fechaLimite: String(tomarPrimero(doc.fechaLimite, doc.deadline, '') || ''),
    fechaInicio: tomarPrimero(doc.fechaInicio, doc.startDate),
    estatus: normalizarEstatusRegistro(tomarPrimero(doc.estatus, doc.status), doc.isActive),
    creadoPor: tomarPrimero(doc.creadoPor, doc.createdBy),
  };
}

export function normalizarTarea(doc: Record<string, any>): TareaModelo {
  const horasPresupuestadas = Number(
    tomarPrimero(doc.horasPresupuestadas, doc.budgetedHours, doc.plannedHours, doc.budgetHours, 0) || 0
  );
  const minutosPlaneados = Number(
    tomarPrimero(doc.minutosPlaneados, doc.plannedMinutes, Math.round(horasPresupuestadas * 60)) || 0
  );
  const horasEjercidas = Number(
    tomarPrimero(doc.horasEjercidas, doc.totalActualHours, doc.actualHours, 0) || 0
  );
  const tiempoInvertidoMinutos = Number(
    tomarPrimero(doc.tiempoInvertidoMinutos, doc.loggedMinutes, Math.round(horasEjercidas * 60)) || 0
  );
  const idsEquipos = tomarPrimero(doc.idsEquipos, doc.teamIds);
  const idsParticipantes = tomarPrimero(doc.idsParticipantes, doc.assignedUserIds, doc.assignedToIds);

  return {
    id: String(doc.id || ''),
    titulo: String(tomarPrimero(doc.titulo, doc.title, doc.name, 'Actividad') || 'Actividad'),
    descripcion: tomarPrimero(doc.descripcion, doc.description),
    idProyecto: String(tomarPrimero(doc.idProyecto, doc.projectId, '') || ''),
    nombreProyecto: tomarPrimero(doc.nombreProyecto, doc.projectName),
    idEmpresa: tomarPrimero(doc.idEmpresa, doc.companyId),
    nombreEmpresa: tomarPrimero(doc.nombreEmpresa, doc.companyName),
    idEquipo: tomarPrimero(doc.idEquipo, doc.teamId),
    idsEquipos: Array.isArray(idsEquipos) ? idsEquipos.map(String) : [],
    idResponsable: String(tomarPrimero(doc.idResponsable, doc.assignedToId, doc.assigned_to, doc.leadUserId, '') || ''),
    nombreResponsable: tomarPrimero(doc.nombreResponsable, doc.assignedToName, doc.leadUserName),
    correoResponsable: tomarPrimero(doc.correoResponsable, doc.assignedToEmail),
    idsParticipantes: Array.isArray(idsParticipantes) ? idsParticipantes.map(String) : [],
    idEncargado: tomarPrimero(doc.idEncargado, doc.leadUserId),
    nombreEncargado: tomarPrimero(doc.nombreEncargado, doc.leadUserName),
    estatus: normalizarEstatusTarea(tomarPrimero(doc.estatus, doc.status)),
    prioridad: normalizarPrioridadTarea(tomarPrimero(doc.prioridad, doc.priority)),
    horasPresupuestadas,
    minutosPlaneados,
    tiempoInvertidoMinutos,
    horasEjercidas,
    horasPorUsuario: (tomarPrimero(doc.horasPorUsuario, doc.hoursByUser) as Record<string, number>) || {},
    progreso: Number(tomarPrimero(doc.progreso, doc.progress, 0) || 0),
    esAplicable: Boolean(tomarPrimero(doc.esAplicable, doc.isApplicable, true)),
    esExtraordinaria: Boolean(tomarPrimero(doc.esExtraordinaria, doc.isExtraordinary, false)),
    modificadoManualmente: Boolean(tomarPrimero(doc.modificadoManualmente, doc.isManuallyModified, false)),
    fechaVencimiento: tomarPrimero(doc.fechaVencimiento, doc.dueDate, doc.deadline),
    ordenManual: tomarPrimero(doc.ordenManual, doc.manualOrder),
    rubro: doc.rubro,
    numeroRubro: tomarPrimero(doc.numeroRubro, doc.rubroNumber),
    numeroActividad: tomarPrimero(doc.numeroActividad, doc.activityNumber),
    procedimiento: doc.procedimiento,
    papelTrabajo: doc.papelTrabajo,
    fase: doc.fase,
    fechaCreacion: normalizarMarcaTiempoIso(tomarPrimero(doc.fechaCreacion, doc.createdAt, doc.created_at)),
    fechaActualizacion: normalizarMarcaTiempoIso(tomarPrimero(doc.fechaActualizacion, doc.updatedAt, doc.updated_at)),
    fechaCompletado: normalizarMarcaTiempoIso(tomarPrimero(doc.fechaCompletado, doc.completedAt, doc.completed_at)) ?? null,
  };
}

export function normalizarAsistencia(doc: Record<string, any>): AsistenciaModelo {
  const nodoEntrada = tomarPrimero(doc.horaEntrada, doc.checkIn) || {};
  const nodoSalida = tomarPrimero(doc.horaSalida, doc.checkOut) || null;
  const tiempoInvertidoMinutos = Number(
    tomarPrimero(doc.tiempoInvertidoMinutos, doc.totalMinutes, doc.totalDurationMinutes, 0) || 0
  );

  return {
    id: String(doc.id || ''),
    idUsuario: String(tomarPrimero(doc.idUsuario, doc.userId, '') || ''),
    nombreUsuario: String(tomarPrimero(doc.nombreUsuario, doc.userName, 'Colaborador') || 'Colaborador'),
    correoUsuario: tomarPrimero(doc.correoUsuario, doc.userEmail),
    idEquipo: (tomarPrimero(doc.idEquipo, doc.teamId, null) as string | null) ?? null,
    fecha: String(tomarPrimero(doc.fecha, doc.date, '') || ''),
    horaEntrada: nodoEntrada?.timestamp || (typeof nodoEntrada === 'string' ? nodoEntrada : null),
    horaEntradaMs: typeof nodoEntrada?.timestampMs === 'number' ? nodoEntrada.timestampMs : null,
    validacionFacial: Boolean(nodoEntrada?.facialMatch ?? doc.validacionFacial),
    puntajeBiometrico: Number(nodoEntrada?.confidenceScore ?? doc.puntajeBiometrico ?? 0),
    latitud: typeof nodoEntrada?.lat === 'number' ? nodoEntrada.lat : null,
    longitud: typeof nodoEntrada?.lng === 'number' ? nodoEntrada.lng : null,
    etiquetaUbicacion: String(nodoEntrada?.locationLabel || doc.etiquetaUbicacion || 'Ubicación registrada'),
    horaSalida: nodoSalida?.timestamp || (typeof nodoSalida === 'string' ? nodoSalida : null),
    horaSalidaMs: typeof nodoSalida?.timestampMs === 'number' ? nodoSalida.timestampMs : null,
    tiempoInvertidoMinutos,
    estatus: String(tomarPrimero(doc.estatus, doc.status, 'active') || 'active'),
    requiereRegularizacion: Boolean(tomarPrimero(doc.requiereRegularizacion, doc.requiresRegularization, false)),
    regularizada: Boolean(tomarPrimero(doc.regularizada, doc.regularized, false)),
    notaRegularizacion: tomarPrimero(doc.notaRegularizacion, doc.regularizationNote),
    fechaActualizacion: normalizarMarcaTiempoIso(tomarPrimero(doc.fechaActualizacion, doc.updatedAt)),
  };
}

export function normalizarSolicitudCuenta(doc: Record<string, any>): SolicitudCuentaModelo {
  const estatusRaw = String(tomarPrimero(doc.estatus, doc.status, 'pending_it') || 'pending_it');
  const estatus: SolicitudCuentaModelo['estatus'] =
    estatusRaw === 'completed' || estatusRaw === 'completada'
      ? 'completada'
      : estatusRaw === 'rejected' || estatusRaw === 'rechazada'
        ? 'rechazada'
        : 'pendiente_ti';

  const sol = tomarPrimero(doc.solicitadoPor, doc.requestedBy) || {};
  return {
    id: String(doc.id || ''),
    nombre: String(tomarPrimero(doc.nombre, doc.firstName, '') || ''),
    apellido: String(tomarPrimero(doc.apellido, doc.lastName, '') || ''),
    nombreCompleto: String(tomarPrimero(doc.nombreCompleto, doc.fullName, '') || ''),
    correo: String(tomarPrimero(doc.correo, doc.email, '') || '').toLowerCase(),
    rolSolicitado: String(tomarPrimero(doc.rolSolicitado, doc.requestedRole, 'colaborador') || 'colaborador'),
    idEquipo: String(tomarPrimero(doc.idEquipo, doc.teamId, '') || ''),
    nombreEquipo: String(tomarPrimero(doc.nombreEquipo, doc.teamName, '') || ''),
    estatus,
    solicitadoPor: {
      id: String(tomarPrimero(sol.id, sol.uid, '') || ''),
      nombre: String(tomarPrimero(sol.nombre, sol.name, '') || ''),
      rol: String(tomarPrimero(sol.rol, sol.role, '') || ''),
    },
    fechaCreacion: normalizarMarcaTiempoIso(tomarPrimero(doc.fechaCreacion, doc.createdAt)),
    fechaCompletado: normalizarMarcaTiempoIso(tomarPrimero(doc.fechaCompletado, doc.completedAt)),
  };
}

export function normalizarBitacora(doc: Record<string, any>): BitacoraModelo {
  const actor = doc.performedBy || {};
  const ts =
    typeof doc.timestampMs === 'number'
      ? doc.timestampMs
      : typeof doc.createdAt?.toMillis === 'function'
        ? doc.createdAt.toMillis()
        : Date.now();

  return {
    id: String(doc.id || ''),
    tipoEvento: String(tomarPrimero(doc.tipoEvento, doc.eventType, doc.actionType, 'EVENTO') || 'EVENTO'),
    modulo: String(tomarPrimero(doc.modulo, doc.module, 'Sistema') || 'Sistema'),
    idResponsable: String(tomarPrimero(doc.idResponsable, doc.actorId, actor.uid, '') || ''),
    nombreResponsable: String(tomarPrimero(doc.nombreResponsable, doc.actorName, actor.name, 'Sistema') || 'Sistema'),
    correoResponsable: String(tomarPrimero(doc.correoResponsable, doc.actorEmail, actor.email, '') || ''),
    rolResponsable: String(tomarPrimero(doc.rolResponsable, doc.actorRole, actor.role, '') || ''),
    recursoAfectado: String(tomarPrimero(doc.recursoAfectado, doc.targetResource, doc.targetEntity, '—') || '—'),
    detalle: String(tomarPrimero(doc.detalle, doc.details, doc.description, '') || ''),
    valorAnterior: tomarPrimero(doc.valorAnterior, doc.previousValue),
    valorNuevo: tomarPrimero(doc.valorNuevo, doc.newValue),
    marcaTiempoMs: ts,
    origen: doc.source === 'local' ? 'local' : 'firestore',
  };
}

// ============================================================================
// ADAPTADORES DE ESCRITURA (Conservan llaves compatibles con firestore.rules)
// ============================================================================

export function serializarTareaParaFirestore(tarea: Partial<TareaModelo>): Record<string, any> {
  const estatusFirestore =
    tarea.estatus === 'finalizada'
      ? 'completed'
      : tarea.estatus === 'en_revision'
        ? 'review'
        : tarea.estatus === 'en_proceso'
          ? 'progress'
          : tarea.estatus === 'pendiente'
            ? 'pending'
            : undefined;

  const prioridadFirestore =
    tarea.prioridad === 'urgente'
      ? 'urgent'
      : tarea.prioridad === 'alta'
        ? 'high'
        : tarea.prioridad === 'media'
          ? 'medium'
          : tarea.prioridad === 'baja'
            ? 'low'
            : undefined;

  const payload: Record<string, any> = {
    updatedAt: new Date().toISOString(),
  };

  if (tarea.titulo !== undefined) {
    payload.title = tarea.titulo;
    payload.name = tarea.titulo;
  }
  if (tarea.descripcion !== undefined) payload.description = tarea.descripcion;
  if (tarea.idProyecto !== undefined) payload.projectId = tarea.idProyecto;
  if (tarea.idEmpresa !== undefined) payload.companyId = tarea.idEmpresa;
  if (estatusFirestore !== undefined) payload.status = estatusFirestore;
  if (prioridadFirestore !== undefined) payload.priority = prioridadFirestore;
  if (tarea.horasPresupuestadas !== undefined) {
    payload.budgetedHours = tarea.horasPresupuestadas;
    payload.plannedHours = tarea.horasPresupuestadas;
  }
  if (tarea.minutosPlaneados !== undefined) payload.plannedMinutes = Math.round(tarea.minutosPlaneados);
  if (tarea.tiempoInvertidoMinutos !== undefined) payload.loggedMinutes = Math.round(tarea.tiempoInvertidoMinutos);
  if (tarea.horasEjercidas !== undefined) payload.totalActualHours = tarea.horasEjercidas;
  if (tarea.esAplicable !== undefined) payload.isApplicable = tarea.esAplicable;
  if (tarea.fechaVencimiento !== undefined) payload.dueDate = tarea.fechaVencimiento;
  if (tarea.ordenManual !== undefined) payload.manualOrder = tarea.ordenManual;

  return payload;
}

export function extraerSegundosTranscurridos(doc: Record<string, any> | null | undefined): number {
  if (!doc) return 0;
  const val = tomarPrimero(
    doc.tiempoTranscurridoSegundos,
    doc.elapsedSeconds,
    doc.accumulatedSeconds,
    doc.time,
    0
  );
  return Math.max(0, Math.floor(Number(val || 0)));
}

export function serializarUsuarioParaFirestore(usuario: Partial<UsuarioModelo>): Record<string, any> {
  const payload: Record<string, any> = {
    updatedAt: new Date().toISOString(),
  };

  if (usuario.nombre !== undefined) payload.firstName = usuario.nombre;
  if (usuario.apellido !== undefined) payload.lastName = usuario.apellido;
  if (usuario.nombreCompleto !== undefined) payload.name = usuario.nombreCompleto;
  if (usuario.correo !== undefined) payload.email = usuario.correo.toLowerCase();
  if (usuario.rol !== undefined) payload.role = usuario.rol.toLowerCase();
  if (usuario.idEquipo !== undefined) payload.teamId = usuario.idEquipo;
  if (usuario.idsEquipos !== undefined) payload.teamIds = usuario.idsEquipos;
  if (usuario.equiposAsignados !== undefined) payload.assignedTeams = usuario.equiposAsignados;
  if (usuario.idSupervisor !== undefined) payload.supervisorId = usuario.idSupervisor;
  if (usuario.idGerente !== undefined) payload.gerenteId = usuario.idGerente;
  if (usuario.costoPorHora !== undefined) payload.hourlyCost = Number(usuario.costoPorHora);
  if (usuario.debeCambiarContrasena !== undefined) {
    payload.mustChangePassword = usuario.debeCambiarContrasena;
  }
  if (usuario.estatus !== undefined) {
    payload.status = usuario.estatus === 'inactivo' ? 'inactive' : 'active';
  }

  return payload;
}

export function serializarEmpresaParaFirestore(empresa: Partial<EmpresaModelo>): Record<string, any> {
  const payload: Record<string, any> = {
    updatedAt: new Date().toISOString(),
  };

  if (empresa.nombre !== undefined) payload.name = empresa.nombre;
  if (empresa.nombreComercial !== undefined) payload.commercialName = empresa.nombreComercial;
  if (empresa.clave !== undefined) payload.code = empresa.clave;
  if (empresa.rfc !== undefined) payload.taxId = empresa.rfc;
  if (empresa.sector !== undefined) payload.industry = empresa.sector;
  if (empresa.domicilioFiscal !== undefined) payload.fiscalAddress = empresa.domicilioFiscal;
  if (empresa.fechaInicio !== undefined) payload.startDate = empresa.fechaInicio;
  if (empresa.fechaVigencia !== undefined) payload.renewalDate = empresa.fechaVigencia;
  if (empresa.estatus !== undefined) {
    payload.status = empresa.estatus === 'inactivo' ? 'inactive' : 'active';
  }

  return payload;
}
