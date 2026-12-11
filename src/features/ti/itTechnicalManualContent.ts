export interface ManualSection {
  id: string;
  code: string;
  title: string;
  summary: string;
  blocks: Array<{
    subtitle: string;
    items: string[];
  }>;
}

export const IT_MANUAL_SECTIONS: ManualSection[] = [
  {
    id: 'stack',
    code: '01',
    title: 'Arquitectura y Stack Tecnológico',
    summary:
      'Plataforma SPA empresarial orientada a tiempo real con persistencia atómica en Cloud Firestore, autenticación multi-sesión aislada y automatización de notificaciones.',
    blocks: [
      {
        subtitle: 'Frontend y Estado Operativo',
        items: [
          'React 19 + TypeScript + Vite 8 (compilación con verificación estricta `tsc -b && vite build`).',
          'Tailwind CSS v4 en paleta azul corporativa (`blue-700`, `blue-800`, `slate-900`, `bg-white`).',
          'Zustand con persistencia selectiva local y sincronización en tiempo real mediante `onSnapshot` y `BroadcastChannel`.',
          'Reconocimiento facial biométrico en cliente mediante `@vladmandic/face-api` (vectores numéricos de 128 dimensiones; prohibido almacenar imágenes fotográficas).',
        ],
      },
      {
        subtitle: 'Backend, Base de Datos y Seguridad',
        items: [
          'Firebase Authentication con instancia primaria para la sesión operativa e instancia secundaria aislada (`SecondaryAuth`) para que TI Root dé de alta cuentas sin perder su sesión activa.',
          'Cloud Firestore con reglas RBAC granulares en `firestore.rules` (lecturas aisladas por rol, equipo y asignación; bloqueo 403 estricto de clientes/proyectos para RH).',
          'Corte diario automático de cronómetros y jornadas a las 23:59 (Zona México `America/Mexico_City`) con respaldo en `active_timers` y `attendance`.',
        ],
      },
      {
        subtitle: 'Automatización y Despliegue',
        items: [
          'Integración con Webhook de n8n (`VITE_N8N_INVITE_WEBHOOK_URL`) para envío de credenciales temporales y avisos institucionales (`account_ready_credentials`).',
          'Hosting estático en GitHub Pages (`gh-pages -d dist` sobre rama `gh-pages`, base `/checkin-rb/`).',
          'Generación automática de `public/github-changelog.json` en fase `prebuild` para disponibilidad offline del historial de versiones.',
        ],
      },
    ],
  },
  {
    id: 'firestore',
    code: '02',
    title: 'Modelo de Colecciones en Cloud Firestore',
    summary:
      'Esquema documental normalizado para operación concurrente de múltiples equipos, trazabilidad inmutable de tiempos y control presupuestal por servicio.',
    blocks: [
      {
        subtitle: 'Identidad, Estructura y Aprovisionamiento',
        items: [
          '`users/{uid}`: Perfil oficial (`firstName`, `lastName`, `name`, `email`, `role`, `teamId`, `teamIds`, `assignedTeams`, `modules`, `granularPermissions`, `mustChangePassword`, `hourlyCost` privado).',
          '`teams/{teamId}`: Equipos de práctica con `leaderId`, `memberIds` y jerarquía organizacional (`Equipo Prueba` / `team-prueba-01` por defecto).',
          '`account_requests/{requestId}`: Solicitudes de alta emitidas por Gerente/Socio en estado `pending_it` hasta ser aprovisionadas por TI (`completed`).',
        ],
      },
      {
        subtitle: 'Catálogos, Servicios y Actividades',
        items: [
          '`companies/{companyId}` (y compatibilidad `clients`): Cartera de empresas clientes, datos fiscales, fechas de inicio/renovación y logotipo.',
          '`service_catalog/{catalogId}`: Plantillas maestras de servicios con sus rubros, actividades, papeles de trabajo (PT) y horas estimadas.',
          '`projects/{projectId}`: Servicios contratados por empresa con `assignedUserIds`, `serviceLeadIds`, `supervisedByMap`, `readonlyHistoricalUserIds`, `handoverHistory` y subcolección `handovers/{handoverId}`.',
          '`tasks/{taskId}`: Actividades operativas vinculadas por `projectId` y `companyId`, con `isApplicable` (checklist de alcance), `hoursByUser` (historial protegido por colaborador), `manualAdjustment`, `reviewedBy` y `handoverHistory`.',
        ],
      },
      {
        subtitle: 'Asistencia, Cronómetro y Auditoría',
        items: [
          '`attendance/{attendanceId}` / `attendance_records` / `checkins`: Registros de entrada, salida, geocerca, incidencias y regularizaciones RH.',
          '`active_timers/{userId}`: Estado en vivo del cronómetro activo por usuario (sincronizado en tiempo real para supervisión).',
          '`audit_logs/{logId}`: Bitácora cronológica inmutable con `eventType` / `actionType`, `module`, `actorId`, `targetResource`, `previousValue`, `newValue`, `metadata` y `createdAt`.',
        ],
      },
    ],
  },
  {
    id: 'rbac',
    code: '03',
    title: 'Matriz de Roles, Reglas RBAC y Figura de Encargado',
    summary:
      'Control de acceso jerárquico de 6 perfiles corporativos más la designación operativa dinámica de Encargado dentro de cada servicio.',
    blocks: [
      {
        subtitle: 'Alcance por Perfil Corporativo',
        items: [
          '`TI Root (ti)`: Nivel 0. Acceso maestro exclusivo a Consola TI, gestión de permisos RBAC, aprovisionamiento de cuentas, diagnóstico de sistema, normalización de BD y Documentación/Versiones.',
          '`Socio (socio)`: Nivel 1. Visibilidad ejecutiva global de cartera, proyectos, bitácora de auditoría, costo interno (`hourlyCost`) e informes financieros.',
          '`Gerente (gerente)`: Nivel 2 operativo. Gestión de empresas, creación y supervisión de servicios/equipos, solicitudes de alta, revisión final y consulta de `hourlyCost`.',
          '`Supervisor (supervisor)`: Nivel 3. Navegación enfocada (`Mi Asistencia`, `Mis Tareas`, `Proyectos y Tiempos`), creación y liderazgo de servicios propios, revisión y devolución de avances. Sin acceso a `hourlyCost`.',
          '`Colaborador (colaborador)`: Nivel 4. Check-in, cronómetro en vivo, tablero `Mis Tareas` y registro de avance/notas. Sin acceso a costos internos.',
          '`RH (rh)`: Lateral Nivel 2. Gestión exclusiva de asistencias, incidencias y quincenas de equipos asignados; bloqueo 403 estricto sobre clientes, proyectos, tareas y `hourlyCost`.',
        ],
      },
      {
        subtitle: 'Designación Dinámica: Encargado del Servicio',
        items: [
          'El atributo `Encargado` no es un rol estático de cuenta, sino una designación por servicio (`projects/{projectId}.serviceLeadIds`) asignable a un `Colaborador` o `Supervisor`.',
          'Mediante `supervisedByMap`, cada `Encargado` puede revisar papeles de trabajo (PT), aprobar (`Finalizar Revisión`), devolver actividades (`Devolver a En Proceso`) y reasignar responsables de los colaboradores bajo su cargo en ese servicio.',
          'Al ejecutar un **Relevo / Traspaso de Colaborador**, las horas históricas en `hoursByUser` permanecen congeladas bajo el usuario saliente y nunca se transfieren al relevo.',
        ],
      },
    ],
  },
  {
    id: 'maintenance',
    code: '04',
    title: 'Protocolos de Mantenimiento y Operación TI',
    summary:
      'Procedimientos estándar de TI Root para aprovisionamiento seguro, carga de catálogos, respaldo de reglas y configuración de entorno.',
    blocks: [
      {
        subtitle: 'Aprovisionamiento de Cuentas (Solicitudes de Alta + n8n)',
        items: [
          '1. Gerente o Socio registra la solicitud en *Asistencia y Equipos -> Solicitar Alta de Usuario* (crea documento `pending_it` en `account_requests`).',
          '2. TI Root revisa el contador en tiempo real en *Solicitudes de Alta (N)* y pulsa **Procesar Alta** para prellenar los datos.',
          '3. Generar contraseña temporal segura, ajustar RBAC o `Costo por Hora (MXN)` si aplica, y pulsar **Dar de Alta y Notificar vía n8n**.',
          '4. El sistema crea la cuenta vía `SecondaryAuth` (sin cerrar la sesión TI), dispara el webhook n8n con las credenciales y obliga el cambio de contraseña en el primer inicio (`mustChangePassword: true`).',
        ],
      },
      {
        subtitle: 'Catálogo de Servicios y Saneamiento de BD',
        items: [
          'El catálogo de 4 servicios oficiales se siembra automáticamente en `service_catalog` al inicializar; ante actualizaciones estructurales, verificar desde *Proyectos y Tareas -> Nuevo Servicio*.',
          '**Sincronizar y Normalizar:** Unifica la colección `teams` preservando `Equipo Prueba` (`team-prueba-01`) y alinea referencias de usuarios.',
          '**Reinicio Limpio (Clean Slate):** Operación destructiva controlada exclusiva para ambientes de prueba; vacía colecciones operativas y restaura las 6 cuentas oficiales base.',
        ],
      },
      {
        subtitle: 'Respaldo de Reglas de Seguridad y Variables de Entorno (.env)',
        items: [
          'Respaldar y desplegar siempre `firestore.rules` mediante `firebase deploy --only firestore:rules` tras modificar permisos de colecciones.',
          'Variables requeridas en `.env`: `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`.',
          'Variables de integración y control de versiones: `VITE_N8N_INVITE_WEBHOOK_URL`, `VITE_GITHUB_OWNER`, `VITE_GITHUB_REPO` y `VITE_GITHUB_TOKEN` (opcional si el repositorio es privado).',
        ],
      },
    ],
  },
];

export function generateTechnicalManualMarkdown(): string {
  const lines: string[] = [
    '# Manual Técnico y Arquitectura del Sistema — Consola Administrador TI (Root)',
    '',
    'Documento de referencia técnica exclusiva para el perfil **Administrador TI (`ti`)**.',
    '',
  ];

  IT_MANUAL_SECTIONS.forEach((section) => {
    lines.push(`## ${section.code}. ${section.title}`, '', section.summary, '');
    section.blocks.forEach((blk) => {
      lines.push(`### ${blk.subtitle}`, '');
      blk.items.forEach((item) => {
        lines.push(`- ${item}`);
      });
      lines.push('');
    });
  });

  return lines.join('\n');
}
