export interface ManualBlock {
  subtitle: string;
  items: string[];
  codeSnippet?: string;
}

export interface ManualSection {
  id: string;
  code: string;
  title: string;
  summary: string;
  blocks: ManualBlock[];
}

export const IT_MANUAL_SECTIONS: ManualSection[] = [
  {
    id: 'architecture',
    code: '01',
    title: 'Mapa de Arquitectura y Flujo de Datos',
    summary:
      'Plataforma web empresarial en React 19 + TypeScript + Vite 8 orientada a tiempo real con Cloud Firestore, autenticación multi-instancia, reconocimiento facial en cliente, capa de normalización en español natural y flujos n8n.',
    blocks: [
      {
        subtitle: 'Flujo de Interacción y Capa de Compatibilidad',
        items: [
          'La aplicación web escucha cambios en tiempo real desde Cloud Firestore (`useLiveTeamTimers.ts`, `useOperationalCatalogSync`).',
          'La capa central `src/utils/normalizadorModelos.ts` y `src/utils/diccionarioAtributos.ts` traduce automáticamente las llaves existentes en Firestore (inglés o español) al estándar en español natural (`tiempoTranscurridoSegundos`, `costoPorHora`, `estatus`, `fechaVencimiento`, etc.), asegurando cero pérdida de datos.',
          'La autenticación primaria opera con Firebase Auth (`src/services/firebase.ts`). Al aprovisionar cuentas nuevas, TI emplea una instancia secundaria aislada (`SecondaryAuth`) para conservar su propia sesión activa.',
          'Al registrar entrada/salida o alternar tareas, los almacenes de estado persisten en Firestore (`attendance`, `active_timers`, `tasks`) y sincronizan pestañas locales abiertas.',
          'Para alta de personal y envío de credenciales temporales, `accountRequestService.ts` invoca el webhook de n8n (`VITE_N8N_INVITE_WEBHOOK_URL`).',
        ],
      },
      {
        subtitle: 'Árbol Principal de Módulos del Repositorio',
        items: [
          '`src/App.tsx`: Enrutador principal con guardias por rol y bloqueo de pantalla hasta completar carga de perfil o cambio obligatorio de contraseña (`debeCambiarContrasena`).',
          '`src/types/modelos.ts` y `src/utils/diccionarioAtributos.ts`: Definición oficial de entidades y diccionario de equivalencias entre Firestore y español natural.',
          '`src/utils/normalizadorModelos.ts`: Adaptadores bidireccionales de lectura y escritura para usuarios, equipos, empresas, proyectos, tareas, asistencia, solicitudes y bitácora.',
          '`src/services/`: Capa de integración con Firestore y servicios externos (`accountRequestService.ts`, `attendanceService.ts`, `auditLogger.ts`, `companyService.ts`, `facialBiometrics.ts`, `gamification.ts`, `githubChangelogService.ts`, `handoverService.ts`, `n8nWebhookService.ts`, `projectService.ts`, `rbac.ts`, `reportExportService.ts`, `serviceCatalogService.ts`, `taskService.ts`, `teamService.ts`, `userService.ts`).',
          '`src/features/`: Módulos agrupados por dominio funcional (`auth/`, `checkin/`, `projects/`, `manager/`, `rh/`, `ti/`, `audit/`, `history/`).',
        ],
      },
    ],
  },
  {
    id: 'firestore_dictionary',
    code: '02',
    title: 'Diccionario Completo de Base de Datos (Firestore)',
    summary:
      'Tabla unificada de equivalencias entre los atributos estándar en código (español natural) y las llaves de compatibilidad almacenadas en Cloud Firestore.',
    blocks: [
      {
        subtitle: 'Equivalencias por Módulo y Reglas de Persistencia',
        items: [
          'Todas las lecturas desde Firestore pasan por adaptadores compatibles que aceptan llaves históricas en inglés y llaves nuevas en español.',
          'Las escrituras conservan compatibilidad estricta con las reglas de seguridad vigentes en `firestore.rules` y los flujos de n8n.',
        ],
      },
    ],
  },
  {
    id: 'time_gamification_engine',
    code: '03',
    title: 'Motor de Tiempo, Asistencia y Gamificación',
    summary:
      'Detalle algorítmico de la medición inmutable de jornadas, cortes automáticos, ajustes manuales en horas y minutos (`Xh Ym`), costo interno y cálculo mensual de medallas.',
    blocks: [
      {
        subtitle: 'Cálculo de Tiempo en Vivo (`useImmutableTimer`) y Corte Nocturno 23:59 / 12h',
        items: [
          'El hook `useImmutableTimer` (`src/hooks/useTimer.ts`) calcula `tiempoTranscurridoSegundos`, `tiempoFormateado` y `tiempoCorto` (`Xh Ym`) mediante diferencia de marcas reales de tiempo descontando pausas.',
          'Tope máximo continuo de 12 horas (720 minutos): si se alcanza el límite, `truncado12h` congela el reloj automáticamente.',
          'El vigía en tiempo real (`CheckinPanel.tsx`) valida cada segundo el corte de 12 horas y el corte diario de las 23:59 hrs, activando `requiereRegularizacion` cuando corresponde.',
          'Al regresar, el modal de regularización exige capturar hora de salida real, motivo y distribución exacta en minutos enteros entre actividades antes de iniciar un nuevo turno.',
        ],
      },
      {
        subtitle: 'Ajustes Manuales (`DurationPicker`) y Costo Interno (`costoPorHora`)',
        items: [
          'En toda la interfaz de ajuste y cierre (`FinalizeTaskModal`, `EditTaskTimeModal`, `DurationPicker`), el tiempo se captura exclusivamente mediante **Horas** y **Minutos (`0–59`)** en formato **`Xh Ym`**, sin decimales visibles.',
          'Cada edición manual marca la tarea como `modificadoManualmente`, conserva el desglose por usuario (`horasPorUsuario`) y registra el movimiento en `audit_logs`.',
          'El atributo `costoPorHora` (compatibilidad Firestore: `hourlyCost`) es visible y editable únicamente para `TI`, `Socio` y `Gerente`. `Colaborador`, `Supervisor` y `RH` tienen bloqueo estricto.',
        ],
      },
      {
        subtitle: 'Sistema de Gamificación y Medallas Mensuales',
        items: [
          'Temporada mensual (`temporadaRango`): sincroniza en `users/{uid}` el rango público (`rangoActual`: Bronce, Plata, Oro o Diamante) y `puntosMensuales`.',
          'Reglas diarias (máximo 100 pts/día): **+30 pts** por puntualidad (tolerancia de 10 minutos), **+30 pts** por jornada completa (>= 8 horas) y **+40 pts** por tiempo medido en vivo.',
          'Si el colaborador realiza más de 2 ediciones manuales en el mismo día, se anula el bono diario de +40 pts de cronómetro en vivo.',
          'Escala oficial: **Bronce** (0–499 pts), **Plata** (500–999 pts), **Oro** (1,000–1,599 pts) y **Diamante** (1,600–2,000 pts).',
        ],
      },
    ],
  },
  {
    id: 'security_rbac_deploy',
    code: '04',
    title: 'Seguridad, Matriz RBAC, n8n y Despliegue',
    summary:
      'Reglas de Firestore (`firestore.rules`), gobernanza RBAC de 6 roles + Encargado, aprovisionamiento con n8n y protocolo de despliegue continuo.',
    blocks: [
      {
        subtitle: 'Seguridad en `firestore.rules` y Privacidad Biométrica',
        items: [
          'Uso de validación de identidad y rol combinado entre Custom Claims y perfil en `users/{uid}`.',
          'Regla anti-imágenes biométricas: bloquea cualquier intento de guardar fotografías faciales o cadenas base64; solo permite el vector numérico `descriptorFacial` (`faceDescriptor`) de 128 dimensiones.',
          'Bloqueo estricto para `RH`: impide la lectura y escritura en empresas, proyectos, tareas, registros de tiempo, catálogo de servicios y notificaciones operativas.',
          'Reglas de `audit_logs`: creación permitida a usuarios autenticados, lectura para `TI`, `Socio`, `Gerente` y `RH`, y modificación/eliminación exclusiva de `TI`.',
        ],
      },
      {
        subtitle: 'Matriz RBAC (6 Perfiles) y Designación Operativa Encargado',
        items: [
          '**Administrador TI (Nivel 0):** Consola TI completa (`Solicitudes de Alta`, `Permisos y Equipos`, `Bitácora de Movimientos`, `Matriz RBAC`, `Proyectos y Tareas`, `Clientes y Empresas`, `Diagnóstico de Sistema`, `Documentación y Versiones`).',
          '**Socio (Nivel 1):** Visibilidad ejecutiva global, análisis financiero con `costoPorHora`, `Bitácora de Movimientos`, aprobación final y solicitudes de alta.',
          '**Gerente (Nivel 2):** Administración de empresas, proyectos/servicios, planeación customizable, asignación de Encargados, relevos, informes con `costoPorHora` y `Asistencia y Equipos`.',
          '**Supervisor (Nivel 3):** Navegación enfocada en 3 pestañas (`Mi Asistencia`, `Mis Tareas`, `Proyectos y Tiempos`), creación de servicios propios y aprobación (`Finalizar Revisión`) o devolución de avances, sin acceso a costos.',
          '**Colaborador (Nivel 4):** Check-in/Check-out, cronómetro en vivo y `Mis Tareas`. Si se le designa como **Encargado** en un servicio (`idsEncargadosServicio`), puede revisar y reasignar actividades de sus colaboradores asignados.',
          '**Recursos Humanos (Lateral Nivel 2):** `Hoja Quincenal`, `Auditoría Individual` y su propia asistencia, aislado según `equiposAsignados`.',
        ],
      },
      {
        subtitle: 'Variables de Entorno (.env), n8n y Despliegue a Producción',
        items: [
          'Variables Firebase: `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`.',
          'Variables de integración: `VITE_N8N_INVITE_WEBHOOK_URL`, `VITE_GITHUB_OWNER` (`bytewisemx`), `VITE_GITHUB_REPO` (`checkin-rb`) y `VITE_GITHUB_TOKEN` (opcional).',
          'Despliegue continuo: `npm run deploy` ejecuta `prebuild` (`scripts/generate-full-history.js`), verifica tipos con `tsc -b`, compila con `vite build` y publica `dist` en GitHub Pages.',
        ],
      },
    ],
  },
];

export function generateTechnicalManualMarkdown(): string {
  const lines: string[] = [
    '# Manual Técnico Integral de Arquitectura y Operación — Consola Administrador TI',
    '',
    'Documento técnico generado con nomenclatura estandarizada en español natural.',
    '',
  ];

  IT_MANUAL_SECTIONS.forEach((sec) => {
    lines.push(`## ${sec.code}. ${sec.title}`, '', sec.summary, '');
    sec.blocks.forEach((blk) => {
      lines.push(`### ${blk.subtitle}`, '');
      blk.items.forEach((item) => {
        lines.push(`- ${item}`);
      });
      if (blk.codeSnippet) {
        lines.push('', '```text', blk.codeSnippet, '```');
      }
      lines.push('');
    });
  });

  return lines.join('\n');
}
