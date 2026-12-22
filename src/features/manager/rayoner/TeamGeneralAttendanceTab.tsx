import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Search,
  Download,
  Eye,
  Wrench,
  X,
  Check,
  Clock,
} from 'lucide-react';
import { UserAvatar } from '../../../components/common/UserAvatar';
import { LiveTimerCell } from '../../../components/common/LiveTimerCell';
import {
  formatMinutesSexagesimal,
  regularizeAttendanceInFirestore,
  type AttendanceDocument,
} from '../../../services/attendanceService';
import { useAuditStore } from '../../../store/useAuditStore';
import { useCheckinStore } from '../../../store/useCheckinStore';
import { useRayonerStore } from '../../../store/useRayonerStore';
import { normalizeRole } from '../../../services/rbac';

type PeriodFilter = 'today' | 'week' | 'fortnight' | 'month';
type PunctualityFilter = 'all' | 'on_time' | 'late' | 'absent';

interface TeamGeneralAttendanceTabProps {
  teamMembers: ReturnType<typeof useRayonerStore.getState>['teamMembers'];
  firestoreAttendance: AttendanceDocument[];
  activeWorkers: ReturnType<typeof useRayonerStore.getState>['activeWorkers'];
  todayIso: string;
  onOpenMemberHistory: (email: string, recordId?: string | null) => void;
}

const MONTHS_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function formatReadableDateShortEs(isoOrDate?: string | null): string {
  if (!isoOrDate) return '—';
  const normalized = isoOrDate.length === 10 ? `${isoOrDate}T12:00:00` : isoOrDate;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return isoOrDate;
  const day = String(d.getDate()).padStart(2, '0');
  const month = MONTHS_ES[d.getMonth()] || '';
  const year = d.getFullYear();
  return `${day} ${month} ${year}`;
}

export function formatTime12hEs(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  let hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const period = hours >= 12 ? 'pm' : 'am';
  hours = hours % 12 || 12;
  return `${String(hours).padStart(2, '0')}:${minutes} ${period}`;
}

export function computeLateMinutes(checkInIso?: string | null): number {
  if (!checkInIso) return 0;
  const d = new Date(checkInIso);
  if (Number.isNaN(d.getTime())) return 0;
  const totalMin = d.getHours() * 60 + d.getMinutes();
  const threshold = 9 * 60 + 15; // 09:15 am
  return totalMin > threshold ? totalMin - threshold : 0;
}

interface GeneralAttendanceRow {
  rowKey: string;
  member: TeamGeneralAttendanceTabProps['teamMembers'][number];
  record: AttendanceDocument | null;
  dateStr: string;
  punctuality: 'on_time' | 'late' | 'absent';
  lateMinutes: number;
  isExemptFacial: boolean;
  isLiveToday: boolean;
  activeWorker: ReturnType<typeof useRayonerStore.getState>['activeWorkers'][number] | null;
}

export function TeamGeneralAttendanceTab({
  teamMembers,
  firestoreAttendance,
  activeWorkers,
  todayIso,
  onOpenMemberHistory,
}: TeamGeneralAttendanceTabProps) {
  const { user, addToast } = useCheckinStore();
  const normRole = normalizeRole(user?.role);
  const canRegularize = normRole === 'Socio' || normRole === 'Gerente' || normRole === 'TI';

  const [period, setPeriod] = useState<PeriodFilter>('today');
  const [punctualityFilter, setPunctualityFilter] = useState<PunctualityFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');

  // Modal ligero de regularización manual
  const [regModalRow, setRegModalRow] = useState<GeneralAttendanceRow | null>(null);
  const [regExitTime, setRegExitTime] = useState('18:00');
  const [regNote, setRegNote] = useState('');
  const [isSavingReg, setIsSavingReg] = useState(false);

  const memberIdsSet = useMemo(() => new Set(teamMembers.map((m) => m.id)), [teamMembers]);
  const memberById = useMemo(() => {
    const map = new Map<string, TeamGeneralAttendanceTabProps['teamMembers'][number]>();
    teamMembers.forEach((m) => map.set(m.id, m));
    return map;
  }, [teamMembers]);

  // Rango de fechas según periodo
  const periodRange = useMemo(() => {
    const now = new Date(`${todayIso}T12:00:00`);
    const endIso = todayIso;
    let startDate = new Date(now);

    if (period === 'week') {
      const dayOfWeek = now.getDay(); // 0 dom - 6 sab
      const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
      startDate.setDate(now.getDate() - diffToMonday);
    } else if (period === 'fortnight') {
      const day = now.getDate();
      startDate = new Date(now.getFullYear(), now.getMonth(), day <= 15 ? 1 : 16, 12, 0, 0);
    } else if (period === 'month') {
      startDate = new Date(now.getFullYear(), now.getMonth(), 1, 12, 0, 0);
    }

    const startIso = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, '0')}-${String(
      startDate.getDate()
    ).padStart(2, '0')}`;
    return { startIso, endIso };
  }, [period, todayIso]);

  const rows = useMemo<GeneralAttendanceRow[]>(() => {
    const list: GeneralAttendanceRow[] = [];

    if (period === 'today') {
      // Para Hoy: mostrar a todo el equipo (los que checaron y los que están sin registro)
      const latestByMember = new Map<string, AttendanceDocument>();
      firestoreAttendance.forEach((rec) => {
        if (rec.date === todayIso && memberIdsSet.has(rec.userId)) {
          const prev = latestByMember.get(rec.userId);
          if (!prev || (rec.checkIn?.timestampMs || 0) > (prev.checkIn?.timestampMs || 0)) {
            latestByMember.set(rec.userId, rec);
          }
        }
      });

      teamMembers.forEach((member) => {
        const rec = latestByMember.get(member.id) || null;
        const lateMin = rec?.checkIn?.timestamp ? computeLateMinutes(rec.checkIn.timestamp) : 0;
        const punctuality: 'on_time' | 'late' | 'absent' = !rec
          ? 'absent'
          : lateMin > 0
            ? 'late'
            : 'on_time';
        const activeWorker = activeWorkers.find((w) => w.userId === member.id && w.isRunning) || null;
        const isLiveToday = Boolean(rec && rec.status === 'active' && !rec.checkOut && activeWorker);

        list.push({
          rowKey: `${member.id}_${todayIso}`,
          member,
          record: rec,
          dateStr: todayIso,
          punctuality,
          lateMinutes: lateMin,
          isExemptFacial: member.role === 'Supervisor' || member.role === 'TI',
          isLiveToday,
          activeWorker,
        });
      });

      // Ordenar: activos primero, luego retardos, luego sin registro
      list.sort((a, b) => {
        const score = (r: GeneralAttendanceRow) =>
          r.punctuality === 'on_time' ? 0 : r.punctuality === 'late' ? 1 : 2;
        return score(a) - score(b) || a.member.name.localeCompare(b.member.name);
      });
    } else {
      // Para semana, quincena o mes: registros reales del equipo dentro del rango
      firestoreAttendance
        .filter(
          (rec) =>
            memberIdsSet.has(rec.userId) &&
            rec.date >= periodRange.startIso &&
            rec.date <= periodRange.endIso
        )
        .sort((a, b) => (b.checkIn?.timestampMs || 0) - (a.checkIn?.timestampMs || 0))
        .forEach((rec) => {
          const member = memberById.get(rec.userId);
          if (!member) return;
          const lateMin = rec.checkIn?.timestamp ? computeLateMinutes(rec.checkIn.timestamp) : 0;
          const punctuality: 'on_time' | 'late' | 'absent' = rec.requiresRegularization
            ? 'absent'
            : lateMin > 0
              ? 'late'
              : 'on_time';
          const activeWorker =
            rec.date === todayIso
              ? activeWorkers.find((w) => w.userId === member.id && w.isRunning) || null
              : null;
          const isLiveToday = Boolean(
            rec.date === todayIso && rec.status === 'active' && !rec.checkOut && activeWorker
          );

          list.push({
            rowKey: rec.id,
            member,
            record: rec,
            dateStr: rec.date,
            punctuality,
            lateMinutes: lateMin,
            isExemptFacial: member.role === 'Supervisor' || member.role === 'TI',
            isLiveToday,
            activeWorker,
          });
        });
    }

    return list.filter((row) => {
      if (punctualityFilter !== 'all' && row.punctuality !== punctualityFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase().trim();
        return (
          row.member.name.toLowerCase().includes(q) ||
          row.member.email.toLowerCase().includes(q) ||
          (row.member.roleTitle || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [
    period,
    todayIso,
    firestoreAttendance,
    memberIdsSet,
    teamMembers,
    activeWorkers,
    periodRange,
    memberById,
    punctualityFilter,
    searchTerm,
  ]);

  const handleExportXlsx = () => {
    if (rows.length === 0) {
      addToast('No hay registros filtrados para exportar.', 'info');
      return;
    }

    const exportData = rows.map((row) => {
      const entry = formatTime12hEs(row.record?.checkIn?.timestamp) || '—';
      const exit = row.record?.checkOut?.timestamp
        ? formatTime12hEs(row.record.checkOut.timestamp) || '—'
        : row.record?.autoStoppedAt || row.record?.status === 'truncated_12h'
          ? 'Cierre automático 23:59'
          : row.record
            ? 'En turno'
            : '—';

      const punctualityLabel =
        row.punctuality === 'on_time'
          ? 'A tiempo'
          : row.punctuality === 'late'
            ? `Retardo (+${row.lateMinutes}m)`
            : row.record?.requiresRegularization
              ? 'Por regularizar'
              : 'Sin registro';

      const facialLabel = row.record?.checkIn?.facialMatch
        ? 'Validado'
        : row.isExemptFacial
          ? 'Exento'
          : 'Pendiente';

      return {
        Colaborador: row.member.name,
        Correo: row.member.email,
        Cargo: row.member.roleTitle || row.member.role || 'Colaborador',
        Fecha: formatReadableDateShortEs(row.dateStr),
        Entrada: entry,
        Salida: exit,
        Puntualidad: punctualityLabel,
        'Validación Biométrica': facialLabel,
        'Horas Acumuladas': row.record ? formatMinutesSexagesimal(row.record.totalMinutes || 0) : '0h 00m',
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(exportData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Asistencia');
    XLSX.writeFile(workbook, `Asistencia_General_${period}_${todayIso}.xlsx`);
    addToast('Reporte de asistencia exportado correctamente.', 'success');
  };

  const openRegularizeModal = (row: GeneralAttendanceRow) => {
    setRegModalRow(row);
    setRegExitTime('18:00');
    setRegNote(row.record?.regularizationNote || '');
  };

  const handleConfirmRegularize = async () => {
    if (!regModalRow?.record) return;
    const rec = regModalRow.record;
    const [hhStr, mmStr] = regExitTime.split(':');
    const hh = parseInt(hhStr, 10);
    const mm = parseInt(mmStr, 10);
    if (Number.isNaN(hh) || Number.isNaN(mm)) {
      addToast('Ingresa una hora de salida válida.', 'error');
      return;
    }

    const exitDate = new Date(`${rec.date}T00:00:00`);
    exitDate.setHours(hh, mm, 0, 0);
    const checkOutMs = exitDate.getTime();
    const checkInMs = rec.checkIn?.timestampMs || exitDate.getTime();

    if (checkOutMs <= checkInMs) {
      addToast('La hora de salida debe ser posterior a la hora de entrada.', 'error');
      return;
    }

    const totalMinutes = Math.max(1, Math.round((checkOutMs - checkInMs) / 60000));
    setIsSavingReg(true);
    try {
      const res = await regularizeAttendanceInFirestore(rec.id, {
        checkOutMs,
        totalMinutes,
        note: regNote.trim() || 'Regularizado desde Asistencia General',
      });
      if (res.success) {
        useAuditStore.getState().logAuditEvent({
          eventType: 'ATTENDANCE_ADJUSTED',
          actorId: user?.id || 'manager',
          actorName: user?.name || 'Gerente',
          actorEmail: user?.email || '',
          actorRole: normRole,
          targetResource: `Asistencia: ${regModalRow.member.name} (${rec.date})`,
          details: `Regularización de salida a ${regExitTime} (${formatMinutesSexagesimal(totalMinutes)})`,
        });
        addToast(`Jornada regularizada para ${regModalRow.member.name}.`, 'success');
        setRegModalRow(null);
      } else {
        addToast(res.error || 'No se pudo regularizar la jornada.', 'error');
      }
    } finally {
      setIsSavingReg(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Barra de Filtros Superiores Limpia */}
      <div className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-2.5 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar colaborador por nombre, correo o cargo..."
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-md bg-slate-50/80 dark:bg-white/[0.04] border border-transparent focus:bg-white dark:focus:bg-slate-900 focus:border-blue-300 text-slate-700 dark:text-slate-200 placeholder-slate-400 outline-none transition"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value as PeriodFilter)}
            className="bg-slate-50/80 hover:bg-slate-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] border border-transparent rounded-md px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 outline-none cursor-pointer"
          >
            <option value="today">Hoy</option>
            <option value="week">Esta Semana</option>
            <option value="fortnight">Quincena Actual</option>
            <option value="month">Mes Actual</option>
          </select>

          <select
            value={punctualityFilter}
            onChange={(e) => setPunctualityFilter(e.target.value as PunctualityFilter)}
            className="bg-slate-50/80 hover:bg-slate-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] border border-transparent rounded-md px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 outline-none cursor-pointer"
          >
            <option value="all">Puntualidad: Todos</option>
            <option value="on_time">A tiempo</option>
            <option value="late">Retardo</option>
            <option value="absent">Falta / Pendiente</option>
          </select>

          <button
            type="button"
            onClick={handleExportXlsx}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-500 hover:bg-blue-600 text-white text-xs font-medium shadow-xs transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar (.xlsx)</span>
          </button>
        </div>
      </div>

      {/* Encabezados sutiles */}
      <div className="hidden lg:grid grid-cols-12 gap-4 px-4 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
        <div className="col-span-3">Colaborador</div>
        <div className="col-span-2">Fecha</div>
        <div className="col-span-2">Entrada / Salida</div>
        <div className="col-span-2">Puntualidad</div>
        <div className="col-span-1">Biometría</div>
        <div className="col-span-1">Horas</div>
        <div className="col-span-1 text-right">Acciones</div>
      </div>

      {/* Lista de Filas-Tarjeta Elevadas */}
      {rows.length === 0 ? (
        <div className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_1px_3px_rgba(15,23,42,0.05)] py-12 text-center text-xs text-slate-400">
          No se encontraron registros de asistencia para el periodo y filtros seleccionados.
        </div>
      ) : (
        <div className="space-y-2.5">
          {rows.map((row) => {
            const { member, record } = row;
            const entryStr = formatTime12hEs(record?.checkIn?.timestamp);
            const exitStr = record?.checkOut?.timestamp
              ? formatTime12hEs(record.checkOut.timestamp)
              : null;
            const isAutoClosed = Boolean(
              record && (record.autoStoppedAt || record.status === 'truncated_12h')
            );

            return (
              <div
                key={row.rowKey}
                className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_1px_3px_rgba(15,23,42,0.05)] hover:shadow-md transition-all px-4 py-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 items-center"
              >
                {/* 1. Colaborador */}
                <div className="lg:col-span-3 flex items-center gap-3 min-w-0">
                  <div className="shrink-0 rounded-full ring-2 ring-white dark:ring-slate-800">
                    <UserAvatar
                      name={member.name}
                      photoURL={member.photoURL}
                      size="md"
                      rank={member.currentRank || 'bronce'}
                    />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[13px] font-semibold text-slate-800 dark:text-slate-100 block truncate">
                      {member.name}
                    </span>
                    <span className="text-[11px] text-slate-400 block truncate">
                      {member.roleTitle || member.role || 'Colaborador'} · {member.team || 'Equipo'}
                    </span>
                  </div>
                </div>

                {/* 2. Fecha */}
                <div className="lg:col-span-2 text-xs text-slate-600 dark:text-slate-300 tabular-nums font-medium">
                  {formatReadableDateShortEs(row.dateStr)}
                </div>

                {/* 3. Entrada / Salida */}
                <div className="lg:col-span-2 text-xs tabular-nums">
                  {entryStr ? (
                    <span className="text-slate-700 dark:text-slate-200 font-medium">
                      {entryStr}{' '}
                      <span className="text-slate-400 font-normal">
                        · {exitStr ? exitStr : isAutoClosed ? 'Cierre automático 23:59' : 'En turno'}
                      </span>
                    </span>
                  ) : (
                    <span className="text-slate-300 dark:text-slate-600">—</span>
                  )}
                </div>

                {/* 4. Puntualidad */}
                <div className="lg:col-span-2">
                  {row.punctuality === 'on_time' ? (
                    <span className="inline-flex items-center bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 text-[10px] font-semibold px-2.5 py-0.5 rounded-full">
                      A tiempo
                    </span>
                  ) : row.punctuality === 'late' ? (
                    <span
                      title={`Retardo de ${row.lateMinutes} minutos`}
                      className="inline-flex items-center bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400 text-[10px] font-semibold px-2.5 py-0.5 rounded-full tabular-nums"
                    >
                      Retardo (+{row.lateMinutes}m)
                    </span>
                  ) : (
                    <span className="inline-flex items-center bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400 text-[10px] font-semibold px-2.5 py-0.5 rounded-full">
                      {record?.requiresRegularization ? 'Por regularizar' : 'Sin registro'}
                    </span>
                  )}
                </div>

                {/* 5. Validación Biométrica */}
                <div className="lg:col-span-1">
                  {record?.checkIn?.facialMatch ? (
                    <span className="inline-flex items-center bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 text-[10px] font-semibold px-2.5 py-0.5 rounded-full">
                      Validado
                    </span>
                  ) : row.isExemptFacial ? (
                    <span className="inline-flex items-center bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400 text-[10px] font-semibold px-2.5 py-0.5 rounded-full">
                      Exento
                    </span>
                  ) : (
                    <span className="inline-flex items-center bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400 text-[10px] font-semibold px-2.5 py-0.5 rounded-full">
                      Pendiente
                    </span>
                  )}
                </div>

                {/* 6. Horas del Día / Acumuladas */}
                <div className="lg:col-span-1 text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                  {row.isLiveToday && row.activeWorker ? (
                    <span className="text-blue-600 dark:text-sky-400">
                      <LiveTimerCell
                        startedAt={row.activeWorker.startedAt}
                        accumulatedSeconds={row.activeWorker.accumulatedSeconds || 0}
                        isRunning={row.activeWorker.isRunning}
                      />
                    </span>
                  ) : record ? (
                    formatMinutesSexagesimal(record.totalMinutes || 0)
                  ) : (
                    <span className="text-slate-300 dark:text-slate-600">—</span>
                  )}
                </div>

                {/* 7. Acciones */}
                <div className="lg:col-span-1 flex items-center justify-end gap-1.5">
                  {canRegularize && record && (
                    <button
                      type="button"
                      onClick={() => openRegularizeModal(row)}
                      title="Regularizar salida / ajustar jornada"
                      className="w-7 h-7 rounded-full border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-blue-600 hover:border-blue-300 dark:hover:text-blue-400 inline-flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenMemberHistory(member.email, record?.id || null)}
                    title="Ver historial completo de asistencia"
                    className="w-7 h-7 rounded-full border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-blue-600 hover:border-blue-300 dark:hover:text-blue-400 inline-flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal ligero de Regularización */}
      {regModalRow && regModalRow.record && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[1px] p-4">
          <div className="bg-white dark:bg-[#121826] rounded-xl shadow-xl border border-slate-200 dark:border-slate-800 w-full max-w-md overflow-hidden">
            <div className="h-[3px] w-full bg-gradient-to-r from-blue-500 to-indigo-400" />
            <div className="p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Regularizar Jornada
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {regModalRow.member.name} · {formatReadableDateShortEs(regModalRow.dateStr)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRegModalRow(null)}
                  className="w-7 h-7 rounded-full border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-700 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs bg-slate-50 dark:bg-white/[0.03] px-3 py-2 rounded-lg">
                  <span className="text-slate-500">Entrada registrada:</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    {formatTime12hEs(regModalRow.record.checkIn?.timestamp) || '—'}
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Hora de Salida Real (24h)
                  </label>
                  <input
                    type="time"
                    value={regExitTime}
                    onChange={(e) => setRegExitTime(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 tabular-nums outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nota / Justificación
                  </label>
                  <textarea
                    rows={2}
                    value={regNote}
                    onChange={(e) => setRegNote(e.target.value)}
                    placeholder="Motivo de la regularización..."
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500 resize-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRegModalRow(null)}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isSavingReg}
                  onClick={handleConfirmRegularize}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-blue-500 hover:bg-blue-600 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{isSavingReg ? 'Guardando...' : 'Guardar Regularización'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
