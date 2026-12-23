import { Minus, Plus } from 'lucide-react';
import { formatMinutesSexagesimal } from '../../services/attendanceService';

export interface DurationPickerProps {
  totalMinutes: number;
  onChange: (newTotalMinutes: number) => void;
  baseMinutes?: number;
  budgetMinutes?: number;
  maxMinutes?: number;
  disabled?: boolean;
  showDifference?: boolean;
}

function formatDeltaShort(absMinutes: number): string {
  const safe = Math.max(0, Math.round(absMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function DurationPicker({
  totalMinutes,
  onChange,
  baseMinutes,
  budgetMinutes,
  maxMinutes,
  disabled = false,
  showDifference = true,
}: DurationPickerProps) {
  const safeTotal = Math.max(0, Math.round(totalMinutes || 0));
  const hours = Math.floor(safeTotal / 60);
  const minutes = safeTotal % 60;

  const applyMinutes = (nextTotal: number) => {
    if (disabled) return;
    let clamped = Math.max(0, Math.round(nextTotal));
    if (typeof maxMinutes === 'number' && maxMinutes >= 0) {
      clamped = Math.min(maxMinutes, clamped);
    }
    onChange(clamped);
  };

  const handleHoursInput = (raw: string) => {
    const parsed = parseInt(raw, 10);
    const nextH = Number.isNaN(parsed) ? 0 : Math.max(0, parsed);
    applyMinutes(nextH * 60 + minutes);
  };

  const handleMinutesInput = (raw: string) => {
    const parsed = parseInt(raw, 10);
    if (Number.isNaN(parsed)) {
      applyMinutes(hours * 60);
      return;
    }
    if (parsed > 59) {
      applyMinutes(hours * 60 + 59);
      return;
    }
    if (parsed < 0) {
      applyMinutes(hours * 60);
      return;
    }
    applyMinutes(hours * 60 + parsed);
  };

  const handleStepHours = (delta: number) => {
    const nextH = Math.max(0, hours + delta);
    applyMinutes(nextH * 60 + minutes);
  };

  const handleStepMinutes = (delta: number) => {
    if (delta < 0 && minutes === 0) {
      if (hours > 0) {
        applyMinutes((hours - 1) * 60 + 55);
      }
      return;
    }
    if (delta > 0 && minutes === 59) {
      applyMinutes((hours + 1) * 60);
      return;
    }
    applyMinutes(safeTotal + delta);
  };

  const hasBase = typeof baseMinutes === 'number';
  const safeBase = hasBase ? Math.max(0, Math.round(baseMinutes as number)) : 0;
  const diffMin = safeTotal - safeBase;

  return (
    <div className="space-y-3">
      {/* Selector Dual: Horas y Minutos */}
      <div className="grid grid-cols-2 gap-3">
        {/* Campo Horas */}
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Horas
          </span>
          <div className="flex items-center justify-between bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 rounded-xl px-2 py-1.5">
            <button
              type="button"
              disabled={disabled || hours <= 0}
              onClick={() => handleStepHours(-1)}
              className="w-8 h-8 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200/70 dark:border-slate-700 text-slate-600 dark:text-slate-200 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
              aria-label="Restar 1 hora"
              title="Restar 1 hora"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>

            <div className="flex items-baseline justify-center gap-1 min-w-0 px-1">
              <input
                type="number"
                min={0}
                disabled={disabled}
                value={hours}
                onChange={(e) => handleHoursInput(e.target.value)}
                aria-label="Horas"
                className="w-12 bg-transparent text-center tabular-nums font-semibold text-2xl text-slate-800 dark:text-slate-100 focus:outline-none disabled:opacity-50"
              />
              <span className="text-xs font-semibold text-slate-400">h</span>
            </div>

            <button
              type="button"
              disabled={disabled}
              onClick={() => handleStepHours(1)}
              className="w-8 h-8 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200/70 dark:border-slate-700 text-slate-600 dark:text-slate-200 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
              aria-label="Sumar 1 hora"
              title="Sumar 1 hora"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Campo Minutos */}
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Minutos
          </span>
          <div className="flex items-center justify-between bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 rounded-xl px-2 py-1.5">
            <button
              type="button"
              disabled={disabled || safeTotal <= 0}
              onClick={() => handleStepMinutes(-1)}
              className="w-8 h-8 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200/70 dark:border-slate-700 text-slate-600 dark:text-slate-200 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
              aria-label="Restar 1 minuto"
              title="Restar 1 minuto"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>

            <div className="flex items-baseline justify-center gap-1 min-w-0 px-1">
              <input
                type="number"
                min={0}
                max={59}
                disabled={disabled}
                value={String(minutes).padStart(2, '0')}
                onChange={(e) => handleMinutesInput(e.target.value)}
                aria-label="Minutos"
                className="w-12 bg-transparent text-center tabular-nums font-semibold text-2xl text-slate-800 dark:text-slate-100 focus:outline-none disabled:opacity-50"
              />
              <span className="text-xs font-semibold text-slate-400">min</span>
            </div>

            <button
              type="button"
              disabled={disabled}
              onClick={() => handleStepMinutes(1)}
              className="w-8 h-8 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200/70 dark:border-slate-700 text-slate-600 dark:text-slate-200 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
              aria-label="Sumar 1 minuto"
              title="Sumar 1 minuto"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Atajos rápidos de ajuste */}
      {!disabled && (
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { label: '-30m', delta: -30 },
            { label: '-15m', delta: -15 },
            { label: '+15m', delta: 15 },
            { label: '+30m', delta: 30 },
            { label: '+1h', delta: 60 },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => applyMinutes(safeTotal + preset.delta)}
              className="bg-slate-100 hover:bg-blue-50 hover:text-blue-700 dark:bg-slate-800 dark:hover:bg-blue-950/50 dark:hover:text-blue-300 text-slate-600 dark:text-slate-300 text-xs font-medium px-2.5 py-1 rounded-full transition-colors cursor-pointer tabular-nums"
            >
              {preset.label}
            </button>
          ))}

          {typeof budgetMinutes === 'number' && budgetMinutes > 0 && (
            <button
              type="button"
              onClick={() => applyMinutes(budgetMinutes)}
              className="bg-slate-100 hover:bg-blue-50 hover:text-blue-700 dark:bg-slate-800 dark:hover:bg-blue-950/50 dark:hover:text-blue-300 text-slate-600 dark:text-slate-300 text-xs font-medium px-2.5 py-1 rounded-full transition-colors cursor-pointer tabular-nums"
            >
              Usar presupuesto ({formatMinutesSexagesimal(budgetMinutes)})
            </button>
          )}

          {hasBase && safeTotal !== safeBase && (
            <button
              type="button"
              onClick={() => applyMinutes(safeBase)}
              className="bg-slate-100 hover:bg-blue-50 hover:text-blue-700 dark:bg-slate-800 dark:hover:bg-blue-950/50 dark:hover:text-blue-300 text-slate-600 dark:text-slate-300 text-xs font-medium px-2.5 py-1 rounded-full transition-colors cursor-pointer tabular-nums"
            >
              Restaurar cronómetro ({formatMinutesSexagesimal(safeBase)})
            </button>
          )}
        </div>
      )}

      {/* Diferencia clara respecto al cronómetro */}
      {showDifference && hasBase && (
        <div className="text-xs tabular-nums">
          {diffMin === 0 ? (
            <span className="text-slate-400">
              Sin cambios respecto al cronómetro ({formatMinutesSexagesimal(safeBase)})
            </span>
          ) : diffMin > 0 ? (
            <span className="text-blue-600 dark:text-blue-400 font-medium">
              +{formatDeltaShort(diffMin)} respecto al cronómetro
            </span>
          ) : (
            <span className="text-amber-600 dark:text-amber-400 font-medium">
              -{formatDeltaShort(Math.abs(diffMin))} respecto al cronómetro
            </span>
          )}
        </div>
      )}
    </div>
  );
}
