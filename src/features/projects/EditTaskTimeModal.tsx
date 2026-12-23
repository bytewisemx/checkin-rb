import { useState, useEffect, useMemo } from 'react';
import { X, AlertCircle, Check } from 'lucide-react';
import type { TaskNode } from '../../types/rayoner';
import { useCheckinStore } from '../../store/useCheckinStore';
import { useRayonerStore } from '../../store/useRayonerStore';
import {
  formatMinutesSexagesimal,
  computeElapsedShiftMinutes,
  MAX_CONTINUOUS_SHIFT_MINUTES,
} from '../../services/attendanceService';
import { updateTaskProgressInFirestore } from '../../services/taskService';
import { TimeDistributionBar } from '../checkin/TimeDistributionBar';
import { DurationPicker } from '../../components/common/DurationPicker';

interface EditTaskTimeModalProps {
  isOpen: boolean;
  onClose: () => void;
  task: TaskNode | null;
  clientName: string;
  projectName: string;
  currentHours: number;
  allocatedHours: number;
  onSaveHours: (newHours: number) => void;
  onFinalizeTask: (finalHours: number) => void;
}

export function EditTaskTimeModal({
  isOpen,
  onClose,
  task,
  clientName,
  projectName,
  currentHours,
  allocatedHours,
  onSaveHours,
  onFinalizeTask,
}: EditTaskTimeModalProps) {
  const { user, activeCheckin, history } = useCheckinStore();
  const { tasks, userTaskActualHours } = useRayonerStore();

  const [totalMinutes, setTotalMinutes] = useState<number>(0);
  const [adjustmentNote, setAdjustmentNote] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [isConfirmingFinalize, setIsConfirmingFinalize] = useState<boolean>(false);

  // Calcular tiempo real de jornada del día actual (en minutos enteros)
  const totalShiftMinutes = useMemo(() => {
    const todayIso = new Date().toISOString().split('T')[0];

    if (activeCheckin?.checkInTimeMs) {
      const elapsed = computeElapsedShiftMinutes(activeCheckin.checkInTimeMs);
      return Math.min(MAX_CONTINUOUS_SHIFT_MINUTES, Math.max(0, elapsed));
    }

    const todayRecords = (history || []).filter((r) => r.date === todayIso);
    const sumToday = todayRecords.reduce(
      (acc, r) => acc + Math.max(0, Math.round(r.totalDurationMinutes || 0)),
      0
    );
    return Math.min(MAX_CONTINUOUS_SHIFT_MINUTES, sumToday);
  }, [activeCheckin, history]);

  // Calcular minutos ya asignados a otras tareas del mismo colaborador
  const otherTasksSegments = useMemo(() => {
    if (!user?.id || !task) return [];
    const list: Array<{ id: string; label: string; minutes: number }> = [];

    tasks.forEach((t) => {
      if (t.id === task.id) return;
      const key = `${t.id}_${user.id}`;
      const hrs = userTaskActualHours[key] || 0;
      const mins = Math.max(0, Math.round(hrs * 60));
      if (mins > 0) {
        list.push({
          id: t.id,
          label: t.title || t.name,
          minutes: mins,
        });
      }
    });

    return list;
  }, [tasks, user?.id, task, userTaskActualHours]);

  const otherTasksTotalMinutes = useMemo(() => {
    return otherTasksSegments.reduce((acc, s) => acc + s.minutes, 0);
  }, [otherTasksSegments]);

  const hasActiveShiftCap = totalShiftMinutes > 0;
  const maxAllowedForTask = hasActiveShiftCap
    ? Math.max(0, totalShiftMinutes - otherTasksTotalMinutes)
    : MAX_CONTINUOUS_SHIFT_MINUTES;

  const baseMinutes = Math.max(0, Math.round((currentHours || 0) * 60));
  const allocatedMinutes = Math.max(0, Math.round((allocatedHours || 0) * 60));

  useEffect(() => {
    if (isOpen && task) {
      const initialMins = Math.max(0, Math.round((currentHours || 0) * 60));
      const clampedInitial = hasActiveShiftCap
        ? Math.min(initialMins, maxAllowedForTask)
        : initialMins;
      setTotalMinutes(clampedInitial);
      setAdjustmentNote('');
      setErrorMsg('');
      setIsConfirmingFinalize(false);
    }
  }, [isOpen, task, currentHours, hasActiveShiftCap, maxAllowedForTask]);

  if (!isOpen || !task) return null;

  const isAlreadyCompleted = task.status === 'completed';
  const currentHoursDecimal = Number((totalMinutes / 60).toFixed(4));
  const isOverflow = hasActiveShiftCap && totalMinutes > maxAllowedForTask;
  const isOverBudget = allocatedMinutes > 0 && totalMinutes > allocatedMinutes;

  const distributionSegments = [
    ...otherTasksSegments,
    ...(totalMinutes > 0
      ? [{ id: task.id, label: task.title || task.name, minutes: totalMinutes }]
      : []),
  ];

  const handleMinutesChange = (requestedMinutes: number) => {
    if (hasActiveShiftCap && requestedMinutes > maxAllowedForTask) {
      setTotalMinutes(maxAllowedForTask);
      setErrorMsg(
        `Tope de jornada alcanzado: máximo disponible ${formatMinutesSexagesimal(
          maxAllowedForTask
        )} (jornada actual: ${formatMinutesSexagesimal(totalShiftMinutes)}).`
      );
      return;
    }

    setErrorMsg('');
    setTotalMinutes(Math.max(0, requestedMinutes));
  };

  const handleSaveOnly = () => {
    if (isAlreadyCompleted) return;
    if (isOverflow) {
      setErrorMsg(
        `El tiempo ingresado supera la capacidad disponible de tu jornada (${formatMinutesSexagesimal(
          maxAllowedForTask
        )}).`
      );
      return;
    }
    void updateTaskProgressInFirestore(task.id, {
      loggedMinutes: totalMinutes,
    });
    onSaveHours(currentHoursDecimal);
    onClose();
  };

  const handlePromptFinalize = () => {
    if (isAlreadyCompleted || isOverflow) return;
    setIsConfirmingFinalize(true);
  };

  const handleConfirmFinalize = () => {
    if (isAlreadyCompleted || isOverflow) return;
    void updateTaskProgressInFirestore(task.id, {
      loggedMinutes: totalMinutes,
      status: 'completed',
    });
    onFinalizeTask(currentHoursDecimal);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[160] flex items-center justify-center bg-slate-950/60 backdrop-blur-[1px] p-4 overflow-y-auto font-sans antialiased">
      <div className="bg-[#F4F6FA] dark:bg-[#0B0F17] rounded-2xl shadow-2xl overflow-hidden w-full max-w-lg flex flex-col">
        {/* Acento superior fino de 3px */}
        <div className="h-[3px] w-full bg-gradient-to-r from-blue-500 to-indigo-400" />

        {/* Cabecera limpia */}
        <div className="bg-white dark:bg-[#121826] px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100">
            {isAlreadyCompleted
              ? 'Tiempo Registrado'
              : isConfirmingFinalize
                ? 'Confirmar Cierre de Tarea'
                : 'Ajustar Tiempo Invertido'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
            className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Cuerpo */}
        <div className="p-5 space-y-4 overflow-y-auto max-h-[75vh]">
          {isAlreadyCompleted && (
            <div className="bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 rounded-lg px-3.5 py-2.5 text-xs">
              Esta tarea ya fue finalizada. El tiempo registrado ({formatMinutesSexagesimal(totalMinutes)}) no admite modificaciones.
            </div>
          )}

          {isConfirmingFinalize && !isAlreadyCompleted && (
            <div className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/60 dark:border-amber-900/50 text-amber-800 dark:text-amber-300 rounded-lg px-3.5 py-2.5 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0 text-amber-500 mt-0.5" />
              <span>
                Al confirmar, la tarea quedará sellada con{' '}
                <strong className="tabular-nums">{formatMinutesSexagesimal(totalMinutes)}</strong> y no podrá editarse.
              </span>
            </div>
          )}

          {/* Resumen de la tarea */}
          <div className="bg-white dark:bg-[#121826] rounded-xl p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <p className="text-xs text-slate-400 truncate">
              {clientName} · {projectName}
            </p>
            <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100 leading-snug mt-1">
              {task.name}
            </h4>
            <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">
                Presupuesto:{' '}
                <strong className="text-slate-700 dark:text-slate-200 tabular-nums">
                  {allocatedMinutes > 0 ? formatMinutesSexagesimal(allocatedMinutes) : 'Sin límite'}
                </strong>
              </span>
              {hasActiveShiftCap && (
                <span className="text-slate-500 dark:text-slate-400">
                  Disponible hoy:{' '}
                  <strong className="text-blue-600 dark:text-blue-400 tabular-nums">
                    {formatMinutesSexagesimal(maxAllowedForTask)}
                  </strong>
                </span>
              )}
            </div>
          </div>

          {/* Barra Visual Segmentada */}
          {hasActiveShiftCap && (
            <div className="bg-white dark:bg-[#121826] rounded-xl p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
              <TimeDistributionBar
                totalShiftMinutes={totalShiftMinutes}
                segments={distributionSegments}
                variant="adaptive"
              />
            </div>
          )}

          {errorMsg && (
            <div className="text-xs font-medium text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900/60 rounded-lg px-3.5 py-2.5">
              {errorMsg}
            </div>
          )}

          {isOverBudget && !errorMsg && (
            <div className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/60 dark:border-amber-900/50 rounded-lg px-3.5 py-2.5 tabular-nums">
              El tiempo registrado supera el presupuesto ({formatMinutesSexagesimal(allocatedMinutes)}).
            </div>
          )}

          {/* Selector Dual de Tiempo */}
          <div className="bg-white dark:bg-[#121826] rounded-xl p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Tiempo invertido
              </span>
              <span className="text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                {formatMinutesSexagesimal(totalMinutes)}
              </span>
            </div>

            <DurationPicker
              totalMinutes={totalMinutes}
              onChange={handleMinutesChange}
              baseMinutes={baseMinutes}
              budgetMinutes={allocatedMinutes}
              maxMinutes={hasActiveShiftCap ? maxAllowedForTask : MAX_CONTINUOUS_SHIFT_MINUTES}
              disabled={isAlreadyCompleted}
            />
          </div>

          {!isAlreadyCompleted && (
            <textarea
              rows={2}
              value={adjustmentNote}
              onChange={(e) => setAdjustmentNote(e.target.value)}
              placeholder="Nota de ajuste (opcional)..."
              className="w-full bg-white dark:bg-[#121826] border border-slate-200/80 dark:border-slate-700 focus:border-blue-400 rounded-xl px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-200 placeholder-slate-400 outline-none transition-colors resize-none"
            />
          )}
        </div>

        {/* Pie fijo limpio */}
        <div className="bg-white dark:bg-[#121826] border-t border-slate-100 dark:border-slate-800 px-6 py-3.5 flex flex-wrap items-center justify-between gap-2">
          {isConfirmingFinalize ? (
            <>
              <button
                type="button"
                onClick={() => setIsConfirmingFinalize(false)}
                className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 px-4 py-2 rounded-lg transition-colors cursor-pointer"
              >
                Volver
              </button>
              <button
                type="button"
                disabled={isOverflow}
                onClick={handleConfirmFinalize}
                className="bg-blue-500 hover:bg-blue-600 disabled:opacity-50 text-white text-xs font-semibold px-4 py-2 rounded-lg shadow-sm inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Confirmar Finalización ({formatMinutesSexagesimal(totalMinutes)})</span>
              </button>
            </>
          ) : (
            <>
              {!isAlreadyCompleted ? (
                <button
                  type="button"
                  disabled={isOverflow}
                  onClick={handlePromptFinalize}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer disabled:opacity-40"
                >
                  Finalizar tarea
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 px-4 py-2 rounded-lg transition-colors cursor-pointer"
                >
                  {isAlreadyCompleted ? 'Cerrar' : 'Cancelar'}
                </button>
                {!isAlreadyCompleted && (
                  <button
                    type="button"
                    disabled={isOverflow}
                    onClick={handleSaveOnly}
                    className="bg-blue-500 hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold px-4 py-2 rounded-lg shadow-sm transition-colors cursor-pointer"
                  >
                    Guardar Tiempo
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
