import { useState, useMemo } from 'react';
import { useCheckinStore, type CheckinRecord } from '../../store/useCheckinStore';
import { format, isSameDay } from 'date-fns';
import { es } from 'date-fns/locale';
import { 
  ChevronLeft, 
  ChevronRight, 
  Check, 
  AlertCircle, 
  Clock, 
  MapPin, 
  X 
} from 'lucide-react';

interface DayDetailData {
  date: Date;
  hasRecord: boolean;
  entryTimeStr: string;
  exitTimeStr: string;
  isLate: boolean;
  minutesLate: number;
  isWeekend: boolean;
  address: string;
  isToday: boolean;
  isActiveNow: boolean;
}

export function StripCardCalendar() {
  const { history, activeCheckin } = useCheckinStore();

  const today = useMemo(() => new Date(), []);
  const [selectedDayDetail, setSelectedDayDetail] = useState<DayDetailData | null>(null);
  const [selectedDateIso, setSelectedDateIso] = useState<string>(() =>
    format(new Date(), 'yyyy-MM-dd')
  );
  // Ventana semanal: 0 = últimos 7 días hasta hoy, 1 = semana anterior, etc.
  const [weekOffset, setWeekOffset] = useState<number>(0);

  const daysToDisplay = useMemo(() => {
    const endDate = new Date(today.getFullYear(), today.getMonth(), today.getDate() - weekOffset * 7);
    const list: Date[] = [];
    for (let i = 6; i >= 0; i--) {
      list.push(new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate() - i));
    }
    return list;
  }, [today, weekOffset]);

  // Navegación semanal con < y >
  const handlePrevWeek = () => {
    setWeekOffset((prev) => prev + 1);
  };

  const handleNextWeek = () => {
    setWeekOffset((prev) => Math.max(0, prev - 1));
  };

  const handleGoToToday = () => {
    setWeekOffset(0);
    setSelectedDateIso(format(today, 'yyyy-MM-dd'));
  };

  // Obtener la información del check-in para una fecha específica
  const getDayEntry = (dateObj: Date): DayDetailData => {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    const isoStr = `${y}-${m}-${d}`;

    const isToday = isSameDay(dateObj, today);
    const dayOfWeek = dateObj.getDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

    // Si es hoy y hay check-in activo
    if (isToday && activeCheckin) {
      const entryTime = activeCheckin.checkInTimeMs
        ? format(new Date(activeCheckin.checkInTimeMs), 'hh:mm a')
        : '09:00 AM';
      return {
        date: dateObj,
        hasRecord: true,
        entryTimeStr: entryTime,
        exitTimeStr: 'En curso...',
        isLate: Boolean(activeCheckin.isLate || activeCheckin.minutesLate > 0),
        minutesLate: activeCheckin.minutesLate || 0,
        isWeekend,
        address: activeCheckin.address || 'Ubicación no disponible',
        isToday: true,
        isActiveNow: true,
      };
    }

    const records = history.filter((r) => r.date === isoStr);

    if (records.length === 0) {
      return {
        date: dateObj,
        hasRecord: false,
        entryTimeStr: '—',
        exitTimeStr: '—',
        isLate: false,
        minutesLate: 0,
        isWeekend,
        address: isWeekend ? 'Día de descanso laboral' : 'Sin registro de asistencia',
        isToday,
        isActiveNow: false,
      };
    }

    // Tomar el check-in más temprano del día
    const validRecordsWithTime = records.filter((r) => r.checkInTimeMs);
    const primaryRecord: CheckinRecord =
      validRecordsWithTime.length > 0
        ? validRecordsWithTime.reduce((earliest, cur) =>
            cur.checkInTimeMs! < earliest.checkInTimeMs! ? cur : earliest
          , validRecordsWithTime[0])
        : records[0];

    const entryTimeStr = primaryRecord.checkInTimeMs
      ? format(new Date(primaryRecord.checkInTimeMs), 'hh:mm a')
      : '09:00 AM';

    const exitTimeStr = primaryRecord.checkOutTimeMs
      ? format(new Date(primaryRecord.checkOutTimeMs), 'hh:mm a')
      : isToday ? 'En curso...' : '07:00 PM';

    return {
      date: dateObj,
      hasRecord: true,
      entryTimeStr,
      exitTimeStr,
      isLate: Boolean(primaryRecord.isLate || primaryRecord.minutesLate > 0),
      minutesLate: primaryRecord.minutesLate || 0,
      isWeekend,
      address: primaryRecord.address || 'Corporativo Russell Bedford, CDMX',
      isToday,
      isActiveNow: isToday && Boolean(activeCheckin),
    };
  };

  const referenceDate = daysToDisplay[daysToDisplay.length - 1] || today;
  const monthTitle = format(referenceDate, 'MMMM yyyy', { locale: es });
  const formattedMonthTitle = monthTitle.charAt(0).toUpperCase() + monthTitle.slice(1);

  return (
    <div className="w-full max-w-2xl mx-auto bg-white dark:bg-[#121826] rounded-2xl shadow-[0_2px_12px_rgba(15,23,42,0.04)] p-4 animate-fade-in space-y-3.5 select-none">
      {/* 1. Cabecera Minimalista y Sobria */}
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100 tracking-tight">
          {formattedMonthTitle}
        </h3>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleGoToToday}
            className="text-xs font-medium text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 px-2.5 py-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title="Ir al día de hoy"
          >
            Hoy
          </button>

          <div className="flex items-center gap-0.5 bg-slate-50 dark:bg-slate-800/60 rounded-lg p-0.5">
            <button
              type="button"
              onClick={handlePrevWeek}
              className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="Semana anterior"
              aria-label="Semana anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleNextWeek}
              disabled={weekOffset === 0}
              className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-white dark:hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
              title="Semana siguiente"
              aria-label="Semana siguiente"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* 2. Tira de 7 Días Completos Centrados (Sin Scroll Horizontal Grueso) */}
      <div className="grid grid-cols-7 gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar py-0.5">
        {daysToDisplay.map((dateObj, idx) => {
          const entry = getDayEntry(dateObj);
          const dayName = format(dateObj, 'E', { locale: es }).toUpperCase().slice(0, 3);
          const dayNumber = format(dateObj, 'd');
          const isoKey = format(dateObj, 'yyyy-MM-dd');
          const isSelected = isoKey === selectedDateIso;

          return (
            <button
              key={idx}
              type="button"
              onClick={() => {
                setSelectedDateIso(isoKey);
                setSelectedDayDetail(entry);
              }}
              className={`flex flex-col items-center justify-between py-2 px-1 h-20 rounded-xl transition-all duration-150 cursor-pointer ${
                isSelected
                  ? 'bg-blue-50/70 dark:bg-blue-950/30 border border-blue-500/80 text-blue-700 dark:text-blue-400'
                  : 'border border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-600 dark:text-slate-300'
              }`}
              title={`Ver detalle del ${dayName} ${dayNumber}`}
            >
              {/* Día de la semana */}
              <span
                className={`text-[10px] font-semibold tracking-wider ${
                  isSelected ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {dayName}
              </span>

              {/* Número de día */}
              <span
                className={`text-base font-semibold tabular-nums tracking-tight ${
                  isSelected ? 'text-blue-700 dark:text-blue-400' : 'text-slate-800 dark:text-slate-100'
                }`}
              >
                {dayNumber}
              </span>

              {/* Estado visual en un solo icono minimalista en la base */}
              <div className="flex items-center justify-center h-4">
                {entry.hasRecord ? (
                  entry.isLate ? (
                    <span
                      className="w-4 h-4 rounded-full bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center p-0.5"
                      title={`Retardo: +${entry.minutesLate}m`}
                    >
                      <AlertCircle className="w-3 h-3 stroke-[2.5]" />
                    </span>
                  ) : (
                    <span
                      className="w-4 h-4 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center p-0.5"
                      title="Asistencia puntual a tiempo"
                    >
                      <Check className="w-3 h-3 stroke-[2.5]" />
                    </span>
                  )
                ) : (
                  <span className="w-3 h-0.5 bg-slate-200 dark:bg-slate-700 rounded-full my-1.5" />
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* 3. Modal / Popover de Detalle al Dar Clic */}
      {selectedDayDetail && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4 animate-fade-in"
          onClick={() => setSelectedDayDetail(null)}
        >
          <div 
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4 animate-scale-up"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cabecera del Detalle */}
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Detalle de Asistencia
                </p>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white capitalize mt-0.5">
                  {format(selectedDayDetail.date, "EEEE d 'de' MMMM, yyyy", { locale: es })}
                </h4>
              </div>

              <button
                type="button"
                onClick={() => setSelectedDayDetail(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-white p-1 rounded-lg transition-colors cursor-pointer"
                title="Cerrar"
                aria-label="Cerrar detalle"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Badge de Puntualidad */}
            <div>
              {selectedDayDetail.hasRecord ? (
                selectedDayDetail.isLate ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400 border border-rose-200/80 dark:border-rose-900/50">
                    <AlertCircle className="w-3.5 h-3.5 stroke-[2.5]" />
                    Retardo (+{selectedDayDetail.minutesLate} min)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-900/50">
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                    A tiempo
                  </span>
                )
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                  {selectedDayDetail.isWeekend ? 'Día de Descanso' : 'Sin Registro'}
                </span>
              )}
            </div>

            {/* Bloques de Horarios: Entrada y Salida */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-1.5 text-slate-400 text-[11px] font-medium mb-1">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Entrada</span>
                </div>
                <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  {selectedDayDetail.entryTimeStr}
                </p>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-1.5 text-slate-400 text-[11px] font-medium mb-1">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Salida</span>
                </div>
                <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  {selectedDayDetail.exitTimeStr}
                </p>
              </div>
            </div>

            {/* Ubicación de Registro */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 flex items-start gap-2.5">
              <MapPin className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <div className="text-xs">
                <p className="text-slate-400 font-medium text-[10px] uppercase tracking-wider">
                  Ubicación de Marcaje
                </p>
                <p className="text-slate-700 dark:text-slate-200 font-medium mt-0.5 leading-relaxed">
                  {selectedDayDetail.address}
                </p>
              </div>
            </div>

            {/* Botón Cerrar */}
            <button
              type="button"
              onClick={() => setSelectedDayDetail(null)}
              className="w-full py-2 px-4 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
