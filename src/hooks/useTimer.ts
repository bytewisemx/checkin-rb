import { useState, useEffect } from 'react';
import type { PauseBlock } from '../store/useCheckinStore';
import {
  MAX_CONTINUOUS_SHIFT_MINUTES,
  MAX_CONTINUOUS_SHIFT_MS,
  formatMinutesSexagesimal,
} from '../services/attendanceService';

/**
 * Hook de cronómetro inmutable que no se rompe si se cierra la pestaña.
 * Usa los timestamps originales en milisegundos y resta las pausas.
 * Aplica tope máximo obligatorio de 12 horas continuas (720 minutos -> 12h 00m)
 * y soporta congelamiento en maxEndMs (ej. corte a 12h o 23:59:00).
 */
export function useImmutableTimer(
  inicioTurnoMs: number | null,
  pausas: PauseBlock[] = [],
  limiteMaximoMs?: number | null
) {
  const [tiempoFormateado, setTiempoFormateado] = useState('00:00:00');
  const [tiempoCorto, setTiempoCorto] = useState('0h 00m');
  const [excedioLimite, setExcedioLimite] = useState(false);
  const [truncado12h, setTruncado12h] = useState(false);
  const [tiempoTranscurridoSegundos, setTiempoTranscurridoSegundos] = useState(0);

  useEffect(() => {
    if (!inicioTurnoMs) {
      setTiempoFormateado('00:00:00');
      setTiempoCorto('0h 00m');
      setExcedioLimite(false);
      setTruncado12h(false);
      setTiempoTranscurridoSegundos(0);
      return;
    }

    const actualizarConteo = () => {
      const tope12hMs = inicioTurnoMs + MAX_CONTINUOUS_SHIFT_MS;
      const topeEfectivoMs = limiteMaximoMs ? Math.min(limiteMaximoMs, tope12hMs) : tope12hMs;
      const ahoraBrutoMs = Date.now();
      const minutosBrutosTranscurridos = Math.floor((ahoraBrutoMs - inicioTurnoMs) / 60000);
      const alcanzoTope12h = minutosBrutosTranscurridos >= MAX_CONTINUOUS_SHIFT_MINUTES;

      const ahoraMs = Math.min(ahoraBrutoMs, topeEfectivoMs);
      let totalPausaMs = 0;

      pausas.forEach((p) => {
        if (p.endMs) {
          totalPausaMs += Math.max(0, Math.min(p.endMs, ahoraMs) - p.startMs);
        } else {
          totalPausaMs += Math.max(0, ahoraMs - p.startMs);
        }
      });

      const tiempoEfectivoMs = Math.min(
        MAX_CONTINUOUS_SHIFT_MS,
        Math.max(0, ahoraMs - inicioTurnoMs - totalPausaMs)
      );

      const excedeJornada = tiempoEfectivoMs > 36000000; // 10 horas
      setExcedioLimite(excedeJornada);
      setTruncado12h(alcanzoTope12h);

      const segundosTotales = alcanzoTope12h
        ? MAX_CONTINUOUS_SHIFT_MINUTES * 60
        : Math.floor(tiempoEfectivoMs / 1000);
      setTiempoTranscurridoSegundos(segundosTotales);

      const horas = Math.floor(segundosTotales / 3600);
      const minutos = Math.floor((segundosTotales % 3600) / 60);
      const segundos = segundosTotales % 60;

      setTiempoFormateado(
        `${horas.toString().padStart(2, '0')}:${minutos.toString().padStart(2, '0')}:${segundos
          .toString()
          .padStart(2, '0')}`
      );
      setTiempoCorto(formatMinutesSexagesimal(Math.floor(segundosTotales / 60)));
    };

    actualizarConteo();
    const intervalo = setInterval(actualizarConteo, 1000);

    return () => clearInterval(intervalo);
  }, [inicioTurnoMs, pausas, limiteMaximoMs]);

  return {
    // Atributos estándar en español natural
    tiempoFormateado,
    tiempoCorto,
    excedioLimite,
    truncado12h,
    tiempoTranscurridoSegundos,
    // Compatibilidad con llamadas existentes
    durationStr: tiempoFormateado,
    formattedShort: tiempoCorto,
    isOverTime: excedioLimite,
    isTruncated12h: truncado12h,
    secondsElapsed: tiempoTranscurridoSegundos,
  };
}
