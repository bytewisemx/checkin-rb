import { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Check,
  Plus,
  Mail,
  RefreshCw,
  Ban,
  Copy,
  UserPlus,
  History,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { useRayonerStore } from '../../../store/useRayonerStore';
import { useCheckinStore } from '../../../store/useCheckinStore';
import { useInvitationStore } from '../../../store/useInvitationStore';
import { useAuditStore } from '../../../store/useAuditStore';
import { UserAvatar } from '../../../components/common/UserAvatar';
import { LiveTimerCell } from '../../../components/common/LiveTimerCell';
import { useLiveTeamTimers } from '../../../hooks/useLiveTeamTimers';
import {
  subscribeAttendanceFromFirestore,
  formatMinutesSexagesimal,
  type AttendanceDocument,
} from '../../../services/attendanceService';
import { dispatchInviteWebhook, buildActivationUrl } from '../../../services/n8nWebhookService';
import { normalizeRole, canEditHourlyCost, type RHAttendanceRecord } from '../../../services/rbac';
import { updateUserHourlyCostInFirestore } from '../../../services/userService';
import { InviteMemberModal } from './InviteMemberModal';
import { RequestAccountModal } from './RequestAccountModal';
import { subscribeUserAccountRequests, type AccountRequest } from '../../../services/accountRequestService';
import type { Invitation } from '../../../types/invitation';
import { UserAttendanceDrawer } from '../../rh/UserAttendanceDrawer';
import {
  TeamGeneralAttendanceTab,
  formatTime12hEs,
  computeLateMinutes,
} from './TeamGeneralAttendanceTab';

interface TeamMembersViewProps {
  onNavigateToTree?: () => void;
}

function formatHours2Decimals(val?: number | null): string {
  const num = Number(val || 0);
  if (Number.isNaN(num)) return '0';
  return String(Number(num.toFixed(2)));
}

export function TeamMembersView({ onNavigateToTree }: TeamMembersViewProps) {
  useLiveTeamTimers();
  const { user, addToast, userPermissionsDirectory } = useCheckinStore();
  const {
    teamMembers: allTeamMembers,
    getTeamMembersBySupervisor,
    clients,
    projects,
    tasks,
    assignments,
    userTaskActualHours,
    activeWorkers,
    toggleUserClientPermission,
    updateUserClients,
  } = useRayonerStore();

  const { invitations, revokeInvitation } = useInvitationStore();

  // Sub-pestañas: Miembros Activos | Asistencia General | Invitaciones Enviadas
  const [subTab, setSubTab] = useState<'members' | 'general_attendance' | 'invitations'>('members');
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);
  const [accountRequests, setAccountRequests] = useState<AccountRequest[]>([]);

  // Drawer de Historial de Asistencia (Socio y Gerente)
  const [historyDrawer, setHistoryDrawer] = useState<{
    isOpen: boolean;
    collaboratorEmail: string | null;
    initialRecordId: string | null;
  }>({
    isOpen: false,
    collaboratorEmail: null,
    initialRecordId: null,
  });

  // Suscripción a solicitudes de alta creadas por el usuario actual
  useEffect(() => {
    if (!user?.id) return;
    const unsub = subscribeUserAccountRequests(user.id, (reqs) => {
      setAccountRequests(reqs);
    });
    return () => unsub();
  }, [user?.id]);

  // Estados de invitaciones
  const [invitationStatusFilter, setInvitationStatusFilter] = useState<
    'all' | 'pending' | 'accepted' | 'expired' | 'revoked'
  >('all');
  const [invitationSearch, setInvitationSearch] = useState('');
  const [copiedTokenId, setCopiedTokenId] = useState<string | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);

  // Miembros asignados al supervisor actual
  const teamMembers = useMemo(() => {
    return getTeamMembersBySupervisor(user?.id, user?.role);
  }, [allTeamMembers, user?.id, user?.role, getTeamMembersBySupervisor]);

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'pending'>('all');
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const [firestoreAttendance, setFirestoreAttendance] = useState<AttendanceDocument[]>([]);

  // Suscripción real-time a `attendance` de Firestore
  useEffect(() => {
    const unsubscribe = subscribeAttendanceFromFirestore(
      (records) => setFirestoreAttendance(records),
      { listenerKey: 'team-members-attendance-realtime' }
    );
    return () => unsubscribe();
  }, []);

  const todayIso = useMemo(() => new Date().toISOString().split('T')[0], []);

  const todayAttendanceByUserId = useMemo(() => {
    const map = new Map<string, AttendanceDocument>();
    firestoreAttendance.forEach((rec) => {
      if (rec.date === todayIso && rec.userId) {
        const prev = map.get(rec.userId);
        if (!prev || (rec.checkIn?.timestampMs || 0) > (prev.checkIn?.timestampMs || 0)) {
          map.set(rec.userId, rec);
        }
      }
    });
    return map;
  }, [firestoreAttendance, todayIso]);

  const isMemberWorkingNow = (memberId: string) => {
    const todayRec = todayAttendanceByUserId.get(memberId);
    const hasOpenAttendance = Boolean(todayRec && todayRec.status === 'active' && !todayRec.checkOut);
    const hasLiveTimer = activeWorkers.some((w) => w.userId === memberId && w.isRunning);
    return hasOpenAttendance || hasLiveTimer;
  };

  const filteredMembers = useMemo(() => {
    return teamMembers.filter((member) => {
      const working = isMemberWorkingNow(member.id);
      if (statusFilter === 'active' && !working) return false;
      if (statusFilter === 'pending' && working) return false;

      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase().trim();
        return (
          member.name.toLowerCase().includes(q) ||
          member.email.toLowerCase().includes(q) ||
          member.roleTitle.toLowerCase().includes(q) ||
          member.team.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [teamMembers, searchTerm, statusFilter, todayAttendanceByUserId, activeWorkers]);

  // Métricas KPI en tiempo real
  const activeCount = useMemo(
    () => teamMembers.filter((m) => isMemberWorkingNow(m.id)).length,
    [teamMembers, todayAttendanceByUserId, activeWorkers]
  );

  const todayEntriesCount = useMemo(
    () => teamMembers.filter((m) => todayAttendanceByUserId.has(m.id)).length,
    [teamMembers, todayAttendanceByUserId]
  );

  const pendingCheckinCount = useMemo(
    () => Math.max(0, teamMembers.length - todayEntriesCount),
    [teamMembers.length, todayEntriesCount]
  );

  const lateTodayCount = useMemo(() => {
    return teamMembers.filter((m) => {
      const rec = todayAttendanceByUserId.get(m.id);
      return rec?.checkIn?.timestamp ? computeLateMinutes(rec.checkIn.timestamp) > 0 : false;
    }).length;
  }, [teamMembers, todayAttendanceByUserId]);

  const pendingRegTodayCount = useMemo(() => {
    return teamMembers.filter((m) => {
      const rec = todayAttendanceByUserId.get(m.id);
      return Boolean(rec?.requiresRegularization);
    }).length;
  }, [teamMembers, todayAttendanceByUserId]);

  const todayIncidentsCount = lateTodayCount + pendingRegTodayCount;

  const punctualityPct = useMemo(() => {
    if (todayEntriesCount === 0) return 100;
    const onTime = Math.max(0, todayEntriesCount - lateTodayCount);
    return Math.round((onTime / todayEntriesCount) * 100);
  }, [todayEntriesCount, lateTodayCount]);

  const totalShiftFormatted = useMemo(() => {
    const totalMinutes = teamMembers.reduce((acc, m) => {
      const rec = todayAttendanceByUserId.get(m.id);
      return acc + (rec?.totalMinutes || 0);
    }, 0);
    return formatMinutesSexagesimal(totalMinutes);
  }, [teamMembers, todayAttendanceByUserId]);

  // Registros consolidados para el Drawer de Historial (mismo formato que RH)
  const consolidatedAttendance = useMemo<RHAttendanceRecord[]>(() => {
    return firestoreAttendance
      .filter((docRec) => Boolean(docRec.checkIn?.timestamp))
      .map((docRec) => {
        const dirEntry = userPermissionsDirectory[docRec.userId];
        const memberInfo = teamMembers.find(
          (m) =>
            m.id === docRec.userId ||
            (dirEntry?.email && m.email.toLowerCase() === dirEntry.email.toLowerCase())
        );
        const userEmail = dirEntry?.email || memberInfo?.email || '';
        const teamName = dirEntry?.teamName || dirEntry?.team || memberInfo?.team || 'Equipo';
        const supervisorId = dirEntry?.supervisorId || dirEntry?.supervisor_id || memberInfo?.supervisor_id;
        const supervisorObj = supervisorId
          ? userPermissionsDirectory[supervisorId] || teamMembers.find((s) => s.id === supervisorId)
          : null;
        const totalHrs =
          typeof docRec.totalMinutes === 'number' && docRec.totalMinutes > 0
            ? Number((docRec.totalMinutes / 60).toFixed(2))
            : 0;

        return {
          id: docRec.id,
          userName: docRec.userName || dirEntry?.name || memberInfo?.name || 'Colaborador',
          userEmail,
          teamName,
          supervisorName: supervisorObj?.name || 'Supervisor',
          supervisorId: supervisorId || undefined,
          checkIn: {
            timestamp: docRec.checkIn.timestamp,
            facialMatch: Boolean(docRec.checkIn.facialMatch),
            confidenceScore:
              typeof docRec.checkIn.confidenceScore === 'number' ? docRec.checkIn.confidenceScore : 0,
            location: {
              label: docRec.checkIn.locationLabel || 'Sin ubicación registrada',
              latitude: typeof docRec.checkIn.lat === 'number' ? docRec.checkIn.lat : 0,
              longitude: typeof docRec.checkIn.lng === 'number' ? docRec.checkIn.lng : 0,
            },
          },
          checkOut: docRec.checkOut?.timestamp
            ? {
                timestamp: docRec.checkOut.timestamp,
                facialMatch: Boolean(docRec.checkIn.facialMatch),
                location: {
                  label: docRec.checkIn.locationLabel || 'Sin ubicación registrada',
                  latitude: typeof docRec.checkIn.lat === 'number' ? docRec.checkIn.lat : 0,
                  longitude: typeof docRec.checkIn.lng === 'number' ? docRec.checkIn.lng : 0,
                },
              }
            : null,
          totalHours: totalHrs,
        };
      })
      .sort((a, b) => new Date(b.checkIn.timestamp).getTime() - new Date(a.checkIn.timestamp).getTime());
  }, [firestoreAttendance, userPermissionsDirectory, teamMembers]);

  // Invitaciones relevantes según jerarquía
  const normRole = normalizeRole(user?.role);
  const canEditMemberCost = canEditHourlyCost(user?.role);
  const canViewMemberHistory = normRole === 'Socio' || normRole === 'Gerente';

  const relevantInvitations = useMemo(() => {
    if (normRole === 'TI' || normRole === 'Socio') {
      return invitations;
    }
    const userTeams = new Set<string>();
    if (user?.team) userTeams.add(user.team.toLowerCase());
    if (user?.teamId) userTeams.add(user.teamId.toLowerCase());
    (user?.assignedTeams || []).forEach((t) => userTeams.add(t.toLowerCase()));

    return invitations.filter((inv) => {
      if (inv.supervisorId === user?.id) return true;
      if (inv.team && userTeams.has(inv.team.toLowerCase())) return true;
      if (inv.teamId && userTeams.has(inv.teamId.toLowerCase())) return true;
      if (inv.teamName && userTeams.has(inv.teamName.toLowerCase())) return true;
      return false;
    });
  }, [invitations, normRole, user]);

  const totalInvitationsAndRequests = relevantInvitations.length + accountRequests.length;

  const filteredInvitations = useMemo(() => {
    return relevantInvitations.filter((inv) => {
      if (invitationStatusFilter === 'expired') {
        if (inv.status !== 'expired' && inv.status !== 'revoked') return false;
      } else if (invitationStatusFilter !== 'all' && inv.status !== invitationStatusFilter) {
        return false;
      }

      if (invitationSearch.trim()) {
        const q = invitationSearch.toLowerCase().trim();
        return (
          inv.email.toLowerCase().includes(q) ||
          (inv.roleTitle && inv.roleTitle.toLowerCase().includes(q)) ||
          (inv.team && inv.team.toLowerCase().includes(q)) ||
          (inv.teamName && inv.teamName.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [relevantInvitations, invitationStatusFilter, invitationSearch]);

  // Acciones sobre invitaciones
  const handleResend = async (inv: Invitation) => {
    setResendingId(inv.id);
    addToast(`Reenviando invitación por correo a ${inv.email}...`, 'info');
    try {
      const activationUrl = buildActivationUrl(inv.token, inv.email);
      const res = await dispatchInviteWebhook({
        event: 'invite_created',
        recipientEmail: inv.email,
        supervisorName: inv.supervisorName,
        teamId: inv.teamId || inv.assignedTeamId || 'team-default',
        teamName: inv.teamName || inv.team || 'Equipo Corporativo',
        roleName: inv.roleTitle,
        activationUrl,
        expiresAt: new Date(inv.expiresAt).toISOString(),
      });
      if (res.success) {
        addToast(`Invitación reenviada correctamente por correo a ${inv.email}`, 'success');
      } else {
        addToast(`Fallo al reenviar a ${inv.email}: ${res.error || 'Error de conexión'}`, 'error');
      }
    } catch {
      addToast('Error al procesar el reenvío de la invitación.', 'error');
    } finally {
      setResendingId(null);
    }
  };

  const handleRevoke = (inv: Invitation) => {
    if (window.confirm(`¿Estás seguro de revocar el token de invitación para ${inv.email}?`)) {
      revokeInvitation(inv.id);
      useAuditStore.getState().logAuditEvent({
        eventType: 'INVITATION_REVOKED',
        actorId: user?.id || 'admin',
        actorName: user?.name || 'Administrador',
        actorEmail: user?.email || '',
        actorRole: normRole,
        targetResource: `Invitación: ${inv.email}`,
        details: `Revocación de token de invitación para ${inv.email}`,
      });
      addToast(`Invitación para ${inv.email} revocada correctamente.`, 'info');
    }
  };

  const handleCopyActivationUrl = (inv: Invitation) => {
    const url = buildActivationUrl(inv.token, inv.email);
    navigator.clipboard.writeText(url);
    setCopiedTokenId(inv.id);
    addToast(`Enlace de activación copiado al portapapeles.`, 'success');
    setTimeout(() => setCopiedTokenId(null), 2500);
  };

  const handleOpenMemberHistory = (email: string, recordId?: string | null) => {
    setHistoryDrawer({
      isOpen: true,
      collaboratorEmail: email,
      initialRecordId: recordId || null,
    });
  };

  return (
    <div className="bg-[#F4F6FA] dark:bg-[#0B0F17] min-h-screen w-full max-w-none font-sans antialiased text-slate-900 dark:text-slate-100 pb-20">
      {/* 1. Cabecera Limpia + Sub-pestañas Planas */}
      <div className="mb-5 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold text-slate-800 dark:text-slate-100 tracking-tight">
            Asistencia y Equipos
          </h2>
        </div>

        <div className="flex items-center gap-6 border-b border-slate-200 dark:border-slate-800 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setSubTab('members')}
            className={`text-xs whitespace-nowrap pb-2 transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
              subTab === 'members'
                ? 'text-slate-800 dark:text-slate-100 font-semibold border-b-2 border-blue-500'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-medium'
            }`}
          >
            <span>Miembros Activos</span>
            <span className="text-[11px] text-slate-400 tabular-nums">({teamMembers.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('general_attendance')}
            className={`text-xs whitespace-nowrap pb-2 transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
              subTab === 'general_attendance'
                ? 'text-slate-800 dark:text-slate-100 font-semibold border-b-2 border-blue-500'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-medium'
            }`}
          >
            <span>Asistencia General</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('invitations')}
            className={`text-xs whitespace-nowrap pb-2 transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
              subTab === 'invitations'
                ? 'text-slate-800 dark:text-slate-100 font-semibold border-b-2 border-blue-500'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-medium'
            }`}
          >
            <span>Invitaciones Enviadas</span>
            <span className="text-[11px] text-slate-400 tabular-nums">
              ({totalInvitationsAndRequests})
            </span>
          </button>
        </div>
      </div>

      {/* 2. Tarjetas KPI Superiores (Visibles en Miembros Activos y Asistencia General) */}
      {(subTab === 'members' || subTab === 'general_attendance') && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
          {/* KPI 1: En Turno Activo */}
          <div className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden">
            <div className="h-[3px] w-full bg-gradient-to-r from-emerald-400 to-teal-400" />
            <div className="p-4">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
                En Turno Activo
              </span>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-2xl font-semibold text-slate-800 dark:text-slate-100 tabular-nums">
                  {activeCount}
                </span>
                <span className="text-xs text-slate-400 tabular-nums">
                  de {teamMembers.length}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                Colaboradores con jornada iniciada
              </p>
            </div>
          </div>

          {/* KPI 2: Entradas Hoy / Puntualidad */}
          <div className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden">
            <div className="h-[3px] w-full bg-gradient-to-r from-blue-500 to-indigo-400" />
            <div className="p-4">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
                Entradas Hoy / Puntualidad
              </span>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-2xl font-semibold text-slate-800 dark:text-slate-100 tabular-nums">
                  {todayEntriesCount}
                </span>
                <span className="text-xs text-blue-600 dark:text-blue-400 font-medium tabular-nums">
                  {punctualityPct}% puntual
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                {pendingCheckinCount} pendientes de ingreso
              </p>
            </div>
          </div>

          {/* KPI 3: Retardos / Incidencias */}
          <div className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden">
            <div className="h-[3px] w-full bg-gradient-to-r from-orange-400 to-amber-400" />
            <div className="p-4">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
                Retardos / Incidencias
              </span>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-2xl font-semibold text-slate-800 dark:text-slate-100 tabular-nums">
                  {todayIncidentsCount}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                {lateTodayCount} retardos hoy · {pendingRegTodayCount} por regularizar
              </p>
            </div>
          </div>

          {/* KPI 4: Horas Acumuladas Hoy */}
          <div className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden">
            <div className="h-[3px] w-full bg-gradient-to-r from-pink-500 to-rose-400" />
            <div className="p-4">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
                Horas Acumuladas Hoy
              </span>
              <div className="mt-1.5">
                <span className="text-2xl font-semibold text-slate-800 dark:text-slate-100 tabular-nums">
                  {totalShiftFormatted}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                Tiempo acumulado hoy en el equipo
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 3. Contenido según Sub-pestaña */}
      {subTab === 'members' && (
        <div>
          {/* Barra de búsqueda y filtro flotante */}
          <div className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 mb-4">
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

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'pending')}
              className="bg-slate-50/80 hover:bg-slate-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] border border-transparent rounded-md px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 outline-none cursor-pointer"
            >
              <option value="all">Todos ({teamMembers.length})</option>
              <option value="active">En Jornada ({activeCount})</option>
              <option value="pending">Fuera de Turno ({pendingCheckinCount})</option>
            </select>
          </div>

          {/* Encabezados sutiles de columna */}
          <div className="hidden lg:grid grid-cols-12 gap-4 px-4 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <div className="col-span-3">Colaborador</div>
            <div className="col-span-3">Proyecto y Tarea Activa</div>
            <div className="col-span-2">Hora Entrada / Salida</div>
            <div className="col-span-2">Validación Facial</div>
            <div className="col-span-1">Horas Hoy</div>
            <div className="col-span-1 text-right">Acciones</div>
          </div>

          {/* Filas-Tarjeta Elevadas */}
          <div data-tour="team-timesheet-table" className="space-y-2.5">
            {filteredMembers.length === 0 ? (
              <div className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_1px_3px_rgba(15,23,42,0.05)] py-12 text-center text-xs text-slate-400">
                No se encontraron colaboradores con los criterios seleccionados.
              </div>
            ) : (
              filteredMembers.map((member) => {
                const isExpanded = expandedUserId === member.id;
                const activeWorker = activeWorkers.find(
                  (w) => w.userId === member.id && w.isRunning
                );
                const todayRec = todayAttendanceByUserId.get(member.id) || null;
                const isWorking = isMemberWorkingNow(member.id);
                const hoursToday = formatMinutesSexagesimal(todayRec?.totalMinutes || 0);
                const userAssignments = assignments.filter((a) => a.userId === member.id);
                const isExemptFacial = member.role === 'Supervisor' || member.role === 'TI';

                return (
                  <MemberCardRow
                    key={member.id}
                    member={member}
                    isExpanded={isExpanded}
                    onToggleExpand={() =>
                      setExpandedUserId((prev) => (prev === member.id ? null : member.id))
                    }
                    isWorking={isWorking}
                    activeWorker={activeWorker || null}
                    entryTimeStr={formatTime12hEs(todayRec?.checkIn?.timestamp)}
                    exitTimeStr={formatTime12hEs(todayRec?.checkOut?.timestamp)}
                    hasFacialVerifiedToday={Boolean(todayRec?.checkIn?.facialMatch)}
                    hoursToday={hoursToday}
                    isExemptFacial={isExemptFacial}
                    clients={clients}
                    projects={projects}
                    tasks={tasks}
                    userAssignments={userAssignments}
                    userTaskActualHours={userTaskActualHours}
                    toggleUserClientPermission={toggleUserClientPermission}
                    updateUserClients={updateUserClients}
                    onNavigateToTree={onNavigateToTree}
                    canEditMemberCost={canEditMemberCost}
                    canViewMemberHistory={canViewMemberHistory}
                    onOpenHistory={() =>
                      handleOpenMemberHistory(member.email, todayRec?.id || null)
                    }
                    onSaveHourlyCost={async (memberId, newCost) => {
                      const res = await updateUserHourlyCostInFirestore(
                        memberId,
                        newCost,
                        user || undefined
                      );
                      if (res.success) {
                        addToast(
                          `Costo por hora actualizado correctamente para ${member.name}.`,
                          'success'
                        );
                      } else {
                        addToast(res.error || 'No se pudo actualizar el costo por hora.', 'error');
                      }
                    }}
                  />
                );
              })
            )}
          </div>
        </div>
      )}

      {subTab === 'general_attendance' && (
        <TeamGeneralAttendanceTab
          teamMembers={teamMembers}
          firestoreAttendance={firestoreAttendance}
          activeWorkers={activeWorkers}
          todayIso={todayIso}
          onOpenMemberHistory={handleOpenMemberHistory}
        />
      )}

      {subTab === 'invitations' && (
        <div className="space-y-5">
          {/* Barra de búsqueda y filtro de invitaciones */}
          <div className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={invitationSearch}
                onChange={(e) => setInvitationSearch(e.target.value)}
                placeholder="Buscar invitación por correo, cargo o equipo..."
                className="w-full pl-9 pr-3 py-1.5 text-xs rounded-md bg-slate-50/80 dark:bg-white/[0.04] border border-transparent focus:bg-white dark:focus:bg-slate-900 focus:border-blue-300 text-slate-700 dark:text-slate-200 placeholder-slate-400 outline-none transition"
              />
            </div>

            <select
              value={invitationStatusFilter}
              onChange={(e) => setInvitationStatusFilter(e.target.value as any)}
              className="bg-slate-50/80 hover:bg-slate-100 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] border border-transparent rounded-md px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 outline-none cursor-pointer"
            >
              <option value="all">Todas ({relevantInvitations.length})</option>
              <option value="pending">
                Pendientes ({relevantInvitations.filter((i) => i.status === 'pending').length})
              </option>
              <option value="accepted">
                Aceptadas ({relevantInvitations.filter((i) => i.status === 'accepted').length})
              </option>
              <option value="expired">
                Expiradas / Revocadas (
                {
                  relevantInvitations.filter(
                    (i) => i.status === 'expired' || i.status === 'revoked'
                  ).length
                }
                )
              </option>
            </select>
          </div>

          {/* Solicitudes de Alta enviadas a TI */}
          {accountRequests.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Solicitudes de Alta Enviadas a TI ({accountRequests.length})
                </span>
              </div>

              {accountRequests.map((req) => {
                const isPending = req.status === 'pending_it';
                const isCompleted = req.status === 'completed';
                return (
                  <div
                    key={req.id}
                    className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_1px_3px_rgba(15,23,42,0.05)] px-4 py-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center"
                  >
                    <div className="lg:col-span-4 min-w-0">
                      <span className="text-[13px] font-semibold text-slate-800 dark:text-slate-100 block truncate">
                        {req.fullName}
                      </span>
                      <span className="text-[11px] text-slate-400 font-mono block truncate">
                        {req.email}
                      </span>
                    </div>
                    <div className="lg:col-span-2 text-xs text-slate-700 dark:text-slate-300 capitalize font-medium">
                      {req.requestedRole}
                    </div>
                    <div className="lg:col-span-2 text-xs text-slate-500 dark:text-slate-400">
                      {req.teamName}
                    </div>
                    <div className="lg:col-span-2 text-xs text-slate-400 tabular-nums">
                      {req.createdAt?.toDate
                        ? req.createdAt.toDate().toLocaleDateString('es-MX')
                        : 'Reciente'}
                    </div>
                    <div className="lg:col-span-2 flex lg:justify-end">
                      {isPending && (
                        <span className="bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-300 text-[10px] font-semibold px-2.5 py-0.5 rounded-full">
                          Pendiente de Alta por TI
                        </span>
                      )}
                      {isCompleted && (
                        <span className="bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 text-[10px] font-semibold px-2.5 py-0.5 rounded-full">
                          Alta Completada por TI
                        </span>
                      )}
                      {req.status === 'rejected' && (
                        <span className="bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400 text-[10px] font-semibold px-2.5 py-0.5 rounded-full">
                          Rechazada por TI
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Lista de Invitaciones como Filas-Tarjeta */}
          <div className="space-y-2.5">
            <div className="hidden lg:grid grid-cols-12 gap-4 px-4 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <div className="col-span-4">Destinatario / Correo</div>
              <div className="col-span-2">Rol</div>
              <div className="col-span-2">Equipo Destino</div>
              <div className="col-span-2">Fecha Emisión</div>
              <div className="col-span-1">Estatus</div>
              <div className="col-span-1 text-right">Acciones</div>
            </div>

            {filteredInvitations.length === 0 ? (
              <div className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_1px_3px_rgba(15,23,42,0.05)] py-12 px-4 text-center space-y-3">
                <div className="w-10 h-10 rounded-full bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300 flex items-center justify-center mx-auto">
                  <Mail className="w-5 h-5" />
                </div>
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  No se encontraron invitaciones con los criterios seleccionados
                </p>
                <p className="text-[11px] text-slate-400">
                  Usa el botón flotante para solicitar el alta o invitar nuevos integrantes al equipo.
                </p>
              </div>
            ) : (
              filteredInvitations.map((inv) => {
                const isPending = inv.status === 'pending';
                const isAccepted = inv.status === 'accepted';
                const isRevoked = inv.status === 'revoked';

                const createdDateStr = inv.createdAt
                  ? new Date(inv.createdAt).toLocaleDateString('es-MX', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : '—';

                return (
                  <div
                    key={inv.id}
                    className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_1px_3px_rgba(15,23,42,0.05)] hover:shadow-md transition-all px-4 py-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 items-center"
                  >
                    <div className="lg:col-span-4 flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 shrink-0">
                        <Mail className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-800 dark:text-slate-100 truncate block text-xs">
                          {inv.email}
                        </span>
                        <span className="text-[11px] text-slate-400 truncate block">
                          Emitido por: {inv.supervisorName || 'Líder'}
                        </span>
                      </div>
                    </div>

                    <div className="lg:col-span-2">
                      <span className="bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-sky-300 text-[10px] font-semibold px-2.5 py-0.5 rounded-full">
                        {inv.roleTitle || inv.role || 'Colaborador'}
                      </span>
                    </div>

                    <div className="lg:col-span-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                      {inv.teamName || inv.team || 'Equipo Corporativo'}
                    </div>

                    <div className="lg:col-span-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {createdDateStr}
                    </div>

                    <div className="lg:col-span-1">
                      {isAccepted ? (
                        <span className="bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 text-[10px] font-semibold px-2.5 py-0.5 rounded-full">
                          Aceptada
                        </span>
                      ) : isPending ? (
                        <span className="bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400 text-[10px] font-semibold px-2.5 py-0.5 rounded-full">
                          Pendiente
                        </span>
                      ) : isRevoked ? (
                        <span className="bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400 text-[10px] font-semibold px-2.5 py-0.5 rounded-full">
                          Revocada
                        </span>
                      ) : (
                        <span className="bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400 text-[10px] font-semibold px-2.5 py-0.5 rounded-full">
                          Expirada
                        </span>
                      )}
                    </div>

                    <div className="lg:col-span-1 flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCopyActivationUrl(inv)}
                        className="w-7 h-7 rounded-full border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-blue-600 hover:border-blue-300 inline-flex items-center justify-center transition-colors cursor-pointer"
                        title="Copiar enlace de activación"
                      >
                        {copiedTokenId === inv.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={resendingId === inv.id}
                        onClick={() => handleResend(inv)}
                        className="w-7 h-7 rounded-full border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-blue-600 hover:border-blue-300 inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
                        title="Reenviar invitación por correo"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${
                            resendingId === inv.id ? 'animate-spin text-blue-600' : ''
                          }`}
                        />
                      </button>

                      {isPending && (
                        <button
                          type="button"
                          onClick={() => handleRevoke(inv)}
                          className="w-7 h-7 rounded-full border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600 hover:border-rose-300 inline-flex items-center justify-center transition-colors cursor-pointer"
                          title="Revocar invitación"
                        >
                          <Ban className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Botón Flotante (FAB) Consistente para Solicitar Alta de Usuario */}
      <button
        type="button"
        data-tour={normRole === 'Socio' || normRole === 'Gerente' ? 'btn-request-account' : 'btn-invite-member'}
        onClick={() => {
          if (normRole === 'Socio' || normRole === 'Gerente') {
            setIsRequestModalOpen(true);
          } else {
            setIsInviteModalOpen(true);
          }
        }}
        title={
          normRole === 'Socio' || normRole === 'Gerente'
            ? 'Solicitar Alta de Usuario'
            : 'Invitar Miembro al Equipo'
        }
        aria-label={
          normRole === 'Socio' || normRole === 'Gerente'
            ? 'Solicitar Alta de Usuario'
            : 'Invitar Miembro al Equipo'
        }
        className="fixed bottom-6 right-6 z-40 w-12 h-12 rounded-full bg-blue-500 hover:bg-blue-600 text-white shadow-lg flex items-center justify-center transition-transform hover:scale-105 cursor-pointer"
      >
        {normRole === 'Socio' || normRole === 'Gerente' ? (
          <UserPlus className="w-5 h-5" />
        ) : (
          <Plus className="w-5 h-5" />
        )}
      </button>

      {/* Drawer de Historial de Asistencia */}
      <UserAttendanceDrawer
        isOpen={historyDrawer.isOpen}
        onClose={() =>
          setHistoryDrawer({ isOpen: false, collaboratorEmail: null, initialRecordId: null })
        }
        collaboratorEmail={historyDrawer.collaboratorEmail}
        allRecords={consolidatedAttendance}
        initialRecordId={historyDrawer.initialRecordId}
      />

      {/* Modal de Invitación */}
      <InviteMemberModal
        isOpen={isInviteModalOpen}
        onClose={() => setIsInviteModalOpen(false)}
      />

      {/* Modal de Solicitud de Alta a TI */}
      <RequestAccountModal
        isOpen={isRequestModalOpen}
        onClose={() => setIsRequestModalOpen(false)}
      />
    </div>
  );
}

interface MemberCardRowProps {
  member: ReturnType<typeof useRayonerStore.getState>['teamMembers'][number];
  isExpanded: boolean;
  onToggleExpand: () => void;
  isWorking: boolean;
  activeWorker: ReturnType<typeof useRayonerStore.getState>['activeWorkers'][number] | null;
  entryTimeStr: string | null;
  exitTimeStr: string | null;
  hasFacialVerifiedToday: boolean;
  hoursToday: string;
  isExemptFacial: boolean;
  clients: ReturnType<typeof useRayonerStore.getState>['clients'];
  projects: ReturnType<typeof useRayonerStore.getState>['projects'];
  tasks: ReturnType<typeof useRayonerStore.getState>['tasks'];
  userAssignments: ReturnType<typeof useRayonerStore.getState>['assignments'];
  userTaskActualHours: ReturnType<typeof useRayonerStore.getState>['userTaskActualHours'];
  toggleUserClientPermission: (userId: string, clientId: string) => void;
  updateUserClients: (userId: string, clientIds: string[]) => void;
  onNavigateToTree?: () => void;
  canEditMemberCost: boolean;
  canViewMemberHistory: boolean;
  onOpenHistory: () => void;
  onSaveHourlyCost: (memberId: string, newCost: number) => Promise<void>;
}

function MemberCardRow({
  member,
  isExpanded,
  onToggleExpand,
  isWorking,
  activeWorker,
  entryTimeStr,
  exitTimeStr,
  hasFacialVerifiedToday,
  hoursToday,
  isExemptFacial,
  clients,
  projects,
  tasks,
  userAssignments,
  userTaskActualHours,
  toggleUserClientPermission,
  updateUserClients,
  onNavigateToTree,
  canEditMemberCost,
  canViewMemberHistory,
  onOpenHistory,
  onSaveHourlyCost,
}: MemberCardRowProps) {
  const [costDraft, setCostDraft] = useState<string>(
    typeof member.hourlyCost === 'number' && member.hourlyCost > 0
      ? String(member.hourlyCost)
      : ''
  );
  const [isSavingCost, setIsSavingCost] = useState(false);

  useEffect(() => {
    setCostDraft(
      typeof member.hourlyCost === 'number' && member.hourlyCost > 0
        ? String(member.hourlyCost)
        : ''
    );
  }, [member.hourlyCost, member.id]);

  return (
    <div className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_1px_3px_rgba(15,23,42,0.05)] hover:shadow-md transition-all overflow-hidden">
      {/* Fila Principal */}
      <div className="px-4 py-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 items-center">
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
              {member.email} · {member.roleTitle || 'Colaborador'}
            </span>
          </div>
        </div>

        {/* 2. Proyecto y Tarea Activa */}
        <div className="lg:col-span-3 min-w-0">
          {activeWorker ? (
            <div className="min-w-0">
              <span className="font-medium text-slate-800 dark:text-slate-200 block truncate text-xs">
                {activeWorker.projectName || 'Proyecto'}
              </span>
              <span className="text-[11px] text-slate-400 block truncate">
                {activeWorker.taskName || 'Tarea'}
              </span>
            </div>
          ) : (
            <span className="text-xs text-slate-300 dark:text-slate-600">—</span>
          )}
        </div>

        {/* 3. Hora Entrada / Salida */}
        <div className="lg:col-span-2 text-xs tabular-nums">
          {entryTimeStr ? (
            <span className="text-slate-700 dark:text-slate-200 font-medium">
              {entryTimeStr}{' '}
              <span className="text-slate-400 font-normal">
                · {exitTimeStr ? exitTimeStr : 'En curso'}
              </span>
            </span>
          ) : (
            <span className="text-slate-300 dark:text-slate-600">—</span>
          )}
        </div>

        {/* 4. Validación Facial */}
        <div className="lg:col-span-2">
          {hasFacialVerifiedToday ? (
            <span className="inline-flex items-center bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 text-[10px] font-semibold px-2.5 py-0.5 rounded-full">
              Validado
            </span>
          ) : isExemptFacial ? (
            <span className="inline-flex items-center bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400 text-[10px] font-semibold px-2.5 py-0.5 rounded-full">
              Exento
            </span>
          ) : (
            <span className="inline-flex items-center bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400 text-[10px] font-semibold px-2.5 py-0.5 rounded-full">
              Pendiente
            </span>
          )}
        </div>

        {/* 5. Horas Acumuladas */}
        <div className="lg:col-span-1 text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-200">
          {isWorking && activeWorker ? (
            <span className="text-blue-600 dark:text-sky-400">
              <LiveTimerCell
                startedAt={activeWorker.startedAt}
                accumulatedSeconds={activeWorker.accumulatedSeconds || 0}
                isRunning={activeWorker.isRunning}
              />
            </span>
          ) : (
            <span>{hoursToday}</span>
          )}
        </div>

        {/* 6. Acciones (Iconos Circulares Sutiles) */}
        <div className="lg:col-span-1 flex items-center justify-end gap-1.5">
          {canViewMemberHistory && (
            <button
              type="button"
              onClick={onOpenHistory}
              title="Historial de Asistencia"
              className="w-7 h-7 rounded-full border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-blue-600 hover:border-blue-300 dark:hover:text-blue-400 inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              <History className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onToggleExpand}
            title={isExpanded ? 'Ocultar detalles' : 'Ver detalles'}
            className="w-7 h-7 rounded-full border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-blue-600 hover:border-blue-300 dark:hover:text-blue-400 inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            {isExpanded ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Panel Desplegable Limpio (Cero Box-in-Box) */}
      {isExpanded && (
        <div className="bg-slate-50/70 dark:bg-white/[0.02] border-t border-slate-100 dark:border-slate-800 p-5 space-y-5">
          {/* Bloque Privado de Costo por Hora (Solo Socio / Gerente / TI) */}
          {canEditMemberCost && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200/70 dark:border-slate-800">
              <div>
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Costo por Hora (MXN)
                </span>
                <span className="ml-2 text-[10px] font-semibold text-slate-400">
                  Privado · Solo Gerencia / Socio
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="relative w-36">
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                    $
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="350.00"
                    value={costDraft}
                    onChange={(e) => setCostDraft(e.target.value)}
                    className="w-full h-8 pl-6 pr-11 text-xs font-semibold tabular-nums bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white outline-none focus:border-blue-500"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-slate-400">
                    MXN
                  </span>
                </div>
                <button
                  type="button"
                  disabled={isSavingCost}
                  onClick={async () => {
                    const parsed = costDraft.trim() === '' ? 0 : parseFloat(costDraft);
                    if (Number.isNaN(parsed) || parsed < 0) return;
                    setIsSavingCost(true);
                    try {
                      await onSaveHourlyCost(member.id, parsed);
                    } finally {
                      setIsSavingCost(false);
                    }
                  }}
                  className="bg-blue-500 hover:bg-blue-600 disabled:opacity-50 text-white rounded-lg text-xs font-medium px-3.5 py-1.5 transition-colors cursor-pointer shrink-0"
                >
                  {isSavingCost ? 'Guardando...' : 'Guardar Costo'}
                </button>
              </div>
            </div>
          )}

          {/* 2 Columnas Limpias */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Izquierda: Empresas con Acceso */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between pb-1 border-b border-slate-200/70 dark:border-slate-800">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Empresas con Acceso
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      updateUserClients(
                        member.id,
                        clients.map((c) => c.id)
                      )
                    }
                    className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Todas
                  </button>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <button
                    type="button"
                    onClick={() => updateUserClients(member.id, [])}
                    className="text-[11px] font-medium text-slate-400 hover:text-slate-600 hover:underline cursor-pointer"
                  >
                    Ninguna
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 max-h-48 overflow-y-auto no-scrollbar pr-1">
                {clients.map((client) => {
                  const isAllowed = member.allowedClientIds.includes(client.id);
                  return (
                    <label
                      key={client.id}
                      className="flex items-center justify-between py-1.5 px-2 rounded-md hover:bg-white/80 dark:hover:bg-white/[0.04] cursor-pointer transition-colors"
                    >
                      <span className="text-xs text-slate-700 dark:text-slate-300 truncate pr-2">
                        {client.name}
                      </span>
                      <input
                        type="checkbox"
                        checked={isAllowed}
                        onChange={() => toggleUserClientPermission(member.id, client.id)}
                        className="w-3.5 h-3.5 text-blue-500 rounded cursor-pointer accent-blue-500"
                      />
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Derecha: Tareas Asignadas */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between pb-1 border-b border-slate-200/70 dark:border-slate-800">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Tareas Asignadas ({userAssignments.length})
                </span>
                {onNavigateToTree && (
                  <button
                    type="button"
                    onClick={onNavigateToTree}
                    className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer font-medium"
                  >
                    Ir a Proyectos →
                  </button>
                )}
              </div>

              <div className="divide-y divide-slate-200/60 dark:divide-slate-800 max-h-48 overflow-y-auto no-scrollbar pr-1">
                {userAssignments.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center">
                    Este colaborador no tiene tareas asignadas directamente.
                  </p>
                ) : (
                  userAssignments.map((asg) => {
                    const task = tasks.find((t) => t.id === asg.taskId);
                    const project = task ? projects.find((p) => p.id === task.projectId) : null;
                    const actualHours = userTaskActualHours[`${asg.taskId}_${member.id}`] || 0;

                    return (
                      <div
                        key={asg.id}
                        className="flex items-center justify-between py-2 text-xs gap-3"
                      >
                        <div className="min-w-0">
                          <span className="font-medium text-slate-700 dark:text-slate-200 block truncate">
                            {task?.name || 'Tarea'}
                          </span>
                          <span className="text-[11px] text-slate-400 truncate block">
                            {project?.name || 'Proyecto'}
                          </span>
                        </div>

                        <span className="tabular-nums font-semibold text-slate-700 dark:text-slate-300 shrink-0">
                          {formatHours2Decimals(actualHours)}h /{' '}
                          {formatHours2Decimals(asg.allocatedHours)}h
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
