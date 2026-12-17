export interface RoleUserManual {
  id: 'colaborador' | 'supervisor' | 'gerente' | 'socio' | 'rh' | 'ti';
  roleName: string;
  badge: string;
  accessScope: string;
  navigationTabs: string[];
  sections: Array<{
    title: string;
    steps: string[];
  }>;
  restrictions: string[];
}

export const ROLE_USER_MANUALS: RoleUserManual[] = [
  {
    id: 'colaborador',
    roleName: 'Manual del Colaborador',
    badge: 'Nivel 4 • Operativo',
    accessScope:
      'Ejecución diaria de jornada laboral, registro de tiempos en actividades asignadas, envío de papeles de trabajo a revisión y seguimiento de medalla mensual.',
    navigationTabs: ['Asistencia Global', 'Mis Tareas Asignadas'],
    sections: [
      {
        title: '1. Registro de Entrada (Check-in) y Verificación Biométrica',
        steps: [
          'Inicia sesión en `/login` con tu correo corporativo. Si es tu primer acceso con clave temporal asignada por TI, el sistema te mostrará la pantalla obligatoria **"Actualiza tu Contraseña Temporal"** antes de entrar al tablero.',
          'En la pestaña **Asistencia Global**, revisa el estado de geolocalización y biometría facial (si TI la activó en tu perfil, se abrirá tu cámara para validar coincidencia >= 70% contra tu vector facial; si es tu primera vez, completa el enrolamiento en `FacialEnrollmentModal`).',
          'Pulsa iniciar jornada para activar el cronómetro inmutable (`TactileShiftTimer`). Tu tiempo continúa contando aunque recargues la página o cierres la pestaña.',
        ],
      },
      {
        title: '2. Selección Rápida de Tarea y Cronómetro en Vivo',
        steps: [
          'Con la jornada iniciada, selecciona la actividad en la que estás trabajando mediante el modal **Iniciar / Cambiar Tarea** (`StartTaskModal`), filtrado por Empresa -> Servicio -> Rubro -> Actividad.',
          'También puedes iniciar o pausar el cronómetro directamente desde cada tarjeta en **Mis Tareas Asignadas** usando el botón circular de **Play / Pausa**.',
          'El sistema contabiliza tus horas bajo tu propio identificador (`hoursByUser[uid]`) y mueve automáticamente la tarea de *Nueva Tarea Asignada* a *En Proceso*.',
        ],
      },
      {
        title: '3. Envío a Revisión (Papeles de Trabajo) y Notas de Avance',
        steps: [
          'Haz clic en una tarjeta (o en el botón circular **`>`**) para abrir el **Expediente de Tarea** (`TaskDetailDrawer`).',
          'Registra notas operativas o enlaces a evidencias/papeles de trabajo (PT) en la **Bitácora de Avances y Evidencias**.',
          'Cuando concluyas la ejecución, pulsa el icono de **Enviar a Revisión** (`Finalizar`) para confirmar las horas reportadas (`FinalizeTaskModal`) y pasar la actividad a la columna **En Revisión** para visto bueno de tu Encargado o Supervisor.',
          'Si requieres registrar una actividad imprevista sin empresa vinculada, utiliza el botón **`Nueva Extraordinaria`** en la cabecera de *Mis Tareas*.',
        ],
      },
      {
        title: '4. Cierre de Jornada, Regularización 23:59 y Medallas Mensuales',
        steps: [
          'Al terminar tu día laboral, pulsa cerrar jornada: `EndDayAllocationModal` te permitirá confirmar la distribución exacta de tus minutos trabajados entre tus tareas activas antes de concluir.',
          'Si olvidaste hacer Check-out y el reloj alcanzó el corte nocturno de las **23:59** o el límite de **12 horas**, al día siguiente aparecerá el modal obligatorio **Regularizar Jornada** para capturar tu hora real de salida y asignar tus minutos pendientes.',
          'En la barra superior (`GlobalHeader`) puedes consultar tu insignia mensual (**Bronce**, **Plata**, **Oro** o **Diamante**). Recuerda: se ganan +30 pts por puntualidad (tolerancia 10 min), +30 pts por jornada completa (8h) y +40 pts por cronómetro en vivo (si haces más de 2 ediciones manuales al día se anula el bono de tiempo en vivo).',
        ],
      },
    ],
    restrictions: [
      'No tienes acceso a `Clientes y Empresas`, `Informes` financieros ni a campos confidenciales de costo por hora (`hourlyCost`).',
      'Las actividades marcadas como `No Aplica` en el checklist del servicio permanecen ocultas de tu tablero para evitar confusiones.',
      'Solo si un Gerente o Supervisor te designa explícitamente como **Encargado** de un servicio específico podrás revisar actividades de tus colaboradores asignados.',
    ],
  },
  {
    id: 'supervisor',
    roleName: 'Manual del Supervisor (y Rol Dinámico Encargado)',
    badge: 'Nivel 3 • Supervisión Operativa',
    accessScope:
      'Control de asistencia personal, ejecución y revisión de tareas, creación de servicios propios y liderazgo operativo únicamente sobre proyectos asignados o creados.',
    navigationTabs: ['Mi Asistencia', 'Mis Tareas', 'Proyectos y Tiempos'],
    sections: [
      {
        title: '1. Navegación Enfocada en 3 Pestañas',
        steps: [
          'Al iniciar sesión como Supervisor, el sistema abre por defecto la primera pestaña: **Mi Asistencia** (tu Check-in/Check-out, cronómetro en vivo y tira de calendario personal).',
          'La segunda pestaña es **Mis Tareas** (tablero Kanban de 4 columnas con diseño de tarjetas minimalistas para tus actividades asignadas y las de colaboradores bajo tu revisión).',
          'La tercera pestaña es **Proyectos y Tiempos**, filtrada estrictamente a las empresas y servicios donde participas, fuiste designado Encargado o fuiste el creador.',
        ],
      },
      {
        title: '2. Revisión de Papeles de Trabajo: Finalizar Revisión o Devolver',
        steps: [
          'En **Mis Tareas**, las tarjetas ubicadas en las columnas **En Revisión** o **Finalizadas** habilitan dos iconos de supervisión para ti:',
          'Pulsa el icono de verificación azul (**Finalizar Revisión**) para abrir `FinalizeReviewModal`, agregar observaciones opcionales y cerrar la tarea al 100% (`status: completed`, `reviewStatus: lead_reviewed`, etiqueta **Revisión Finalizada**), deteniendo cualquier cronómetro activo sobre esa tarea.',
          'Si el papel de trabajo (PT) requiere correcciones, pulsa el icono de retorno (**Devolver a En Proceso**), captura el motivo obligatorio y la actividad regresará automáticamente a **En Proceso** con la observación visible para el colaborador.',
        ],
      },
      {
        title: '3. Creación de Nuevos Servicios, Estructura Customizable y Checklist',
        steps: [
          'En **Proyectos y Tiempos**, pulsa **`Nuevo Servicio`** (`RayonerProjectModal`).',
          'Paso 1: Elige una plantilla del **Catálogo de Servicios de la Firma** (ej. *Auditoría de Estados Financieros 2026*, *Dictamen Fiscal IMSS/INFONAVIT*, *Revisión Limitada*, *Control Interno*) o **Servicio en Blanco**. Usa el editor interactivo para agregar/renombrar/eliminar rubros y actividades o ajustar horas presupuestadas.',
          'Paso 2: Asigna al equipo operativo (tú quedas vinculado como líder operativo junto con el Socio correspondiente). Antes de guardar puedes pulsar **`Configurar Checklist de Actividades`** para marcar qué actividades aplican (`Aplica` vs `No Aplica`) o elegir **`Omitir Checklist y Crear Servicio`**.',
        ],
      },
      {
        title: '4. Operación como "Encargado" y Relevos / Traspasos',
        steps: [
          'La figura de **Encargado** es una designación dinámica por servicio (`serviceLeadIds`) que puede asumir un Supervisor o un Colaborador experimentado.',
          'Dentro del acordeón del servicio (`AuditServiceAccordionView`) puedes cambiar responsables de actividad, editar horas presupuestadas inline, ajustar el **`Checklist de Actividades`** permanente y consultar badges **`Relevo aplicado`** o **`Manual`**.',
          'Desde **Gestionar Equipo** (`UserPlus`), puedes ejecutar un **`Relevar / Traspasar`** cuando un colaborador sale del servicio sin perder sus horas históricas registradas.',
        ],
      },
    ],
    restrictions: [
      'La pestaña `Asistencia y Equipos` y las solicitudes de alta de cuentas están deshabilitadas para el perfil Supervisor.',
      'No tienes acceso a `Bitácora de Movimientos` ni al catálogo global de empresas no vinculadas a tus proyectos.',
      'Nunca puedes visualizar ni editar el campo privado `Costo por Hora (MXN)` (`hourlyCost`).',
    ],
  },
  {
    id: 'gerente',
    roleName: 'Manual del Gerente',
    badge: 'Nivel 2 • Dirección Operativa',
    accessScope:
      'Administración integral de cartera de clientes, servicios/proyectos, asignación de Encargados, supervisión de asistencia de equipos, solicitud de altas e informes con costos internos.',
    navigationTabs: [
      'Proyectos y Tiempos',
      'Mis Tareas',
      'Clientes y Empresas',
      'Asistencia y Equipos',
      'Informes',
      'Mi Asistencia',
    ],
    sections: [
      {
        title: '1. Supervisión Global de Proyectos y Servicios',
        steps: [
          'En **Proyectos y Tiempos**, selecciona la empresa cliente en la barra superior o crea una nueva con **`Nueva Empresa`**.',
          'Crea servicios desde el **Catálogo de Servicios** o en blanco mediante **`Nuevo Servicio`**, personalizando rubros, procedimientos, papeles de trabajo (PT), horas presupuestadas y checklist inicial de aplicabilidad.',
          'En la columna **ACCIONES** de la tabla: abre el desglose completo de actividades, gestiona integrantes/Encargados (`UserPlus`), o abre el panel lateral **`Detalles del proyecto`** (`ProjectDetailsDrawer`) para ver el avance presupuestal, integrantes y registros modificados manualmente.',
        ],
      },
      {
        title: '2. Asignación de Encargados, Supervisión y Traspaso (Relevo)',
        steps: [
          'Abre el modal **Gestión de Equipo del Proyecto** (`UserPlus`) para asignar colaboradores/supervisores operativos (Socio y Gerente ya tienen acceso por defecto sin necesidad de agregarse manualmente).',
          'Usa **`Designar Encargado`** sobre cualquier colaborador o supervisor asignado y define en **Revisado por:** qué Encargado supervisará a cada integrante (`supervisedByMap`).',
          'Cuando un integrante sea relevado, pulsa **`Relevar / Traspasar`** junto a su nombre: selecciona al reemplazo, marca si se transfieren actividades activas y revisiones, decide si el saliente queda en **Solo Lectura Histórica** o es removido, y captura las **Notas de Entrega** obligatorias. Sus horas en `hoursByUser` quedarán congeladas e intactas.',
        ],
      },
      {
        title: '3. Monitoreo en Vivo en Asistencia y Equipos + Solicitud de Alta',
        steps: [
          'En **Asistencia y Equipos**, visualiza en tiempo real quién está conectado con Check-in activo y qué tarea está cronometrando (`LiveTimerCell`).',
          'Para incorporar un nuevo miembro (`Colaborador` o `Supervisor`), pulsa **`Solicitar Alta de Usuario`**, captura nombre, apellidos, correo y equipo destino. La solicitud quedará en estado **`Pendiente de Alta por TI`** hasta que TI la aprovisione.',
          'Si tienes permiso administrativo, puedes consultar/editar el **Costo por Hora (MXN)** de tus colaboradores desde su ficha de edición de integrante.',
        ],
      },
      {
        title: '4. Informes Ejecutivos y Aprobación de Tareas',
        steps: [
          'En **Informes**, analiza horas presupuestadas vs. ejercidas y el cruce confidencial de **Costo Interno por Colaborador** (`hourlyCost` × horas trabajadas), con exportación a **Excel (.xlsx)** y **PDF institucional**.',
          'Desde **Mis Tareas** o el acordeón del servicio, utiliza **`Finalizar Revisión`** o **Devolver a En Proceso** para auditar el cierre de actividades.',
        ],
      },
    ],
    restrictions: [
      'La `Bitácora de Movimientos` global y la consola de permisos RBAC están reservadas para Socio y TI Root.',
      'No puedes modificar roles ni módulos del sistema (operación exclusiva de TI Root).',
    ],
  },
  {
    id: 'socio',
    roleName: 'Manual del Socio (Nivel Máximo Operativo)',
    badge: 'Nivel 1 • Jefatura y Dirección',
    accessScope:
      'Visibilidad total multi-equipo sin requerir asignación manual, análisis financiero de horas vs. costo por hora, auditoría ejecutiva de movimientos y aprobación final.',
    navigationTabs: [
      'Proyectos y Tiempos',
      'Mis Tareas',
      'Clientes y Empresas',
      'Asistencia y Equipos',
      'Informes',
      'Bitácora de Movimientos',
      'Mi Asistencia',
    ],
    sections: [
      {
        title: '1. Visibilidad Ejecutiva Global y Exención de Equipo',
        steps: [
          'Como Socio, cuentas con acceso directo por defecto a todas las empresas, proyectos, servicios, reportes e historial de asistencia sin requerir asignación en un equipo operativo.',
          'En la cabecera de **Proyectos y Tiempos** monitoreas los 3 KPIs ejecutivos: **Colaboradores Activos (en vivo)**, **Proyectos en Observación (>= 80% de horas consumidas)** y **Eficiencia Global (%)**.',
        ],
      },
      {
        title: '2. Análisis de Rentabilidad Interna y Exportación de Reportes',
        steps: [
          'En **Informes** y en el reporte ejecutivo por proyecto (`ProjectExecutiveReportModal`), consulta el desglose de horas por colaborador y el **Costo Interno Total** calculado con `users/{uid}.hourlyCost`.',
          'Exporta los planes de trabajo y tiempos ejercidos a **Excel de 2 hojas** (`exportAuditPlanToExcel`) o a **PDF institucional**.',
        ],
      },
      {
        title: '3. Solicitudes de Alta de Nivel Gerencial y Aprobación Final',
        steps: [
          'Desde **Asistencia y Equipos -> Solicitar Alta de Usuario**, eres el único rol operativo autorizado para solicitar cuentas de nivel **Gerente** o **Socio**, además de **Supervisor** y **Colaborador**.',
          'En cualquier proyecto o en **Mis Tareas**, puedes ejecutar **`Finalizar Revisión`** o **Devolver a En Proceso** como instancia de aprobación superior.',
        ],
      },
      {
        title: '4. Auditoría en Bitácora de Movimientos',
        steps: [
          'Ingresa a **Bitácora de Movimientos** (`ExecutiveAuditLogView`) para auditar descargas de informes PDF/Excel, cambios presupuestales, relevos de colaboradores (`PROJECT_MEMBER_HANDOVER`), modificaciones de alcance y ajustes de asistencia.',
          'Puedes exportar los registros filtrados en formato CSV para respaldo ejecutivo.',
        ],
      },
    ],
    restrictions: [
      'No administras switches RBAC ni aprovisionamiento técnico directo de Firebase Auth (tareas exclusivas de TI Root).',
    ],
  },
  {
    id: 'rh',
    roleName: 'Manual de Recursos Humanos (RH)',
    badge: 'Lateral Nivel 2 • Capital Humano',
    accessScope:
      'Control estricto de puntualidad, asistencias, retardos, justificaciones e incidencias quincenales sobre los equipos asignados por TI, con bloqueo de datos operativos de clientes/proyectos.',
    navigationTabs: ['Hoja Quincenal', 'Auditoría Individual', 'Mi Asistencia / Check-in Facial'],
    sections: [
      {
        title: '1. Hoja Quincenal de Asistencias por Equipo',
        steps: [
          'Al entrar a tu panel (`RHDashboard`), se carga automáticamente la **Hoja Quincenal** en tiempo real desde la colección `attendance` de Firestore.',
          'Selecciona el año, mes, **1ª o 2ª Quincena** y filtra por equipo dentro de los grupos asignados a tu cuenta por TI (`assignedTeams`).',
          'Visualiza por cada colaborador y día: asistencias puntuales, retardos (`> 10 min`), faltas e incidencias justificadas, así como el total de horas trabajadas en el periodo.',
        ],
      },
      {
        title: '2. Regularización y Justificación de Inasistencias / Incidencias',
        steps: [
          'Haz clic sobre la celda del día con falta o incidencia dentro de la **Hoja Quincenal** para abrir el modal de resolución.',
          'Elige entre **Justificada** o **Injustificada**, selecciona el tipo oficial (*Incapacidad Médica IMSS*, *Vacaciones Autorizadas*, *Permiso Especial con Goce*, *Comisión Laboral*, *Permiso sin Goce*, *Fuerza Mayor*), ajusta el crédito de horas (ej. `8.0h`) y documenta la nota de respaldo.',
          'Cada ajuste se persiste y genera registro automático en auditoría.',
        ],
      },
      {
        title: '3. Auditoría Individual, Geocerca y Constancias Laborales',
        steps: [
          'Cambia a la pestaña **Auditoría Individual** (`RHIndividualAudit`), elige al colaborador y selecciona el rango de fechas (quincena actual, mes o personalizado) y el filtro de incidencias.',
          'Haz clic en un registro para abrir el **Drawer de Asistencia** (`UserAttendanceDrawer`), donde podrás inspeccionar la hora exacta de Check-in/Check-out, puntuación biométrica facial y ubicación registrada.',
          'Genera e imprime constancias laborales formales o exporta reportes quincenales en Excel.',
        ],
      },
    ],
    restrictions: [
      'Bloqueo estricto 403 en `firestore.rules` y en rutas (`/tasks`, `/clients`): no puedes visualizar nombres de empresas clientes, proyectos, tareas asignadas ni horas por proyecto.',
      'No tienes acceso al campo confidencial `Costo por Hora (MXN)` (`hourlyCost`).',
    ],
  },
  {
    id: 'ti',
    roleName: 'Manual de Administrador TI (Admin TI Root)',
    badge: 'Nivel 0 • Root del Sistema',
    accessScope:
      'Gobernanza total de seguridad RBAC, aprovisionamiento de cuentas con n8n, diagnóstico de infraestructura Firestore, normalización de base de datos, documentación técnica y control de versiones.',
    navigationTabs: [
      'Solicitudes de Alta',
      'Permisos y Equipos',
      'Bitácora de Movimientos',
      'Matriz RBAC',
      'Proyectos y Tareas',
      'Clientes y Empresas',
      'Diagnóstico de Sistema',
      'Documentación y Versiones',
    ],
    sections: [
      {
        title: '1. Bandeja de Solicitudes de Alta y Aprovisionamiento con n8n',
        steps: [
          'Revisa el contador en tiempo real en la pestaña **Solicitudes de Alta (N)** (`ITAccountRequestsView`), donde llegan las peticiones `pending_it` creadas por Gerente o Socio.',
          'Pulsa **`Procesar Alta`** para abrir el formulario **prellenado automáticamente** con nombre, apellidos, correo, rol solicitado y equipo destino.',
          'Pulsa **`Generar Clave Segura`** (ej. `RB-2026#X9mK`), cópiala si requieres respaldo, ajusta rol/costo por hora si aplica, y pulsa **`Dar de Alta y Notificar vía n8n`**.',
          'El sistema crea la cuenta en Firebase Auth usando la instancia secundaria `SecondaryAuth` (sin cerrar tu sesión TI), marca `mustChangePassword: true` en `users/{uid}`, envía el correo vía webhook n8n y registra `USER_PROVISIONED_BY_IT` en `audit_logs`.',
        ],
      },
      {
        title: '2. Gestión Centralizada en Permisos y Equipos (`Permisos RBAC`)',
        steps: [
          'En **Permisos y Equipos** (`UserPermissionsTable`), usa el botón **`Permisos RBAC`** en la columna final de cualquier usuario como único punto autorizado de edición (sin switches accidentales en la tabla).',
          'Dentro del modal puedes cambiar el **Rol**, asignar el **Equipo** (o múltiples equipos para RH/Gerente), personalizar los **11 permisos granulares**, capturar o actualizar el **`Costo por Hora (MXN)`**, o usar el botón de revocación de acceso.',
          'Al confirmar, los cambios se guardan en Firestore y se auditan automáticamente en `audit_logs` bajo `RBAC_UPDATE`.',
        ],
      },
      {
        title: '3. Mantenimiento, Diagnóstico y Catálogos',
        steps: [
          'En **Diagnóstico de Sistema**, audita en vivo la latencia a Firestore, lecturas/escrituras de sesión, peso por colección y vectores biométricos.',
          'Usa **`Sincronizar y Normalizar`** en la cabecera para alinear usuarios con `Equipo Prueba`, y reserva **`Reinicio Limpio (Clean Slate)`** únicamente para purgar datos de prueba y restablecer las 6 cuentas base.',
          'Verifica el catálogo de servicios (`service_catalog`) desde **Proyectos y Tareas** o consulta la **Matriz RBAC** y **Bitácora de Movimientos**.',
        ],
      },
      {
        title: '4. Documentación y Versiones (Exclusivo TI Root)',
        steps: [
          'Ingresa a la pestaña exclusiva **Documentación y Versiones** para auditar la evolución completa del sistema desde el primer commit (`Historial Completo Git + Agente`) y la línea de tiempo operativa de `audit_logs`.',
          'Consulta o descarga en **Markdown (`.md`)** y **PDF** tanto el **Manual Técnico Integral** como cualquiera de los **6 Manuales de Usuario por Perfil**.',
        ],
      },
    ],
    restrictions: [
      'La cuenta maestra `TI Root` no puede ser suspendida ni eliminada desde la tabla RBAC.',
      'Toda modificación de permisos y aprovisionamiento de cuentas debe quedar documentada en `audit_logs`.',
    ],
  },
];

export function generateRoleManualMarkdown(manual: RoleUserManual): string {
  const lines: string[] = [
    `# ${manual.roleName}`,
    '',
    `**Perfil:** ${manual.badge}`,
    `**Alcance:** ${manual.accessScope}`,
    `**Pestañas de Navegación:** ${manual.navigationTabs.join(' | ')}`,
    '',
  ];

  manual.sections.forEach((sec) => {
    lines.push(`## ${sec.title}`, '');
    sec.steps.forEach((step, idx) => {
      lines.push(`${idx + 1}. ${step}`);
    });
    lines.push('');
  });

  lines.push('## Restricciones y Controles de Seguridad', '');
  manual.restrictions.forEach((r) => {
    lines.push(`- ${r}`);
  });
  lines.push('');

  return lines.join('\n');
}

export function generateAllRolesManualsMarkdown(): string {
  const lines: string[] = [
    '# Compendio de Manuales Operativos por Perfil (6 Roles del Sistema)',
    '',
    'Guías paso a paso basadas en las rutas, permisos y controles reales del sistema.',
    '',
    '---',
    '',
  ];

  ROLE_USER_MANUALS.forEach((manual) => {
    lines.push(generateRoleManualMarkdown(manual), '---', '');
  });

  return lines.join('\n');
}
