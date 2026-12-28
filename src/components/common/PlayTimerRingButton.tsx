import React from 'react';

export interface PlayTimerRingButtonProps {
  tiempoTranscurridoSegundos?: number;
  estaCorriendo?: boolean;
  alAlternar?: (e?: React.MouseEvent<HTMLButtonElement>) => void;
  horasMaximas?: number;
  tamano?: number;
  deshabilitado?: boolean;
  etiquetaAccesible?: string;
  // Compatibilidad con llamadas existentes
  elapsedSeconds?: number;
  isRunning?: boolean;
  onToggle?: (e?: React.MouseEvent<HTMLButtonElement>) => void;
  maxHours?: number;
  size?: number;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

function formatearSegundosHHMM(totalSegundos: number): string {
  const seguro = Math.max(0, Math.floor(totalSegundos || 0));
  const horas = Math.floor(seguro / 3600);
  const minutos = Math.floor((seguro % 3600) / 60);
  return `${String(horas).padStart(2, '0')}h ${String(minutos).padStart(2, '0')}m`;
}

export function PlayTimerRingButton({
  tiempoTranscurridoSegundos,
  estaCorriendo,
  alAlternar,
  horasMaximas,
  tamano,
  deshabilitado,
  etiquetaAccesible,
  elapsedSeconds,
  isRunning,
  onToggle,
  maxHours = 10,
  size = 40,
  disabled = false,
  className = '',
  ariaLabel,
}: PlayTimerRingButtonProps) {
  const segundosEfectivos = tiempoTranscurridoSegundos ?? elapsedSeconds ?? 0;
  const corriendoEfectivo = estaCorriendo ?? isRunning ?? false;
  const manejarAlternar = alAlternar ?? onToggle;
  const horasMeta = horasMaximas ?? maxHours;
  const tamanoPx = tamano ?? size;
  const estaDeshabilitado = deshabilitado ?? disabled;
  const etiqueta = etiquetaAccesible ?? ariaLabel;

  const MAX_SEGUNDOS = Math.max(1, horasMeta * 3600);
  const seguroTranscurrido = Math.max(0, segundosEfectivos || 0);
  const progreso = Math.min(1, Math.max(0, seguroTranscurrido / MAX_SEGUNDOS));
  const porcentaje = Math.round(progreso * 100);

  const radio = 20;
  const circunferencia = 2 * Math.PI * radio;
  const desplazamientoTrazo = circunferencia * (1 - progreso);

  // Color del anillo de progreso: 0-79% azul, 80-99% ámbar, 100% verde esmeralda
  const colorAnillo =
    porcentaje >= 100 ? '#10b981' : porcentaje >= 80 ? '#f59e0b' : '#3b82f6';

  const tiempoActualFormateado = formatearSegundosHHMM(seguroTranscurrido);
  const metaFormateada = `${String(horasMeta).padStart(2, '0')}h 00m`;
  const textoTooltip = `${tiempoActualFormateado} / ${metaFormateada} (${porcentaje}%) — ${
    corriendoEfectivo ? 'Clic para pausar' : 'Clic para iniciar'
  }`;

  // Mantener alias locales claros para el JSX SVG
  const radius = radio;
  const circumference = circunferencia;
  const strokeDashoffset = desplazamientoTrazo;
  const ringColor = colorAnillo;
  const progress = progreso;
  const isRunningResolved = corriendoEfectivo;

  return (
    <button
      type="button"
      disabled={estaDeshabilitado}
      onClick={(e) => manejarAlternar?.(e)}
      title={textoTooltip}
      aria-label={etiqueta || textoTooltip}
      style={{ width: tamanoPx, height: tamanoPx }}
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
          {isRunningResolved ? (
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
        {isRunningResolved && (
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
          stroke={isRunningResolved ? '#1d4ed8' : '#1e293b'}
          strokeWidth="2.5"
          className={
            isRunningResolved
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
            transform: isRunningResolved ? 'rotate(180deg)' : 'rotate(0deg)',
            transformOrigin: '24px 24px',
          }}
          className="transition-transform duration-300 ease-out"
        >
          {isRunningResolved ? (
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
