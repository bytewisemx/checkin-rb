/**
 * Modelos de dominio estandarizados en español natural (camelCase sin acentos).
 * Toda la capa de interfaz, hooks y lógica de negocio opera sobre estos modelos,
 * mientras la capa de normalización garantiza compatibilidad total con las llaves
 * existentes en Cloud Firestore y reglas de seguridad.
 */

export type RolCorporativo =
  | 'TI'
  | 'Socio'
  | 'Gerente'
  | 'Supervisor'
  | 'RH'
  | 'Colaborador';

export type EstatusRegistro = 'activo' | 'inactivo' | 'pendiente';

export type EstatusTarea =
  | 'pendiente'
  | 'en_proceso'
  | 'en_revision'
  | 'finalizada';

export type PrioridadTarea = 'baja' | 'media' | 'alta' | 'urgente';

export type RangoGamificacion = 'bronce' | 'plata' | 'oro' | 'diamante';

export interface UsuarioModelo {
  id: string;
  nombre: string;
  apellido: string;
  nombreCompleto: string;
  correo: string;
  rol: RolCorporativo;
  idEquipo: string | null;
  idsEquipos: string[];
  equiposAsignados: string[];
  idSupervisor: string | null;
  idGerente: string | null;
  idSocio: string | null;
  costoPorHora: number;
  descriptorFacial: number[] | null;
  debeCambiarContrasena: boolean;
  rangoActual: RangoGamificacion;
  puntosMensuales: number;
  temporadaRango?: string;
  fotoPerfilUrl?: string | null;
  estatus: EstatusRegistro;
  fechaCreacion?: string;
  fechaActualizacion?: string;
}

export interface EquipoModelo {
  id: string;
  nombre: string;
  clave: string;
  idGerente?: string;
  idSupervisor?: string;
  idLider: string;
  nombreLider: string;
  rolLider?: string;
  idsMiembros: string[];
  estatus: EstatusRegistro;
  descripcion?: string;
  fechaCreacion?: string;
  fechaActualizacion?: string;
}

export interface EmpresaModelo {
  id: string;
  idGrupo?: string;
  nombre: string;
  nombreComercial: string;
  clave: string;
  logoUrl: string;
  rfc: string;
  regimenFiscal: string;
  sector: string;
  domicilioFiscal: string;
  nombreContacto: string;
  cargoContacto: string;
  correoContacto: string;
  telefonoContacto: string;
  fechaInicio: string;
  fechaVigencia: string;
  notas: string;
  estatus: EstatusRegistro;
  creadoPor?: string;
  fechaCreacion?: string;
  fechaActualizacion?: string;
}

export interface ProyectoModelo {
  id: string;
  idEmpresa: string;
  nombreEmpresa?: string;
  nombre: string;
  clave: string;
  idEncargadoPrincipal: string;
  nombreEncargadoPrincipal: string;
  idGerente?: string;
  idSocio?: string;
  idSupervisor?: string;
  idEquipo?: string;
  idsEquipos: string[];
  idsEncargadosServicio: string[];
  mapaSupervisionEncargados: Record<string, string>;
  idsUsuariosAsignados: string[];
  correosUsuariosAsignados: string[];
  idsSoloLecturaHistorica: string[];
  horasPresupuestadas: number;
  minutosPlaneados: number;
  fechaLimite: string;
  fechaInicio?: string;
  estatus: EstatusRegistro;
  creadoPor?: string;
}

export interface TareaModelo {
  id: string;
  titulo: string;
  descripcion?: string;
  idProyecto: string;
  nombreProyecto?: string;
  idEmpresa?: string;
  nombreEmpresa?: string;
  idEquipo?: string;
  idsEquipos: string[];
  idResponsable: string;
  nombreResponsable?: string;
  correoResponsable?: string;
  idsParticipantes: string[];
  idEncargado?: string;
  nombreEncargado?: string;
  estatus: EstatusTarea;
  prioridad: PrioridadTarea;
  horasPresupuestadas: number;
  minutosPlaneados: number;
  tiempoInvertidoMinutos: number;
  horasEjercidas: number;
  horasPorUsuario: Record<string, number>;
  progreso: number;
  esAplicable: boolean;
  esExtraordinaria: boolean;
  modificadoManualmente: boolean;
  fechaVencimiento?: string;
  ordenManual?: number;
  rubro?: string;
  numeroRubro?: number;
  numeroActividad?: number;
  procedimiento?: string;
  papelTrabajo?: string;
  fase?: 'Previa' | 'Final' | 'Especialista';
  fechaCreacion?: string;
  fechaActualizacion?: string;
  fechaCompletado?: string | null;
}

export interface AsistenciaModelo {
  id: string;
  idUsuario: string;
  nombreUsuario: string;
  correoUsuario?: string;
  idEquipo: string | null;
  fecha: string;
  horaEntrada: string | null;
  horaEntradaMs: number | null;
  validacionFacial: boolean;
  puntajeBiometrico: number;
  latitud: number | null;
  longitud: number | null;
  etiquetaUbicacion: string;
  horaSalida: string | null;
  horaSalidaMs: number | null;
  tiempoInvertidoMinutos: number;
  estatus: string;
  requiereRegularizacion: boolean;
  regularizada: boolean;
  notaRegularizacion?: string;
  fechaActualizacion?: string;
}

export interface SolicitudCuentaModelo {
  id: string;
  nombre: string;
  apellido: string;
  nombreCompleto: string;
  correo: string;
  rolSolicitado: string;
  idEquipo: string;
  nombreEquipo: string;
  estatus: 'pendiente_ti' | 'completada' | 'rechazada';
  solicitadoPor: {
    id: string;
    nombre: string;
    rol: string;
  };
  fechaCreacion?: string;
  fechaCompletado?: string;
}

export interface BitacoraModelo {
  id: string;
  tipoEvento: string;
  modulo: string;
  idResponsable: string;
  nombreResponsable: string;
  correoResponsable: string;
  rolResponsable: string;
  recursoAfectado: string;
  detalle: string;
  valorAnterior?: string | number;
  valorNuevo?: string | number;
  marcaTiempoMs: number;
  origen: 'firestore' | 'local';
}
