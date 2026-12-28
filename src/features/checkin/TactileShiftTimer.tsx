import { PlayTimerRingButton } from '../../components/common/PlayTimerRingButton';

interface TactileShiftTimerProps {
  isActive?: boolean;
  isPaused?: boolean;
  elapsedSeconds?: number;
  elapsedMinutes?: number;
  targetMinutes?: number;
  formattedTime?: string;
  activeTaskTitle?: string;
  activeClientName?: string;
  isLocating?: boolean;
  onStartShift: () => void;
  onEndShift: () => void;
  onTogglePause?: () => void;
  onOpenTaskSelector?: () => void;
}

export function TactileShiftTimer({
  isActive = false,
  isPaused = false,
  elapsedSeconds,
  elapsedMinutes = 0,
  formattedTime = '00:00:00',
  activeTaskTitle,
  activeClientName,
  isLocating = false,
  onStartShift,
  onEndShift,
  onTogglePause,
  onOpenTaskSelector,
}: TactileShiftTimerProps) {
  const segundosActuales =
    typeof elapsedSeconds === 'number' ? elapsedSeconds : elapsedMinutes * 60;

  return (
    <div className="relative flex flex-col items-center justify-center select-none py-4">
      {!isActive ? (
        /* ================= BOTÓN DE PLAY LIBRE SOBRE LIENZO #F4F6FA ================= */
        <div className="flex flex-col items-center justify-center">
          <PlayTimerRingButton
            tiempoTranscurridoSegundos={segundosActuales}
            estaCorriendo={false}
            alAlternar={onStartShift}
            deshabilitado={isLocating}
            tamano={136}
            horasMaximas={10}
            etiquetaAccesible="Iniciar jornada laboral"
          />
          <span className="mt-3 text-[11px] font-semibold tracking-widest text-slate-500 uppercase">
            {isLocating ? 'Ubicando' : 'INICIAR'}
          </span>
        </div>
      ) : (
        /* ================= ESTADO ACTIVO: ANILLO DE 10H + RELOJ VIVO ================= */
        <div className="flex flex-col items-center justify-center">
          <PlayTimerRingButton
            tiempoTranscurridoSegundos={segundosActuales}
            estaCorriendo={!isPaused}
            alAlternar={onTogglePause || onEndShift}
            tamano={136}
            horasMaximas={10}
            etiquetaAccesible={isPaused ? 'Reanudar actividad' : 'Pausar temporalmente'}
          />

          <div className="mt-3 text-sm font-semibold text-slate-800 dark:text-slate-100 tabular-nums tracking-tight">
            {formattedTime}
          </div>

          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={onEndShift}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-blue-500 hover:bg-blue-600 rounded-lg shadow-xs transition-colors cursor-pointer"
            >
              Finalizar Jornada
            </button>

            {onOpenTaskSelector && (
              <button
                type="button"
                onClick={onOpenTaskSelector}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200/80 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 hover:bg-white dark:hover:bg-slate-900 transition-colors cursor-pointer text-xs text-slate-700 dark:text-slate-300"
                title="Cambiar o seleccionar actividad de la jornada"
              >
                <span className="text-[11px] text-slate-400 font-medium">Actividad:</span>
                <span className="font-semibold truncate max-w-[160px] text-slate-800 dark:text-slate-200">
                  {activeTaskTitle || 'Jornada general'}
                </span>
                {activeClientName && (
                  <span className="text-[10px] text-slate-400 truncate max-w-[90px]">
                    ({activeClientName})
                  </span>
                )}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
