import React from 'react';

export interface PlayTimerRingButtonProps {
  elapsedSeconds: number;
  isRunning: boolean;
  onToggle: (e?: React.MouseEvent<HTMLButtonElement>) => void;
  maxHours?: number;
  size?: number;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

function formatSecondsHHMM(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m`;
}

export function PlayTimerRingButton({
  elapsedSeconds,
  isRunning,
  onToggle,
  maxHours = 10,
  size = 40,
  disabled = false,
  className = '',
  ariaLabel,
}: PlayTimerRingButtonProps) {
  const MAX_SECONDS = Math.max(1, maxHours * 3600);
  const safeElapsed = Math.max(0, elapsedSeconds || 0);
  const progress = Math.min(1, Math.max(0, safeElapsed / MAX_SECONDS));
  const pct = Math.round(progress * 100);

  const radius = 20;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - progress);

  // Color del anillo de progreso: 0-79% azul, 80-99% ámbar, 100% verde esmeralda
  const ringColor =
    pct >= 100 ? '#10b981' : pct >= 80 ? '#f59e0b' : '#3b82f6';

  const currentFormatted = formatSecondsHHMM(safeElapsed);
  const maxFormatted = `${String(maxHours).padStart(2, '0')}h 00m`;
  const tooltipText = `${currentFormatted} / ${maxFormatted} (${pct}%) — ${
    isRunning ? 'Clic para pausar' : 'Clic para iniciar'
  }`;

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(e) => onToggle(e)}
      title={tooltipText}
      aria-label={ariaLabel || tooltipText}
      style={{ width: size, height: size }}
      className={`group relative inline-flex items-center justify-center shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-transform active:scale-95 ${className}`}
    >
      <svg
        viewBox="0 0 48 48"
        className="w-full h-full overflow-visible"
        aria-hidden="true"
      >
        {/* Capa 1: Sombra desplazada en línea gris (atrás) */}
        <g transform="translate(2, 2.5)">
          <circle
            cx="24"
            cy="24"
            r={radius}
            fill="none"
            stroke="#cbd5e1"
            strokeWidth="2.5"
            className="dark:stroke-slate-700"
          />
          {isRunning ? (
            <g stroke="#cbd5e1" strokeWidth="2.5" strokeLinecap="round" className="dark:stroke-slate-700">
              <line x1="20" y1="16.5" x2="20" y2="31.5" />
              <line x1="28" y1="16.5" x2="28" y2="31.5" />
            </g>
          ) : (
            <polygon
              points="19.5,15.5 33,24 19.5,32.5"
              fill="none"
              stroke="#cbd5e1"
              strokeWidth="2.5"
              strokeLinejoin="round"
              className="dark:stroke-slate-700"
            />
          )}
        </g>

        {/* Anillo exterior punteado con rotación continua lenta mientras corre */}
        {isRunning && (
          <circle
            cx="24"
            cy="24"
            r="22.5"
            fill="none"
            stroke={ringColor}
            strokeWidth="1.2"
            strokeDasharray="3 4"
            opacity="0.7"
            style={{ transformOrigin: '24px 24px' }}
            className="animate-[spin_12s_linear_infinite]"
          />
        )}

        {/* Capa 2: Contorno principal base (frente) */}
        <circle
          cx="24"
          cy="24"
          r={radius}
          fill="none"
          stroke={isRunning ? '#1d4ed8' : '#1e293b'}
          strokeWidth="2.5"
          className={
            isRunning
              ? 'transition-colors duration-300'
              : 'dark:stroke-slate-300 transition-colors duration-300'
          }
        />

        {/* Circunferencia de progreso real (10 horas = 36,000 s) */}
        {progress > 0 && (
          <circle
            cx="24"
            cy="24"
            r={radius}
            fill="none"
            stroke={ringColor}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            transform="rotate(-90 24 24)"
            className="transition-[stroke-dashoffset,stroke] duration-1000 linear"
          />
        )}

        {/* Icono central con transición de giro suave al activar/pausar */}
        <g
          style={{
            transform: isRunning ? 'rotate(180deg)' : 'rotate(0deg)',
            transformOrigin: '24px 24px',
          }}
          className="transition-transform duration-300 ease-out"
        >
          {isRunning ? (
            <g
              stroke="#1d4ed8"
              strokeWidth="2.5"
              strokeLinecap="round"
              className="dark:stroke-blue-400"
            >
              <line x1="20" y1="16.5" x2="20" y2="31.5" />
              <line x1="28" y1="16.5" x2="28" y2="31.5" />
            </g>
          ) : (
            <polygon
              points="19.5,15.5 33,24 19.5,32.5"
              fill="none"
              stroke="#1e293b"
              strokeWidth="2.5"
              strokeLinejoin="round"
              className="dark:stroke-slate-200 group-hover:stroke-blue-600 transition-colors"
            />
          )}
        </g>
      </svg>
    </button>
  );
}
