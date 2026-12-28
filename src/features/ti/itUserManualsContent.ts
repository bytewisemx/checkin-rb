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
    badge: 'Nivel 4 · Operativo',
    accessScope:
      'Ejecución diaria de jornada laboral, registro de tiempos en actividades asignadas en formato Xh Ym, envío de papeles de trabajo a revisión y seguimiento de medalla mensual.',
    navigationTabs: ['Mi Asistencia', 'Mis Tareas'],
    sections: [
      {
        title: '1. Registro de Entrada y Verificación Biométrica',
        steps: [
          'Inicia sesión con tu correo corporativo. Si es tu primer ingreso con clave temporal asignada por TI, el sistema solicitará definir tu contraseña personal (`debeCambiarContrasena`).',
          'En **Mi Asistencia**, revisa la disponibilidad de ubicación y biometría facial (si TI la activó, se validará tu coincidencia contra el vector `descriptorFacial` sin guardar fotografías).',
          'Pulsa **INICIAR** en el botón de cronómetro para comenzar tu turno; el contador continúa en segundo plano aunque recargues o cierres la pestaña.',
        ],
      },
      {
        title: '2. Selección Rápida de Actividad y Cronómetro en Vivo',
        steps: [
          'Con la jornada iniciada, selecciona la actividad en el selector **Iniciar o Cambiar Actividad** filtrado por Empresa, Servicio, Rubro y Actividad.',
          'También puedes iniciar o pausar el tiempo directamente desde cualquier tarjeta en **Mis Tareas** usando el botón circular de anillo progresivo de 10 horas.',
          'El tiempo registrado se acumula bajo tu identificador (`horasPorUsuario`) y mueve la tarjeta automáticamente a **En Proceso**.',
        ],
      },
      {
        title: '3. Envío a Revisión, Ajuste en Horas/Minutos y Notas',
        steps: [
          'Haz clic en una tarjeta para abrir el **Expediente de Tarea** y documentar avances o enlaces a papeles de trabajo (PT).',
          'Cuando concluyas una actividad, pulsa **Finalizar** para confirmar las horas y minutos exactos en formato `Xh Ym` (`DurationPicker`) sin decimales y enviar la actividad a **En Revisión**.',
          'Si requieres capturar una actividad imprevista sin cliente vinculado, utiliza el botón **Nueva Extraordinaria** en la cabecera del tablero.',
        ],
      },
      {
        title: '4. Cierre de Jornada, Corte 23:59 y Medallas Mensuales',
        steps: [
          'Al concluir el día, pulsa **Finalizar** en **Mi Asistencia** para confirmar la distribución de minutos trabajados entre tus actividades activas.',
          'Si olvidaste registrar salida y el reloj alcanzó las **23:59** o el límite de **12 horas**, al siguiente acceso aparecerá el modal de **Regularización de Jornada** para capturar tu hora real de salida.',
          'En el encabezado superior puedes consultar tu insignia mensual (**Bronce**, **Plata**, **Oro** o **Diamante**) y tu puntaje acumulado (`puntosMensuales`).',
        ],
      },
    ],
    restrictions: [
      'No tienes acceso a **Clientes y Empresas**, **Informes** financieros ni al atributo confidencial `costoPorHora`.',
      'Las actividades marcadas como no aplicables (`esAplicable: falso`) permanecen ocultas en tu tablero.',
      'Solo podrás aprobar o reasignar tareas de terceros si eres designado **Encargado** dentro de un servicio específico.',
    ],
  },
  {
    id: 'supervisor',
    roleName: 'Manual del Supervisor (y Rol Dinámico Encargado)',
    badge: 'Nivel 3 · Supervisión Operativa',
    accessScope:
      'Control de asistencia personal, ejecución y revisión de actividades, creación de servicios propios y liderazgo operativo en los proyectos donde participa o fue designado Encargado.',
    navigationTabs: ['Mi Asistencia', 'Mis Tareas', 'Proyectos y Tiempos'],
    sections: [
      {
        title: '1. Navegación Enfocada en 3 Pestañas',
        steps: [
          'Al iniciar sesión como Supervisor, el sistema abre en **Mi Asistencia** (tu propio registro de entrada/salida, cronómetro en vivo y calendario semanal).',
          'La segunda pestaña es **Mis Tareas**, dividida por proyectos mediante menú selector y columnas en **Pendientes**, **En Proceso**, **En Revisión** y **Finalizadas**.',
          'La tercera pestaña es **Proyectos y Tiempos**, filtrada exclusivamente a las empresas y servicios donde participas, eres Encargado o fuiste creador.',
        ],
      },
      {
        title: '2. Revisión de Papeles de Trabajo: Finalizar Revisión o Devolver',
        steps: [
          'En **Mis Tareas**, las tarjetas ubicadas en **En Revisión** o **Finalizadas** habilitan acciones de aprobación o retorno.',
          'Pulsa el icono de verificación azul (**Finalizar Revisión**) para agregar observaciones y cerrar la tarea al 100%, deteniendo cualquier cronómetro activo.',
          'Si el papel de trabajo requiere correcciones, pulsa **Devolver a En Proceso**, escribe el motivo obligatorio y la actividad regresará a ejecución con tu observación visible.',
        ],
      },
      {
        title: '3. Creación de Nuevos Servicios y Checklist de Aplicabilidad',
        steps: [
          'En **Proyectos y Tiempos**, pulsa **Nuevo Servicio** para elegir una plantilla del **Catálogo de Servicios de la Firma** o iniciar un **Servicio en Blanco**.',
          'Personaliza rubros, procedimientos, papeles de trabajo (PT) y presupuesto en horas, y define si aplicas el **Checklist de Actividades** desde el inicio o lo ajustas después.',
          'En el acordeón del servicio puedes reasignar responsables, ajustar presupuesto o ejecutar un **Relevo / Traspaso** desde la gestión de equipo.',
        ],
      },
    ],
    restrictions: [
      'No tienes acceso a **Asistencia y Equipos**, **Solicitudes de Alta**, **Bitácora de Movimientos** ni al directorio global de clientes.',
      'Nunca puedes visualizar ni editar el campo confidencial `costoPorHora` (MXN).',
    ],
  },
  {
    id: 'gerente',
    roleName: 'Manual del Gerente',
    badge: 'Nivel 2 · Dirección Operativa',
    accessScope:
      'Administración integral de cartera de empresas, servicios/proyectos, asignación de Encargados, supervisión de asistencia de equipos, solicitud de altas e informes con costos internos.',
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
          'En **Proyectos y Tiempos**, filtra por empresa cliente mediante las pestañas superiores o registra un nuevo cliente con **Nueva Empresa**.',
          'Crea servicios desde el **Catálogo de Servicios** o en blanco, ajustando rubros, actividades, `horasPresupuestadas` y aplicabilidad.',
          'Consulta el cajón lateral de **Detalles del Proyecto** para revisar avances presupuestales, equipo asignado y ajustes manuales registrados.',
        ],
      },
      {
        title: '2. Asignación de Encargados y Relevo de Colaboradores',
        steps: [
          'Desde **Gestionar Equipo** en cada servicio, asigna colaboradores o supervisores y designa **Encargados** (`idsEncargadosServicio`) junto con su mapa de revisión (`mapaSupervisionEncargados`).',
          'Cuando un integrante salga de un proyecto, utiliza **Relevar / Traspasar** para transferir actividades pendientes preservando intactas sus horas históricas en `horasPorUsuario`.',
        ],
      },
      {
        title: '3. Asistencia y Equipos, Asistencia General y Solicitudes de Alta',
        steps: [
          'En **Asistencia y Equipos**, alterna entre **Miembros Activos**, **Asistencia General** (con filtros de periodo, puntualidad y exportación a Excel) e **Invitaciones Enviadas**.',
          'Pulsa el botón flotante **Solicitar Alta de Usuario** para enviar a TI la petición de una nueva cuenta de **Colaborador** o **Supervisor**.',
          'Edita el campo confidencial `costoPorHora` (MXN) desde la tarjeta desplegable de cada integrante.',
        ],
      },
      {
        title: '4. Informes Ejecutivos y Aprobación de Tareas',
        steps: [
          'En **Informes**, cruza horas invertidas contra el presupuesto y el costo interno por hora con exportación a Excel y PDF institucional.',
          'Audita tareas en revisión mediante **Finalizar Revisión** o **Devolver a En Proceso**.',
        ],
      },
    ],
    restrictions: [
      'La **Bitácora de Movimientos** global completa y el panel de permisos RBAC están reservados para Socio y Administrador TI.',
      'No puedes modificar roles del sistema ni eliminar registros de auditoría.',
    ],
  },
  {
    id: 'socio',
    roleName: 'Manual del Socio',
    badge: 'Nivel 1 · Jefatura y Dirección',
    accessScope:
      'Visibilidad ejecutiva global multi-equipo sin requerir asignación manual, análisis financiero de horas vs. costo por hora, auditoría de movimientos y aprobación superior.',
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
        title: '1. Visibilidad Ejecutiva Global',
        steps: [
          'Tienes acceso directo a todas las empresas, proyectos, servicios, tableros de asistencia e informes sin requerir asignación en un equipo operativo.',
          'Supervisa los indicadores superiores de **Colaboradores Activos**, **Proyectos en Observación** y **Eficiencia Global**.',
        ],
      },
      {
        title: '2. Análisis de Rentabilidad y Exportación de Reportes',
        steps: [
          'En **Informes** y en el reporte ejecutivo por proyecto, consulta el desglose de horas ejercidas por colaborador y su costo interno (`costoPorHora`).',
          'Descarga planes de trabajo y reportes ejecutivos en Excel o PDF institucional.',
        ],
      },
      {
        title: '3. Solicitudes de Alta Gerencial y Auditoría',
        steps: [
          'Desde **Asistencia y Equipos**, puedes solicitar cuentas de nivel **Gerente** o **Socio**, además de **Supervisor** y **Colaborador**.',
          'Ingresa a **Bitácora de Movimientos** para consultar eventos críticos de permisos, cambios presupuestales, relevos y regularizaciones de jornada.',
        ],
      },
    ],
    restrictions: [
      'El aprovisionamiento técnico de cuentas en Firebase Auth y la matriz de permisos RBAC corresponden exclusivamente al Administrador TI.',
    ],
  },
  {
    id: 'rh',
    roleName: 'Manual de Recursos Humanos (RH)',
    badge: 'Lateral Nivel 2 · Capital Humano',
    accessScope:
      'Control de puntualidad, asistencias, retardos, justificaciones e incidencias quincenales sobre los equipos asignados por TI (`equiposAsignados`), con bloqueo total de datos operativos de clientes y proyectos.',
    navigationTabs: ['Hoja Quincenal', 'Auditoría Individual', 'Mi Asistencia'],
    sections: [
      {
        title: '1. Hoja Quincenal de Asistencias por Equipo',
        steps: [
          'Consulta la **Hoja Quincenal** actualizada en tiempo real desde la colección `attendance` de Firestore.',
          'Filtra por año, mes, quincena y equipo dentro de tus `equiposAsignados` para revisar asistencias puntuales, retardos y faltas.',
        ],
      },
      {
        title: '2. Regularización y Justificación de Incidencias',
        steps: [
          'Haz clic sobre cualquier celda con incidencia para capturar el tipo oficial de justificación, ajustar el crédito de tiempo y guardar la nota de respaldo.',
          'Cada regularización queda documentada automáticamente en auditoría.',
        ],
      },
      {
        title: '3. Auditoría Individual, Historial y Constancias',
        steps: [
          'En **Auditoría Individual**, selecciona al colaborador y rango de fechas para abrir su **Historial de Asistencia** con mapa de marcación y porcentaje de validación facial.',
          'Emite constancias laborales o exporta los concentrados quincenales a Excel.',
        ],
      },
    ],
    restrictions: [
      'Bloqueo estricto en reglas de seguridad y navegación: no tienes acceso a empresas clientes, proyectos, tareas ni horas por servicio.',
      'Nunca puedes visualizar ni modificar el campo confidencial `costoPorHora` (MXN).',
    ],
  },
  {
    id: 'ti',
    roleName: 'Manual de Administrador TI',
    badge: 'Nivel 0 · Administración del Sistema',
    accessScope:
      'Gobernanza total de seguridad RBAC, aprovisionamiento de cuentas con n8n, diagnóstico de infraestructura Firestore, normalización de datos, documentación técnica y control de versiones.',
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
        title: '1. Bandeja de Solicitudes de Alta y Aprovisionamiento',
        steps: [
          'Revisa las peticiones pendientes en **Solicitudes de Alta** enviadas por Gerencia o Socio.',
          'Pulsa **Procesar Alta** para abrir el formulario prellenado, genera la contraseña temporal segura y confirma para crear la cuenta con instancia secundaria aislada y notificar vía n8n.',
          'La cuenta se guarda marcando `debeCambiarContrasena` como verdadero para forzar el cambio en el primer inicio de sesión.',
        ],
      },
      {
        title: '2. Gestión Centralizada de Permisos RBAC y Equipos',
        steps: [
          'En **Permisos y Equipos**, utiliza exclusivamente el botón **Permisos RBAC** de cada usuario para editar `rol`, `idEquipo`, `equiposAsignados`, excepciones de módulos y `costoPorHora`.',
          'Cada modificación exige confirmación explícita y queda registrada automáticamente en la **Bitácora de Movimientos**.',
        ],
      },
      {
        title: '3. Diagnóstico, Normalización y Control de Versiones',
        steps: [
          'En **Diagnóstico de Sistema**, supervisa latencia a Firestore, lecturas/escrituras de sesión y estado de colecciones.',
          'En **Documentación y Versiones**, consulta el **Historial de Commits**, la **Bitácora Operativa**, el **Manual Técnico** y los **Manuales por Perfil**, con exportación en Markdown (`.md`) y PDF.',
        ],
      },
    ],
    restrictions: [
      'La cuenta maestra TI no puede ser suspendida ni eliminada desde la tabla de permisos.',
      'Todo cambio de permisos, equipos o aprovisionamiento debe conservar trazabilidad en la bitácora de auditoría.',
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
    'Guías paso a paso con nomenclatura estandarizada en español natural.',
    '',
    '---',
    '',
  ];

  ROLE_USER_MANUALS.forEach((manual) => {
    lines.push(generateRoleManualMarkdown(manual), '---', '');
  });

  return lines.join('\n');
}
