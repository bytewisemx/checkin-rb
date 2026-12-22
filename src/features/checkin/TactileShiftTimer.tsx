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
  // Dimensiones compactas: w-44 h-44 (176px) con anillo abrazando de cerca el círculo central
  const size = 176;
  const center = size / 2;
  const strokeWidth = 6;
  const radius = 80;
  const circumference = 2 * Math.PI * radius;

  const actualSeconds =
    typeof elapsedSeconds === 'number' ? elapsedSeconds : elapsedMinutes * 60;
  const maxSeconds = 10 * 3600; // Meta de 10 horas (36,000s)
  const progress = Math.min(1, Math.max(0, actualSeconds / maxSeconds));
  const pct = Math.round(progress * 100);
  const strokeDashoffset = circumference * (1 - progress);

  const ringColor =
    pct >= 100 ? '#10b981' : pct >= 80 ? '#f59e0b' : '#3b82f6';

  return (
    <div className="relative flex flex-col items-center justify-center select-none py-2">
      {/* Contenedor Circular Compacto w-44 h-44 */}
      <div className="relative w-44 h-44 flex items-center justify-center">
        {/* Anillo de Progreso Exterior */}
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox={`0 0 ${size} ${size}`}
          aria-hidden="true"
        >
          {/* Riel base sutil */}
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke="#e2e8f0"
            strokeWidth={strokeWidth}
            className="dark:stroke-slate-800"
          />

          {/* Progreso activo de 10h */}
          {isActive && progress > 0 && (
            <circle
              cx={center}
              cy={center}
              r={radius}
              fill="none"
              stroke={ringColor}
              strokeWidth={strokeWidth}
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
              strokeLinecap="round"
              transform={`rotate(-90 ${center} ${center})`}
              className="transition-[stroke-dashoffset,stroke] duration-1000 linear"
            />
          )}
        </svg>

        {!isActive ? (
          /* ================= ESTADO EN ESPERA ================= */
          <div className="relative w-[144px] h-[144px] rounded-full bg-white dark:bg-[#161E2E] shadow-[0_6px_20px_rgba(15,23,42,0.06)] border border-slate-100 dark:border-slate-800 flex flex-col items-center justify-center gap-1.5">
            <PlayTimerRingButton
              elapsedSeconds={actualSeconds}
              isRunning={false}
              onToggle={onStartShift}
              disabled={isLocating}
              size={64}
              maxHours={10}
              ariaLabel="Iniciar jornada laboral"
            />
            <span className="text-[11px] font-semibold tracking-widest text-slate-500 uppercase">
              {isLocating ? 'Ubicando' : 'INICIAR'}
            </span>
          </div>
        ) : (
          /* ================= ESTADO ACTIVO ================= */
          <div className="relative w-[144px] h-[144px] rounded-full bg-white dark:bg-[#161E2E] shadow-[0_6px_20px_rgba(15,23,42,0.06)] border border-slate-100 dark:border-slate-800 flex flex-col items-center justify-center gap-1.5 p-2 text-center">
            <PlayTimerRingButton
              elapsedSeconds={actualSeconds}
              isRunning={!isPaused}
              onToggle={onTogglePause || onEndShift}
              size={44}
              maxHours={10}
              ariaLabel={isPaused ? 'Reanudar actividad' : 'Pausar temporalmente'}
            />

            <div className="text-sm font-semibold text-slate-800 dark:text-slate-100 tabular-nums tracking-tight">
              {formattedTime}
            </div>

            <button
              type="button"
              onClick={onEndShift}
              className="px-3 py-0.5 text-[11px] font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors cursor-pointer"
            >
              Finalizar
            </button>
          </div>
        )}
      </div>

      {/* Selector de Tarea Activa cuando el turno está activo */}
      {isActive && onOpenTaskSelector && (
        <div className="mt-4 flex flex-col items-center gap-1.5 max-w-xs text-center">
          <button
            type="button"
            onClick={onOpenTaskSelector}
            className="group flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors cursor-pointer text-xs text-slate-700 dark:text-slate-300"
            title="Cambiar o seleccionar actividad de la jornada"
          >
            <span className="text-[11px] text-slate-400 font-medium">
              Actividad:
            </span>
            <span className="font-semibold truncate max-w-[160px] text-slate-800 dark:text-slate-200">
              {activeTaskTitle || 'Jornada general'}
            </span>
            {activeClientName && (
              <span className="text-[10px] text-slate-400 truncate max-w-[80px]">
                ({activeClientName})
              </span>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
