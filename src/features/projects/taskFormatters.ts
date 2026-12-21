const MONTHS_ES_SHORT = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

/**
 * Formatea el código formal de una actividad (ej. ACT-01, ACT-02, ACT-11).
 */
export function formatTaskCode(activityNumber?: number | null, fallbackIndex = 1): string {
  const numericValue =
    typeof activityNumber === 'number' && Number.isFinite(activityNumber) && activityNumber > 0
      ? Math.floor(activityNumber)
      : Math.max(1, Math.floor(fallbackIndex));
  return `ACT-${String(numericValue).padStart(2, '0')}`;
}

function parseLocalDate(dateStr?: string): Date | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  const ymdMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]) - 1;
    const day = Number(ymdMatch[3]);
    const d = new Date(year, month, day, 0, 0, 0, 0);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  parsed.setHours(0, 0, 0, 0);
  return parsed;
}

export interface ReadableDueDateResult {
  label: string;
  isUrgent: boolean;
  shortDate: string;
  relativeLabel: string;
}

/**
 * Convierte una fecha límite a formato humano en español:
 * - Si está vencida o vence pronto (<= 5 días): "Vence hoy", "Vence mañana", "En 2 días", "Vencida hace 3 días".
 * - Si falta más tiempo o ya está completada: "08 ene", "23 dic", "15 feb".
 */
export function formatReadableDueDate(
  dueDate?: string,
  isCompleted = false
): ReadableDueDateResult | null {
  const target = parseLocalDate(dueDate);
  if (!target) return null;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const diffDays = Math.round((target.getTime() - today.getTime()) / 86400000);
  const dayPadded = String(target.getDate()).padStart(2, '0');
  const monthAbbr = MONTHS_ES_SHORT[target.getMonth()] || '';
  const shortDate = `${dayPadded} ${monthAbbr}`;

  let relativeLabel = '';
  if (diffDays < 0) {
    const absDays = Math.abs(diffDays);
    relativeLabel = absDays === 1 ? 'Vencida ayer' : `Vencida hace ${absDays} días`;
  } else if (diffDays === 0) {
    relativeLabel = 'Vence hoy';
  } else if (diffDays === 1) {
    relativeLabel = 'Vence mañana';
  } else {
    relativeLabel = `En ${diffDays} días`;
  }

  if (isCompleted) {
    return {
      label: shortDate,
      isUrgent: false,
      shortDate,
      relativeLabel: 'Concluida',
    };
  }

  if (diffDays < 0) {
    return {
      label: relativeLabel,
      isUrgent: true,
      shortDate,
      relativeLabel,
    };
  }

  if (diffDays === 0) {
    return {
      label: 'Vence hoy',
      isUrgent: true,
      shortDate,
      relativeLabel,
    };
  }

  if (diffDays === 1) {
    return {
      label: 'Vence mañana',
      isUrgent: false,
      shortDate,
      relativeLabel,
    };
  }

  if (diffDays <= 5) {
    return {
      label: `En ${diffDays} días`,
      isUrgent: false,
      shortDate,
      relativeLabel,
    };
  }

  return {
    label: shortDate,
    isUrgent: false,
    shortDate,
    relativeLabel,
  };
}

/**
 * Formatea fecha completa para el Drawer lateral: "08 ene 2027 · En 18 días".
 */
export function formatDrawerDueDate(dueDate?: string, isCompleted = false): string {
  const target = parseLocalDate(dueDate);
  if (!target) return 'Sin fecha definida';

  const dayPadded = String(target.getDate()).padStart(2, '0');
  const monthAbbr = MONTHS_ES_SHORT[target.getMonth()] || '';
  const fullDate = `${dayPadded} ${monthAbbr} ${target.getFullYear()}`;
  const info = formatReadableDueDate(dueDate, isCompleted);
  if (!info || isCompleted) return fullDate;
  return `${fullDate} · ${info.relativeLabel}`;
}
