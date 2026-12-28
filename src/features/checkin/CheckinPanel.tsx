import { useState, useEffect, useMemo } from 'react';
import { useCheckinStore } from '../../store/useCheckinStore';
import { useRayonerStore } from '../../store/useRayonerStore';
import { getEffectiveModules } from '../../services/rbac';
import {
  MapPin,
  ScanFace,
  ShieldCheck,
  Lock,
  Clock,
} from 'lucide-react';
import { getAddressFromCoordinates } from '../../services/geocoding';
import { useImmutableTimer } from '../../hooks/useTimer';
import { StripCardCalendar } from '../history/StripCardCalendar';
import { StartTaskModal } from './StartTaskModal';
import { EndDayAllocationModal } from './EndDayAllocationModal';
import { FacialEnrollmentModal } from './FacialEnrollmentModal';
import { FacialCheckinModal } from './FacialCheckinModal';
import { SessionRegularizationModal } from './SessionRegularizationModal';
import { TactileShiftTimer } from './TactileShiftTimer';
import {
  computeElapsedShiftMinutes,
  MAX_CONTINUOUS_SHIFT_MINUTES,
} from '../../services/attendanceService';
import { loadFaceApiModels } from '../../services/facialBiometrics';
import { DailyQuoteCard } from '../../components/common/DailyQuoteCard';
import { useOperationalCatalogSync } from '../../hooks/useLiveTeamTimers';
import { doesTaskBelongToUser } from '../../services/taskService';
import { auth } from '../../services/firebase';
import { findUserInUsersCollection } from '../../services/userService';
import { buildBiometricVectorRecord } from '../../services/facialBiometrics';

export function CheckinPanel() {
  useOperationalCatalogSync();
  const {
    activeCheckin,
    startCheckin,
    switchActiveTask,
    endCheckin,
    pauseCheckin,
    resumeCheckin,
    user,
    getEffectiveUserModules,
    addToast,
    triggerDailyCutoff,
    checkOrphanSession,
    regularizeCheckout,
  } = useCheckinStore();

  const {
    tasks,
    assignments,
    projects,
    clients,
    teamMembers,
    activeWorkers,
    startWorkerTimer,
    stopWorkerTimer,
    recordDayAllocations,
  } = useRayonerStore();

  // Módulos granulares efectivos configurados por TI
  const effectiveModules = getEffectiveUserModules(user?.id) || getEffectiveModules(user);
  const requiresFacialBiometrics = effectiveModules.facialCheckIn;
  const hasTasksModule = effectiveModules.tasks;
  const hasCheckInModule = effectiveModules.checkIn;

  const storedVector =
    (user as any)?.descriptorFacial ||
    user?.biometrics?.faceDescriptor ||
    user?.faceDescriptor ||
    [];
  const hasEnrolledVector = Array.isArray(storedVector) && storedVector.length === 128;

  const [isLocating, setIsLocating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isOffline, setIsOffline] = useState(!navigator.onLine);

  const [isStartTaskModalOpen, setIsStartTaskModalOpen] = useState(false);
  const [isEndDayModalOpen, setIsEndDayModalOpen] = useState(false);
  const [isRegularizationModalOpen, setIsRegularizationModalOpen] = useState(false);

  const [isEnrollmentModalOpen, setIsEnrollmentModalOpen] = useState(false);
  const [isFacialModalOpen, setIsFacialModalOpen] = useState(false);
  const [pendingStartAfterEnroll, setPendingStartAfterEnroll] = useState(false);
  const [verifiedBiometrics, setVerifiedBiometrics] = useState<{
    matchScore?: number;
    distance?: number;
    facialValidationStatus?: 'validada' | 'omitida' | 'pendiente';
  } | null>(null);

  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);

  // Detección de jornada pendiente de regularización (corte 12h o 23:59)
  const hasPendingRegularization = Boolean(
    activeCheckin?.requiresRegularization ||
    activeCheckin?.requiresRealCheckout ||
    activeCheckin?.status === 'truncated_12h' ||
    activeCheckin?.status === 'pending_regularization' ||
    activeCheckin?.status === 'pending_checkout_regularization'
  );

  // Abrir automáticamente el modal obligatorio si existe una jornada truncada/pendiente
  useEffect(() => {
    if (hasPendingRegularization) {
      setIsRegularizationModalOpen(true);
    }
  }, [hasPendingRegularization]);

  // Fecha legible de la jornada huérfana / pendiente para la alerta
  const formattedPendingDate = useMemo(() => {
    if (!activeCheckin?.checkInTimeMs) return 'día anterior';
    const d = new Date(activeCheckin.checkInTimeMs);
    return d.toLocaleDateString('es-MX', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }, [activeCheckin]);

  // Vigía en Tiempo Real (Frontend): Corte automático a las 12h 00m (720 min) y a las 23:59:00
  useEffect(() => {
    // 1. Verificación inmediata de sesión huérfana / truncada al montar
    checkOrphanSession();

    // 2. Vigía en tiempo real mientras el cronómetro esté corriendo en el navegador
    const interval = setInterval(() => {
      if (
        activeCheckin &&
        activeCheckin.checkInTimeMs &&
        !hasPendingRegularization &&
        activeCheckin.status !== 'completed'
      ) {
        const elapsedMinutes = computeElapsedShiftMinutes(activeCheckin.checkInTimeMs);
        if (elapsedMinutes >= MAX_CONTINUOUS_SHIFT_MINUTES) {
          void triggerDailyCutoff(activeCheckin.id, '12h');
          return;
        }

        const startDate = new Date(activeCheckin.checkInTimeMs);
        const cutoffDate = new Date(
          startDate.getFullYear(),
          startDate.getMonth(),
          startDate.getDate(),
          23,
          59,
          0,
          0
        );
        if (Date.now() >= cutoffDate.getTime()) {
          void triggerDailyCutoff(activeCheckin.id, '23:59');
        }
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [activeCheckin, hasPendingRegularization, checkOrphanSession, triggerDailyCutoff]);

  // Sincronizar y restaurar la tarea activa interna de este usuario
  useEffect(() => {
    if (!user) return;
    const myWorker = activeWorkers.find((w) => w.userId === user.id);
    if (myWorker) {
      setActiveTaskId(myWorker.taskId);
      localStorage.setItem(`rb_active_task_id_${user.id}`, myWorker.taskId);
    } else {
      const stored = localStorage.getItem(`rb_active_task_id_${user.id}`);
      setActiveTaskId(stored || null);
    }
  }, [user?.id, activeWorkers]);

  const currentMember = useMemo(() => {
    if (!user) return null;
    return (
      teamMembers.find(
        (m) => m.id === user.id || m.email.toLowerCase() === user.email.toLowerCase()
      ) || null
    );
  }, [user, teamMembers]);

  // Precarga silenciosa de modelos de visión artificial para verificación express sin esperas
  useEffect(() => {
    if (requiresFacialBiometrics) {
      void loadFaceApiModels();
    }
  }, [requiresFacialBiometrics]);

  // Calcular límite de corte congelado en las 23:59:00 hrs
  const maxEndMs = useMemo(() => {
    if (!activeCheckin?.checkInTimeMs) return null;
    const startDate = new Date(activeCheckin.checkInTimeMs);
    const cutoffDate = new Date(
      startDate.getFullYear(),
      startDate.getMonth(),
      startDate.getDate(),
      23,
      59,
      0,
      0
    );
    if (hasPendingRegularization || Date.now() >= cutoffDate.getTime()) {
      return cutoffDate.getTime();
    }
    return null;
  }, [activeCheckin, hasPendingRegularization]);

  const { durationStr, secondsElapsed } = useImmutableTimer(
    activeCheckin?.checkInTimeMs || null,
    activeCheckin?.pauses || [],
    maxEndMs
  );

  const isCurrentlyPaused = Boolean(
    activeCheckin &&
    activeCheckin.pauses &&
    activeCheckin.pauses.length > 0 &&
    activeCheckin.pauses[activeCheckin.pauses.length - 1].endMs === null
  );

  const activeTask = useMemo(() => {
    if (!activeTaskId || !hasTasksModule) return null;
    return tasks.find((t) => t.id === activeTaskId) || null;
  }, [activeTaskId, tasks, hasTasksModule]);

  const activeProject = useMemo(() => {
    if (!activeTask) return null;
    return projects.find((p) => p.id === activeTask.projectId) || null;
  }, [activeTask, projects]);

  const activeClient = useMemo(() => {
    if (!activeProject) return null;
    return clients.find((c) => c.id === activeProject.clientId) || null;
  }, [activeProject, clients]);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const parseDurationToMinutes = (str: string): number => {
    const parts = str.split(':').map(Number);
    if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1])) {
      return parts[0] * 60 + parts[1] + Math.round(parts[2] / 60);
    }
    return 480;
  };

  // Tareas asignadas estrictamente al usuario actual (unificado por id, uid, memberId y email)
  const userAssignedTasks = useMemo(() => {
    if (!user) return [];
    const identity = {
      id: user.id,
      uid: auth?.currentUser?.uid || null,
      memberId: currentMember?.id || null,
      email: user.email || currentMember?.email || null,
    };
    const assignedIds = new Set(
      assignments
        .filter(
          (a) =>
            a.userId === user.id ||
            (currentMember && a.userId === currentMember.id) ||
            (auth?.currentUser?.uid && a.userId === auth.currentUser.uid)
        )
        .map((a) => a.taskId)
    );
    return tasks.filter(
      (t) => t.status !== 'completed' && doesTaskBelongToUser(t, identity, assignedIds)
    );
  }, [tasks, assignments, user, currentMember]);

  // Paso siguiente tras biometría (o directo si está exento / omitido)
  const proceedAfterBiometrics = (bioData?: {
    matchScore?: number;
    distance?: number;
    facialValidationStatus?: 'validada' | 'omitida' | 'pendiente';
  }) => {
    if (bioData) {
      setVerifiedBiometrics(bioData);
    }
    if (!hasTasksModule || userAssignedTasks.length === 0) {
      void handleConfirmStartWithTask(null, bioData);
    } else {
      setIsStartTaskModalOpen(true);
    }
  };

  // 1. Al presionar el botón de Play: leer primero si el usuario ya tiene vector en sesión o Firestore (`users/{uid}`)
  const handlePlayButtonClick = async () => {
    setErrorMsg('');

    if (!hasCheckInModule) {
      addToast('El módulo de Asistencia / Check-in está deshabilitado para tu usuario por TI.', 'error');
      return;
    }

    if (!requiresFacialBiometrics) {
      proceedAfterBiometrics(undefined);
      return;
    }

    let vectorDisponible = hasEnrolledVector;

    // Respaldo: leer users/{uid} desde Firestore antes de abrir el registro inicial
    if (!vectorDisponible && user?.id) {
      const authUid = auth?.currentUser?.uid;
      let firestoreRes = await findUserInUsersCollection(user.id, user.email);
      let rawDoc = firestoreRes?.data as any;
      let descriptorDb = rawDoc?.descriptorFacial || rawDoc?.faceDescriptor;
      if ((!Array.isArray(descriptorDb) || descriptorDb.length !== 128) && authUid && authUid !== user.id) {
        firestoreRes = await findUserInUsersCollection(authUid, user.email);
        rawDoc = firestoreRes?.data as any;
        descriptorDb = rawDoc?.descriptorFacial || rawDoc?.faceDescriptor;
      }
      if (Array.isArray(descriptorDb) && descriptorDb.length === 128) {
        vectorDisponible = true;
        useCheckinStore.setState((prev) =>
          prev.user
            ? {
                user: {
                  ...prev.user,
                  faceDescriptor: descriptorDb,
                  biometrics: buildBiometricVectorRecord(descriptorDb),
                  isBiometricsEnrolled: true,
                },
              }
            : prev
        );
      }
    }

    if (vectorDisponible) {
      // Ya existen parámetros guardados: abrir directamente la verificación sin calibrar de nuevo
      setPendingStartAfterEnroll(false);
      setIsFacialModalOpen(true);
    } else {
      // Primera vez sin vector en Firestore: registrar en 1 solo paso y disparar Check-in al guardar
      setPendingStartAfterEnroll(true);
      setIsEnrollmentModalOpen(true);
    }
  };

  // 2. Al completar el registro facial en 1 paso: NO volver a pedir segunda verificación
  const handleEnrollmentComplete = () => {
    setIsEnrollmentModalOpen(false);
    const shouldStartNow = pendingStartAfterEnroll;
    setPendingStartAfterEnroll(false);
    if (shouldStartNow) {
      proceedAfterBiometrics({
        matchScore: 100,
        distance: 0,
        facialValidationStatus: 'validada',
      });
    }
  };

  // 3. Al completar verificación facial en vivo
  const handleFacialVerificationSuccess = (matchScore: number, distance: number) => {
    setIsFacialModalOpen(false);
    proceedAfterBiometrics({
      matchScore,
      distance,
      facialValidationStatus: 'validada',
    });
  };

  // 4. Omitir verificación biométrica de forma discreta sin bloquear Check-in
  const handleFacialBypassContingency = () => {
    setIsFacialModalOpen(false);
    setIsEnrollmentModalOpen(false);
    setPendingStartAfterEnroll(false);
    proceedAfterBiometrics({
      matchScore: 0,
      facialValidationStatus: 'omitida',
    });
  };

  // 5. Confirmar inicio de jornada (matutino / primer arranque de check-in)
  const handleConfirmStartWithTask = async (
    selectedTaskId: string | null,
    explicitBio?: {
      matchScore?: number;
      distance?: number;
      facialValidationStatus?: 'validada' | 'omitida' | 'pendiente';
    }
  ) => {
    setIsStartTaskModalOpen(false);
    setIsLocating(true);
    const bio = explicitBio || verifiedBiometrics;

    const onLocationSuccess = async (lat: number, lng: number, address: string) => {
      let initialTaskData: { taskId: string; taskName: string; company?: string } | null = null;
      const currentUserId = user?.id || currentMember?.id || 'usr-ana';

      if (selectedTaskId && hasTasksModule) {
        const chosenTask = tasks.find((t) => t.id === selectedTaskId);
        const chosenProject = projects.find((p) => p.id === chosenTask?.projectId);
        const chosenClient = clients.find((c) => c.id === chosenProject?.clientId);
        if (chosenTask) {
          initialTaskData = {
            taskId: chosenTask.id,
            taskName: chosenTask.name,
            company: chosenClient?.name || chosenProject?.name || 'Russell Bedford',
          };
        }
      }

      await startCheckin(
        lat,
        lng,
        address,
        bio?.matchScore,
        bio?.distance,
        initialTaskData,
        bio?.facialValidationStatus
      );
      setVerifiedBiometrics(null);
      setIsLocating(false);

      if (selectedTaskId && hasTasksModule) {
        setActiveTaskId(selectedTaskId);
        localStorage.setItem(`rb_active_task_id_${currentUserId}`, selectedTaskId);

        const chosenTask = tasks.find((t) => t.id === selectedTaskId);
        const chosenProject = projects.find((p) => p.id === chosenTask?.projectId);
        const chosenClient = clients.find((c) => c.id === chosenProject?.clientId);

        startWorkerTimer({
          userId: currentUserId,
          userName: currentMember?.name || user?.name || 'Colaborador',
          taskId: selectedTaskId,
          taskName: chosenTask?.name || 'Tarea activa',
          projectName: chosenProject?.name || 'Proyecto',
          clientName: chosenClient?.name || 'Cliente',
          startedAtMs: Date.now(),
          currentDurationStr: '00:00:01',
        });

        addToast(`Jornada iniciada. Trabajando en: ${chosenTask?.name}`, 'success');
      } else {
        setActiveTaskId(null);
        localStorage.removeItem(`rb_active_task_id_${currentUserId}`);
        addToast('Entrada de asistencia registrada correctamente.', 'success');
      }
    };

    if (!navigator.geolocation) {
      await onLocationSuccess(0, 0, 'Sin ubicación GPS disponible');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        const address = await getAddressFromCoordinates(lat, lng);
        await onLocationSuccess(lat, lng, address);
      },
      async () => {
        await onLocationSuccess(0, 0, 'Sin ubicación GPS disponible');
      }
    );
  };

  // 6. Cambiar de tarea en jornada activa: Cierra lapso previo y abre nuevo lapso SIN alterar la jornada total
  const handleSwitchTask = (newTaskId: string | null) => {
    setIsStartTaskModalOpen(false);
    const currentUserId = user?.id || currentMember?.id || '';

    if (newTaskId === activeTaskId) return;

    if (newTaskId && hasTasksModule) {
      const chosenTask = tasks.find((t) => t.id === newTaskId);
      const chosenProject = projects.find((p) => p.id === chosenTask?.projectId);
      const chosenClient = clients.find((c) => c.id === chosenProject?.clientId);

      // Cerrar lapso previo y abrir nuevo lapso en el modelo de intervalos de tarea
      switchActiveTask(
        chosenTask
          ? {
            taskId: chosenTask.id,
            taskName: chosenTask.name,
            company: chosenClient?.name || chosenProject?.name || 'Russell Bedford',
          }
          : null
      );

      setActiveTaskId(newTaskId);
      localStorage.setItem(`rb_active_task_id_${currentUserId}`, newTaskId);

      startWorkerTimer({
        userId: currentUserId,
        userName: currentMember?.name || user?.name || 'Colaborador',
        taskId: newTaskId,
        taskName: chosenTask?.name || 'Tarea activa',
        projectName: chosenProject?.name || 'Proyecto',
        clientName: chosenClient?.name || 'Cliente',
        startedAtMs: Date.now(),
        currentDurationStr: '00:00:01',
      });

      addToast(`Tarea actualizada a: "${chosenTask?.name}". La jornada continúa sumando tiempo.`, 'success');
    } else {
      switchActiveTask(null);
      setActiveTaskId(null);
      localStorage.removeItem(`rb_active_task_id_${currentUserId}`);
      stopWorkerTimer(currentUserId);
      addToast('Jornada continuará en modo general (sin tarea asignada)', 'info');
    }
  };

  const handlePauseToggle = async () => {
    if (isCurrentlyPaused) await resumeCheckin();
    else await pauseCheckin();
  };

  // 6. Al dar clic en Fin: si no tiene módulo de tareas, registra salida inmediata sin modal de tareas
  const handleEndButtonClick = () => {
    if (!hasTasksModule) {
      void handleCloseAsGeneral();
      return;
    }
    setIsEndDayModalOpen(true);
  };

  const handleConfirmCloseDay = async (allocations: Array<{ taskId: string; hours: number }>) => {
    const userId = user?.id || currentMember?.id || '';
    if (userId && allocations.length > 0) {
      recordDayAllocations(userId, allocations);
    }
    if (userId) {
      stopWorkerTimer(userId);
      localStorage.removeItem(`rb_active_task_id_${userId}`);
    }
    await endCheckin();

    setActiveTaskId(null);
    setIsEndDayModalOpen(false);
    addToast('Jornada finalizada y tiempos registrados correctamente.', 'success');
  };

  const handleCloseAsGeneral = async () => {
    const userId = user?.id || currentMember?.id || '';
    if (userId) {
      stopWorkerTimer(userId);
      localStorage.removeItem(`rb_active_task_id_${userId}`);
    }
    await endCheckin();

    setActiveTaskId(null);
    setIsEndDayModalOpen(false);
    addToast('Salida de jornada registrada correctamente.', 'info');
  };

  if (!hasCheckInModule) {
    return (
      <div className="w-full max-w-xl mx-auto mt-12 p-8 bg-white rounded-3xl border border-slate-200 text-center space-y-3 shadow-xs">
        <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h3 className="text-base font-black text-slate-800">
          Módulo de Asistencia / Check-in Deshabilitado
        </h3>
        <p className="text-xs text-slate-500">
          El administrador de TI ha desactivado temporalmente el registro de asistencia para tu cuenta.
        </p>
      </div>
    );
  }

  const isShiftActive = Boolean(activeCheckin && activeCheckin.status !== 'completed');
  const biometriaPendiente = requiresFacialBiometrics && !hasEnrolledVector;

  return (
    <div className="w-full max-w-5xl mx-auto px-6 py-8 flex flex-col justify-between min-h-[calc(100vh-140px)] font-sans antialiased">
      {/* Área superior fluida sobre el lienzo #F4F6FA */}
      <div className="flex-1 flex flex-col items-center justify-center relative">
        {/* Esquina superior derecha: Biometría como solo icono circular minimalista */}
        <div className="w-full flex items-center justify-end mb-2">
          {biometriaPendiente ? (
            <button
              type="button"
              onClick={() => {
                setPendingStartAfterEnroll(false);
                setIsEnrollmentModalOpen(true);
              }}
              title="Biometría facial pendiente — Clic para registrar"
              aria-label="Biometría facial pendiente — Clic para registrar"
              className="p-2 rounded-full hover:bg-amber-50 dark:hover:bg-amber-950/30 transition-colors cursor-pointer"
            >
              <ScanFace className="w-5 h-5 text-amber-500" />
            </button>
          ) : (
            <span
              title={
                isOffline
                  ? 'Biometría facial validada · Sin conexión'
                  : 'Biometría facial validada'
              }
              aria-label="Biometría facial validada"
              className="p-2 rounded-full inline-flex items-center justify-center"
            >
              <ScanFace className="w-5 h-5 text-emerald-500" />
            </span>
          )}
        </div>

        {errorMsg && (
          <div className="w-full max-w-2xl mx-auto mb-4 text-rose-600 bg-rose-50 border border-rose-200/70 rounded-xl px-4 py-2.5 text-xs font-medium text-center">
            {errorMsg}
          </div>
        )}

        {/* Alerta Destacada: Jornada Anterior sin Cierre Detectada */}
        {hasPendingRegularization && (
          <div className="w-full max-w-2xl mx-auto mb-6 p-5 rounded-xl bg-blue-50/90 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 space-y-3 animate-fade-in">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-blue-950 dark:text-blue-100">
                Jornada anterior sin cierre detectada ({formattedPendingDate})
              </h3>
              <p className="text-xs text-blue-900/80 dark:text-blue-200/80 leading-relaxed">
                Tu cronómetro se detuvo automáticamente a las 23:59 hrs.{' '}
                <strong className="text-blue-950 dark:text-white font-semibold">
                  Define tu hora de salida real
                </strong>{' '}
                para contabilizar correctamente tu jornada y el tiempo de tus tareas antes de iniciar hoy.
              </p>
            </div>

            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={() => setIsRegularizationModalOpen(true)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium text-xs rounded-lg shadow-xs transition-colors cursor-pointer"
              >
                Regularizar Hora de Salida
              </button>
            </div>
          </div>
        )}

        {/* Centro de Asistencia libre sobre el lienzo */}
        <div className="w-full flex flex-col items-center justify-center py-4">
          <TactileShiftTimer
            isActive={isShiftActive}
            isPaused={isCurrentlyPaused}
            elapsedSeconds={secondsElapsed}
            elapsedMinutes={Math.min(720, Math.floor(secondsElapsed / 60))}
            targetMinutes={720}
            formattedTime={durationStr}
            activeTaskTitle={activeTask?.name}
            activeClientName={activeClient?.name}
            isLocating={isLocating}
            onStartShift={handlePlayButtonClick}
            onEndShift={handleEndButtonClick}
            onTogglePause={handlePauseToggle}
            onOpenTaskSelector={() => setIsStartTaskModalOpen(true)}
          />

          {/* Regularización pendiente si la jornada superó el límite */}
          {hasPendingRegularization && (
            <div className="flex flex-col items-center gap-2 mt-4 mb-2">
              <button
                type="button"
                onClick={() => setIsRegularizationModalOpen(true)}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium text-xs rounded-lg shadow-xs transition-colors cursor-pointer flex items-center gap-2"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Regularizar Hora de Salida Real</span>
              </button>
              <p className="text-[11px] text-slate-400">
                Jornada congelada a las 23:59 hrs. Define tu hora de salida para habilitar nueva jornada.
              </p>
            </div>
          )}

          {/* Metadatos de Geolocalización y Validación Facial si la jornada está activa */}
          {isShiftActive && (
            <div className="flex flex-wrap items-center justify-center gap-4 text-xs font-medium text-slate-500 dark:text-slate-400 mt-4">
              <div className="flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
                <span>{activeCheckin?.address ? activeCheckin.address : 'Ubicación Registrada'}</span>
              </div>

              {activeCheckin?.biometricMatchScore != null && activeCheckin.biometricMatchScore > 0 ? (
                <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 tabular-nums">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>
                    Validación facial ({activeCheckin.biometricMatchScore}%)
                  </span>
                </div>
              ) : activeCheckin?.biometricMatchScore === 0 ? (
                <span className="text-slate-400">Validación facial omitida</span>
              ) : null}
            </div>
          )}

          {/* Cita inspiracional discreta y centrada justo debajo del botón de Play */}
          <DailyQuoteCard variant="minimal" />
        </div>
      </div>

      {/* Calendario Integrado y Ancho separado únicamente por línea ultrafina */}
      <div
        data-tour="attendance-history-card"
        className="border-t border-slate-200/80 dark:border-slate-800 pt-6 w-full mt-8"
      >
        <StripCardCalendar />
      </div>

      {hasTasksModule && (
        <>
          <StartTaskModal
            isOpen={isStartTaskModalOpen}
            onClose={() => setIsStartTaskModalOpen(false)}
            onSelectTaskAndStart={(taskId) => {
              if (activeCheckin) {
                handleSwitchTask(taskId);
              } else {
                void handleConfirmStartWithTask(taskId);
              }
            }}
          />

          <EndDayAllocationModal
            isOpen={isEndDayModalOpen}
            onClose={() => setIsEndDayModalOpen(false)}
            onConfirmCloseDay={handleConfirmCloseDay}
            onCloseAsGeneral={handleCloseAsGeneral}
            workedDurationMinutes={parseDurationToMinutes(durationStr)}
            activeTaskId={activeTaskId}
          />
        </>
      )}

      <FacialEnrollmentModal
        isOpen={isEnrollmentModalOpen}
        onClose={() => {
          setPendingStartAfterEnroll(false);
          setIsEnrollmentModalOpen(false);
        }}
        onEnrollmentComplete={handleEnrollmentComplete}
        onSkip={handleFacialBypassContingency}
        mode={hasEnrolledVector ? 'recalibrate' : 'initial'}
        endpointTarget="me"
      />

      <FacialCheckinModal
        isOpen={isFacialModalOpen}
        onClose={() => setIsFacialModalOpen(false)}
        onVerificationSuccess={handleFacialVerificationSuccess}
        onOpenReEnrollment={() => {
          setIsFacialModalOpen(false);
          setPendingStartAfterEnroll(true);
          setIsEnrollmentModalOpen(true);
        }}
        onBypassContingency={handleFacialBypassContingency}
      />

      <SessionRegularizationModal
        isOpen={hasPendingRegularization || isRegularizationModalOpen}
        pendingCheckin={activeCheckin}
        onConfirm={async ({
          realCheckoutTimeStr,
          note,
          allocations,
          exceeded12hAlert,
        }) => {
          if (activeCheckin) {
            await regularizeCheckout({
              checkinId: activeCheckin.id,
              realCheckoutTimeStr,
              note,
              allocations,
              exceeded12hAlert,
            });
            setIsRegularizationModalOpen(false);
          }
        }}
      />
    </div>
  );
}
