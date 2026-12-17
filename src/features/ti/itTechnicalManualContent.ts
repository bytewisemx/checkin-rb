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
      'Plataforma SPA empresarial en React 19 + TypeScript + Vite 8 orientada a tiempo real con Cloud Firestore, Firebase Auth multi-instancia, reconocimiento facial vectorial en cliente y webhooks de n8n.',
    blocks: [
      {
        subtitle: 'Diagrama Textual de Interacción y Flujo de Datos',
        items: [
          'El cliente web (React 19 + Zustand + Tailwind CSS v4) escucha cambios en tiempo real vía `onSnapshot` desde Cloud Firestore (`useLiveTeamTimers.ts`, `useOperationalCatalogSync`).',
          'La autenticación primaria opera con Firebase Auth (`src/services/firebase.ts`). Al aprobar cuentas nuevas, TI usa una app secundaria aislada (`SecondaryAuth`) para no perder su propia sesión activa.',
          'Al registrar Check-in/Check-out o cambiar de tarea, `useCheckinStore` y `useRayonerStore` persisten en Firestore (`attendance`, `active_timers`, `tasks`) y sincronizan pestañas locales vía `BroadcastChannel`.',
          'Para alta de personal y envío de credenciales temporales, `accountRequestService.ts` invoca por HTTP POST el webhook de n8n (`VITE_N8N_INVITE_WEBHOOK_URL`).',
        ],
        codeSnippet: `[Navegador React 19 + Vite 8 + Tailwind v4]
   │
   ├── Estado Local + Persistencia ──▶ Zustand (useCheckinStore, useRayonerStore, useAuditStore, useTeamStore)
   │                                    └── localStorage + BroadcastChannel ('rayoner_realtime_sync')
   │
   ├── Biometría Facial Local ───────▶ @vladmandic/face-api (vectores 128D; cero fotos almacenadas)
   │
   ├── Motor de Tiempo 23:59 / 12h ──▶ useImmutableTimer (startTimeMs - pauses)
   │                                    └── Vigía 1s en CheckinPanel -> triggerDailyCutoff -> SessionRegularizationModal
   │
   ├── Autenticación Aislada ────────▶ Firebase Auth (Primaria) + initializeApp(config, 'SecondaryAuth') para TI
   │
   ├── Base de Datos Tiempo Real ────▶ Cloud Firestore (onSnapshot + writeBatch atómico <= 380 ops/lote)
   │
   └── Notificaciones / Correo ──────▶ n8n Webhook POST (account_ready_credentials / invite_created)`,
      },
      {
        subtitle: 'Árbol Principal de Módulos del Repositorio',
        items: [
          '`src/App.tsx`: Enrutador SPA (`BrowserRouter basename={import.meta.env.BASE_URL}`) con guardias `PrivateRoute`, `TIAdminRoute`, `ClientsDirectoryRoute`, `ModuleProtectedRoute` y bloqueo `isProfileLoading` / `mustChangePassword`.',
          '`src/services/`: Capa de integración real con Firestore y APIs externas (`accountRequestService.ts`, `attendanceService.ts`, `auditLogger.ts`, `companyService.ts`, `facialBiometrics.ts`, `gamification.ts`, `githubChangelogService.ts`, `handoverService.ts`, `n8nWebhookService.ts`, `projectService.ts`, `rbac.ts`, `reportExportService.ts`, `serviceCatalogService.ts`, `taskService.ts`, `teamService.ts`, `userService.ts`).',
          '`src/features/`: Módulos por dominio (`auth/`, `checkin/`, `projects/`, `manager/`, `rh/`, `ti/`, `audit/`, `history/`).',
          '`backend/` y `vite.config.ts`: Middleware RBAC local de respaldo en Vite y rutas legacy de referencia (`authorizeRole.js`, `clients.js`, `reports.js`, `tasks.js`, `users.js`).',
        ],
      },
    ],
  },
  {
    id: 'firestore_dictionary',
    code: '02',
    title: 'Diccionario Completo de Base de Datos (Firestore)',
    summary:
      'Esquema real de colecciones, llaves de cruce, tipos de datos y subcolecciones utilizadas en Cloud Firestore y verificadas en el código fuente.',
    blocks: [
      {
        subtitle: 'Colecciones de Identidad, Equipos y Aprovisionamiento',
        items: [
          '`users/{uid}`: Campos `uid`, `firstName`, `lastName`, `name` (string), `email` (minúsculas), `role` (`TI | Socio | Gerente | Supervisor | RH | Colaborador`), `teamId` (string | null), `teamIds` (string[]), `assignedTeams` (string[] para RH), `supervisorId`, `gerenteId`, `modules` (`UserModules`), `granularPermissions` (`UserGranularPermissions`), `mustChangePassword` (boolean), `hourlyCost` (number confidencial), `faceDescriptor` (number[128] | null), `currentRank`, `monthlyPoints`, `rankSeason`, `status` (`active | inactive`).',
          '`teams/{teamId}`: Campos `id`, `code`, `name`, `leaderId` (string), `leaderName`, `leaderRole`, `memberIds` (string[]), `gerenteId`, `status` (`active | inactive`), `description`. Llave base oficial: `team-prueba-01` ("Equipo Prueba").',
          '`account_requests/{requestId}`: Campos `firstName`, `lastName`, `fullName`, `email`, `requestedRole`, `teamId`, `teamName`, `status` (`pending_it | completed`), `requestedBy` (`{ uid, name, role }`), `createdAt`, `completedAt`, `provisionedUid`.',
          '`invitations/{token}`: Esquema previo/complementario con `token`, `email`, `targetRole`, `teamId`, `teamName`, `supervisorId`, `status` (`pending | accepted | revoked | expired`), `expiresAt`.',
        ],
      },
      {
        subtitle: 'Colecciones de Cartera, Catálogo, Proyectos y Tareas',
        items: [
          '`companies/{companyId}` (y compatibilidad `clients/{clientId}`): Campos `id`, `name`, `commercialName`, `code`, `logoUrl` (<= 2MB), `taxId`, `taxRegime`, `industry`, `fiscalAddress`, `contactName`, `contactEmail`, `startDate`, `renewalDate`, `createdBy`, `status` (`active | inactive`).',
          '`service_catalog/{catalogId}` (y `service_templates/{templateId}`): Plantillas maestras (`service_auditoria_estados_financieros_2026`, `service_dictamen_fiscal_imss`, `service_revision_limitada`, `service_consultoria_control_interno`) con `rubros[]`, `activities[]`, `budgetedHours`, `papelTrabajo`, `fase`.',
          '`projects/{projectId}`: Campos `id`, `clientId`, `companyId`, `name`, `code`, `leadUserId`, `leadUserName`, `managerId`, `partnerId`, `gerenteId`, `supervisorId`, `teamId`, `teamIds[]`, `assignedToIds[]`, `assignedUserIds[]`, `assignedUserEmails[]`, `serviceLeadIds[]` (Encargados), `supervisedByMap` (`Record<string, string>`), `readonlyHistoricalUserIds[]`, `handoverHistory[]`, `totalBudgetHours`, `plannedMinutes`, `createdBy`, `isActive`.',
          'Subcolección `projects/{projectId}/handovers/{handoverId}`: Actas digitales inmutables de relevo con `fromUserId`, `fromUserName`, `toUserId`, `toUserName`, `handoverDate`, `notes`, `frozenHoursOfOutgoing`, `transferredActivitiesCount`, `transferredTaskIds[]`, `outgoingAccessMode` (`readonly_historical | removed`), `executedByUid`.',
          '`tasks/{taskId}`: Campos `id`, `title`, `name`, `projectId`, `companyId`, `teamId`, `teamIds[]`, `assignedToId`, `assignedToIds[]`, `assignedUserIds[]`, `assignedToEmail`, `leadUserId`, `leadUserName`, `status` (`pending | progress | in_progress | review | completed`), `reviewStatus` (`pending | staff_pt_done | lead_reviewed | completed`), `reviewedBy`, `reviewedAt`, `reviewNotes`, `supervisorReviewNote`, `isApplicable` (boolean), `plannedMinutes`, `loggedMinutes`, `budgetedHours`, `actualHours`, `totalActualHours`, `hoursByUser` (`Record<string, number>`), `isManuallyModified`, `manualAdjustment`, `handoverHistory[]`, `notes[]`, `rubro`, `rubroNumber`, `procedimiento`, `papelTrabajo`, `fase`, `isExtraordinary`.',
        ],
      },
      {
        subtitle: 'Colecciones de Tiempo, Asistencia, Auditoría y Borradores Locales',
        items: [
          '`attendance/{attendanceId}` (y compatibilidad `checkins/{checkinId}`): Campos `id`, `userId`, `userName`, `userEmail`, `teamId`, `date` (YYYY-MM-DD), `checkIn` (`{ timestamp, timestampMs, lat, lng, locationLabel, facialMatch, confidenceScore }`), `checkOut` (`{ timestamp, timestampMs, ... }` | null), `pauses[]`, `totalMinutes`, `status` (`active | completed | truncated_12h | pending_regularization | pending_checkout_regularization`), `requiresRegularization`, `cutoffType` (`12h | 23:59`), `isLate`, `minutesLate`, `regularizedBy`, `regularizedAt`.',
          '`active_timers/{userId}`: Estado en vivo del cronómetro actual (`userId`, `userName`, `taskId`, `taskName`, `projectId`, `projectName`, `clientName`, `startedAtMs`, `accumulatedSeconds`, `isRunning`).',
          '`time_logs/{logId}` y `time_adjustments_log/{adjId}`: Respaldos de intervalos y bitácora detallada de ediciones manuales de tiempo.',
          '`audit_logs/{logId}`: Eventos inmutables con `eventType`, `actionType`, `module`, `actorId`, `actorName`, `actorRole`, `performedBy`, `targetResource`, `targetEntity`, `details`, `description`, `previousValue`, `newValue`, `metadata`, `createdAt` (`serverTimestamp`).',
          'Borradores locales (`drafts`): Los borradores de estructura de servicio y sesiones no enviadas se almacenan localmente vía Zustand `persist` (`localStorage`: `checkin-rb-storage`, `rayoner-project-storage`, `checkin-rb-audit-logs-v1`, `rb_active_task_id_*`).',
        ],
      },
    ],
  },
  {
    id: 'time_gamification_engine',
    code: '03',
    title: 'Motor de Tiempo, Asistencia y Gamificación',
    summary:
      'Detalle algorítmico exacto de la medición inmutable de jornadas, cortes automáticos, ajustes manuales con auditoría, costo interno y cálculo mensual de medallas.',
    blocks: [
      {
        subtitle: 'Cálculo de Horas Vivas (`useImmutableTimer`) y Corte Nocturno 23:59 / 12h',
        items: [
          'El hook `useImmutableTimer` (`src/hooks/useTimer.ts`) calcula el tiempo transcurrido mediante diferencia de timestamps reales: `nowMs - startTimeMs - totalPauseMs`. Así, cerrar la pestaña o recargar (`F5`) nunca detiene ni reinicia el conteo.',
          'Tope duro de 12 horas continuas (`MAX_CONTINUOUS_SHIFT_MINUTES = 720` minutos): si se alcanzan 12h 00m, el reloj se congela automáticamente.',
          'Vigía en tiempo real (`CheckinPanel.tsx`): cada segundo valida dos cortes automáticos: 1) Exceder 720 minutos (`12h`), y 2) Alcanzar las `23:59:00` del día del check-in (`23:59`). Al dispararse `triggerDailyCutoff`, marca la jornada como `requiresRegularization: true` y congela la hora en `cutoffDate`.',
          'Al volver a ingresar, `SessionRegularizationModal` exige capturar la hora real de salida (<= 23:59 del mismo día), motivo obligatorio y distribución exacta en minutos enteros (`validateShiftTimeDistribution`) entre tareas reales o extraordinarias antes de continuar.',
        ],
      },
      {
        subtitle: 'Ajustes Manuales (`Modificado de manera manual`) y Costo Interno (`hourlyCost`)',
        items: [
          'Desde `TaskDetailDrawer` o `Mis Tareas`, `adjustTaskTimeManually` -> `adjustTaskTimeInFirestore` actualiza `loggedMinutes`, `totalActualHours` y `hoursByUser[uid]` en `tasks/{taskId}`.',
          'Marca la tarea con `isManuallyModified: true` y `manualAdjustment: { previousSeconds, adjustedSeconds, reason, modifiedByUid, modifiedByName, modifiedAt }`, desplegando la etiqueta visible **"Modificado de manera manual"**.',
          'Simultáneamente escribe el historial en `time_adjustments_log` y en `audit_logs` con evento `MANUAL_TIME_EDIT`.',
          'Costo por hora (`hourlyCost`): se guarda en `users/{uid}` únicamente editable/visible para `TI`, `Socio` y `Gerente` (`canEditHourlyCost` / `canViewExecutiveInternalCosts`). Los roles `Colaborador`, `Supervisor` y `RH` tienen bloqueo estricto y nunca ven datos monetarios.',
        ],
      },
      {
        subtitle: 'Sistema de Gamificación y Medallas Mensuales (`gamification.ts`)',
        items: [
          'Temporada mensual (`YYYY-MM`): se reinicia al cambiar de mes (`checkAndResetSeason`) y sincroniza el rango público del usuario en `users/{uid}` (`currentRank`, `monthlyPoints`, `rankSeason`) vía `syncUserMonthlyRankToFirestore`.',
          'Reglas diarias acumulables (máximo 100 pts/día, tope 2,000 pts/mes sobre ~20 días hábiles): **+30 pts** por Puntualidad (llegada hasta 10 min de tolerancia respecto a `expectedEntryTime` `09:00`), **+30 pts** por Jornada Completa (>= 480 minutos / 8h), y **+40 pts** por Tiempo en Vivo.',
          'Penalización automática: si el usuario realiza **más de 2 ediciones manuales en el mismo día** (`manualEdits > 2`), se anula el bono diario de `+40 pts` de tiempo en vivo.',
          'Escala oficial de insignias: **Bronce** (`0–499 pts`), **Plata** (`500–999 pts`), **Oro** (`1,000–1,599 pts`) y **Diamante** (`1,600–2,000 pts`).',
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
          'Uso de `getEffectiveUid()` y `getUserRoleLower()` combinando Custom Claims y mapeo determinístico de cuentas base (`demo_ti`, `demo_socio`, `demo_gerente`, `demo_rh`, `demo_supervisor`, `demo_colaborador`) para evitar lecturas en cascada.',
          'Regla `hasNoBiometricImages(data)`: bloquea en `users/{userId}` cualquier intento de guardar `enrolledFacePhoto`, `facePhotoUrl` o propiedades `photo`/`image`/`base64` dentro de `biometrics`, permitiendo únicamente `faceDescriptor` numérico de exactamente 128 posiciones.',
          'Bloqueo estricto para `RH` (`!isRH()`): deniega lectura y escritura en `companies`, `clients`, `projects`, `tasks`, `time_logs`, `service_catalog` y `notifications`.',
          'Reglas de `audit_logs`: `create` permitido a usuarios autenticados, `read` para `TI`, `Socio`, `Gerente` y `RH` (`isGerente() || isRH()`), y `update`/`delete` exclusivo de `TI`.',
        ],
      },
      {
        subtitle: 'Matriz RBAC (6 Roles) y Designación Dinámica `Encargado`',
        items: [
          '**TI Root (Nivel 0):** Consola TI completa (`Solicitudes de Alta`, `Permisos y Equipos`, `Bitácora`, `Matriz RBAC`, `Proyectos y Tareas`, `Clientes`, `Diagnóstico`, `Documentación y Versiones`). Exento de asignación a equipo.',
          '**Socio (Nivel 1):** Visibilidad ejecutiva global de todas las empresas, proyectos, informes de rentabilidad (`hourlyCost`), `Bitácora de Movimientos`, aprobación final y solicitudes de alta.',
          '**Gerente (Nivel 2):** Gestión de proyectos/servicios, clientes, planeación customizable, asignación de equipos/encargados, relevos, informes con `hourlyCost`, `Asistencia y Equipos` y solicitudes de alta (`Colaborador`, `Supervisor`).',
          '**Supervisor (Nivel 3):** Navegación restringida a 3 pestañas (`Mi Asistencia`, `Mis Tareas`, `Proyectos y Tiempos`). Puede crear nuevos servicios (vinculándose como líder), aprobar (`Finalizar Revisión`) y devolver avances. Sin acceso a `hourlyCost`.',
          '**Colaborador (Nivel 4):** Check-in/Check-out, cronómetro en vivo, `Mis Tareas` (enviar a revisión). Si se le designa como **`Encargado`** en un servicio (`project.serviceLeadIds`), hereda facultades de revisión y reasignación sobre los colaboradores bajo su supervisión (`supervisedByMap`).',
          '**RH (Lateral Nivel 2):** `Hoja Quincenal`, `Auditoría Individual` (justificación y constancias) y su propia asistencia. Aislado por `assignedTeams`.',
        ],
      },
      {
        subtitle: 'Variables de Entorno (.env), n8n y Despliegue a Producción',
        items: [
          'Variables obligatorias Firebase: `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`.',
          'Variables de integración y versiones: `VITE_N8N_INVITE_WEBHOOK_URL` (endpoint POST de n8n para envío de credenciales), `VITE_GITHUB_OWNER` (`bytewisemx`), `VITE_GITHUB_REPO` (`checkin-rb`) y `VITE_GITHUB_TOKEN` (opcional para repos privados).',
          'Ciclo de compilación y despliegue: `npm run deploy` ejecuta `predeploy -> npm run build`, el cual dispara `prebuild` (`node scripts/generate-full-history.js`), verifica tipos con `tsc -b`, empaqueta con `vite build` y publica la carpeta `dist` en la rama `gh-pages` (`https://bytewisemx.github.io/checkin-rb/`).',
          'Respaldo de seguridad Firestore: tras cualquier cambio en reglas, ejecutar `firebase deploy --only firestore:rules`.',
        ],
      },
    ],
  },
];

export function generateTechnicalManualMarkdown(): string {
  const lines: string[] = [
    '# Manual Técnico Integral de Arquitectura y Operación — Consola Administrador TI (Root)',
    '',
    'Documento técnico generado a partir del análisis estático del código fuente del sistema.',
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
