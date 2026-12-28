import { useState, useMemo, useEffect } from 'react';
import {
  KeyRound,
  Search,
  Check,
  Copy,
  RefreshCw,
  Mail,
  X,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { useCheckinStore } from '../../store/useCheckinStore';
import { normalizeRole, getRoleDisplayName } from '../../services/rbac';
import { generateTemporaryPassword } from '../../services/accountRequestService';
import {
  type SolicitudRestablecimientoContrasena,
  type EstatusSolicitudRestablecimiento,
  suscribirSolicitudesRestablecimiento,
  atenderSolicitudRestablecimiento,
  buildResetCredentialsMessage,
} from '../../services/passwordResetService';
import { isFirebaseConfigured } from '../../services/firebase';

type FiltroEstatus = 'pendiente_ti' | 'atendida' | 'rechazada' | 'todas';

function formatearFechaMexico(ms: number): string {
  if (!ms) return 'Reciente';
  try {
    return new Intl.DateTimeFormat('es-MX', {
      timeZone: 'America/Mexico_City',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString('es-MX');
  }
}

export function ITPasswordResetRequestsView() {
  const { user: actorTI, userPermissionsDirectory, addToast } = useCheckinStore();

  const [requests, setRequests] = useState<SolicitudRestablecimientoContrasena[]>([]);
  const [filterStatus, setFilterStatus] = useState<FiltroEstatus>('pendiente_ti');
  const [searchQuery, setSearchQuery] = useState('');
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Estado del modal de Restablecer y generar clave
  const [selectedRequest, setSelectedRequest] =
    useState<SolicitudRestablecimientoContrasena | null>(null);
  const [tempPassword, setTempPassword] = useState('');
  const [sendFirebaseEmail, setSendFirebaseEmail] = useState(true);
  const [notaTI, setNotaTI] = useState('');
  const [isApplyingReset, setIsApplyingReset] = useState(false);
  const [copiedModalMsg, setCopiedModalMsg] = useState(false);

  useEffect(() => {
    const unsub = suscribirSolicitudesRestablecimiento((list) => {
      setRequests(list);
    });
    return () => unsub();
  }, []);

  // Cruce con directorio de usuarios conocido para mostrar nombre/rol si existe
  const directoryByEmail = useMemo(() => {
    const map = new Map<string, { name: string; role: string }>();
    Object.values(userPermissionsDirectory).forEach((entry) => {
      if (entry.email) {
        map.set(entry.email.trim().toLowerCase(), {
          name: entry.name,
          role: getRoleDisplayName(normalizeRole(entry.role)),
        });
      }
    });
    return map;
  }, [userPermissionsDirectory]);

  const counts = useMemo(() => {
    let pendientes = 0;
    let atendidas = 0;
    let rechazadas = 0;
    requests.forEach((r) => {
      if (r.estatus === 'pendiente_ti') pendientes += 1;
      else if (r.estatus === 'atendida') atendidas += 1;
      else if (r.estatus === 'rechazada') rechazadas += 1;
    });
    return {
      pendientes,
      atendidas,
      rechazadas,
      todas: requests.length,
    };
  }, [requests]);

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((r) => {
      if (filterStatus !== 'todas' && r.estatus !== filterStatus) return false;
      if (q) {
        const userInfo = directoryByEmail.get(r.correo);
        const matchEmail = r.correo.includes(q);
        const matchName = userInfo?.name.toLowerCase().includes(q) || false;
        return matchEmail || matchName;
      }
      return true;
    });
  }, [requests, filterStatus, searchQuery, directoryByEmail]);

  const handleOpenResetModal = (req: SolicitudRestablecimientoContrasena) => {
    setSelectedRequest(req);
    setTempPassword(generateTemporaryPassword());
    setSendFirebaseEmail(isFirebaseConfigured());
    setNotaTI('');
    setCopiedModalMsg(false);
  };

  const handleApplyReset = async (
    accion: 'clave_temporal' | 'correo_firebase'
  ) => {
    if (!selectedRequest) return;
    setIsApplyingReset(true);

    try {
      const res = await atenderSolicitudRestablecimiento({
        solicitud: selectedRequest,
        accion,
        contrasenaTemporal:
          accion === 'clave_temporal' ? tempPassword.trim() : undefined,
        enviarCorreoFirebaseTambien:
          accion === 'clave_temporal' ? sendFirebaseEmail : false,
        notaTI: notaTI.trim() || undefined,
        actorTI: {
          uid: actorTI?.id || 'demo_ti',
          nombre: actorTI?.name || 'Administrador TI',
          correo: actorTI?.email || 'ti.root@russellbedford.mx',
          rol: 'TI',
        },
      });

      if (!res.success) {
        addToast(res.error || 'No se pudo procesar el restablecimiento.', 'error');
        return;
      }

      addToast(
        res.firebaseEmailSent
          ? `Solicitud atendida y correo de restablecimiento enviado a ${selectedRequest.correo}.`
          : `Solicitud atendida para ${selectedRequest.correo}. Cambio obligatorio activado.`,
        'success'
      );
      setSelectedRequest(null);
    } finally {
      setIsApplyingReset(false);
    }
  };

  const handleQuickAction = async (
    req: SolicitudRestablecimientoContrasena,
    accion: 'manual' | 'rechazar'
  ) => {
    setProcessingId(req.id);
    try {
      const res = await atenderSolicitudRestablecimiento({
        solicitud: req,
        accion,
        actorTI: {
          uid: actorTI?.id || 'demo_ti',
          nombre: actorTI?.name || 'Administrador TI',
          correo: actorTI?.email || 'ti.root@russellbedford.mx',
          rol: 'TI',
        },
      });

      if (!res.success) {
        addToast(res.error || 'No se pudo actualizar la solicitud.', 'error');
        return;
      }

      addToast(
        accion === 'rechazar'
          ? `Solicitud de ${req.correo} marcada como rechazada.`
          : `Solicitud de ${req.correo} marcada como atendida.`,
        'info'
      );
    } finally {
      setProcessingId(null);
    }
  };

  const handleCopyRowMessage = async (req: SolicitudRestablecimientoContrasena) => {
    const msg = buildResetCredentialsMessage(
      req.correo,
      req.contrasenaTemporal,
      req.metodoAplicado === 'correo_firebase'
    );
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedId(req.id);
      addToast(`Mensaje para ${req.correo} copiado al portapapeles.`, 'success');
      setTimeout(() => setCopiedId(null), 2500);
    } catch {
      addToast('No se pudo copiar el mensaje.', 'error');
    }
  };

  const handleCopyModalMessage = async () => {
    if (!selectedRequest) return;
    const msg = buildResetCredentialsMessage(
      selectedRequest.correo,
      tempPassword.trim(),
      sendFirebaseEmail
    );
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedModalMsg(true);
      addToast('Mensaje completo copiado al portapapeles.', 'success');
      setTimeout(() => setCopiedModalMsg(false), 2500);
    } catch {
      addToast('No se pudo copiar el mensaje.', 'error');
    }
  };

  const renderEstatusPill = (estatus: EstatusSolicitudRestablecimiento) => {
    if (estatus === 'pendiente_ti') {
      return (
        <span className="bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-[11px] font-medium px-2.5 py-0.5 rounded-full">
          Pendiente
        </span>
      );
    }
    if (estatus === 'atendida') {
      return (
        <span className="bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium px-2.5 py-0.5 rounded-full">
          Atendida
        </span>
      );
    }
    return (
      <span className="bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-[11px] font-medium px-2.5 py-0.5 rounded-full">
        Rechazada
      </span>
    );
  };

  return (
    <div className="space-y-5 animate-fade-in font-sans antialiased">
      {/* Cabecera de bandeja con acento superior 3px */}
      <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="h-[3px] w-full bg-gradient-to-r from-amber-400 to-orange-400" />
        <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-[15px] font-semibold text-slate-800 dark:text-slate-100">
                  Solicitudes de Restablecimiento de Contraseña
                </h2>
                <span className="bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 text-[11px] font-semibold px-2.5 py-0.5 rounded-full tabular-nums">
                  {counts.pendientes} pendientes
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Peticiones enviadas desde el inicio de sesión mediante "¿Olvidaste tu contraseña?".
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                ['pendiente_ti', `Pendientes (${counts.pendientes})`],
                ['atendida', `Atendidas (${counts.atendidas})`],
                ['rechazada', `Rechazadas (${counts.rechazadas})`],
                ['todas', `Todas (${counts.todas})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterStatus(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer tabular-nums ${
                  filterStatus === key
                    ? 'bg-blue-600 text-white font-semibold shadow-2xs'
                    : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 hover:border-blue-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Buscador limpio */}
      <div className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-2.5 flex items-center gap-2 max-w-md">
        <Search className="w-4 h-4 text-slate-400 ml-1.5 shrink-0" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Buscar por correo o nombre..."
          className="flex-1 bg-transparent text-xs text-slate-700 dark:text-slate-200 placeholder-slate-400 focus:outline-none py-1"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Lista de filas-tarjeta blancas */}
      <div className="space-y-2.5">
        {filteredRequests.length === 0 ? (
          <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-10 text-center space-y-2">
            <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto" />
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              {filterStatus === 'pendiente_ti'
                ? 'No hay solicitudes de restablecimiento pendientes'
                : 'No hay solicitudes que coincidan con el filtro'}
            </p>
            <p className="text-[11px] text-slate-400">
              Las nuevas solicitudes de recuperación aparecerán aquí automáticamente.
            </p>
          </div>
        ) : (
          filteredRequests.map((req) => {
            const matchedUser = directoryByEmail.get(req.correo);
            const isPending = req.estatus === 'pendiente_ti';
            const isBusy = processingId === req.id;

            return (
              <div
                key={req.id}
                className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_1px_3px_rgba(15,23,42,0.05)] hover:shadow-md transition-all p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 font-mono">
                      {req.correo}
                    </span>
                    {renderEstatusPill(req.estatus)}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>{formatearFechaMexico(req.fechaSolicitudMs)}</span>
                    <span>·</span>
                    {matchedUser ? (
                      <span className="text-slate-600 dark:text-slate-300 font-medium">
                        {matchedUser.name} ({matchedUser.role})
                      </span>
                    ) : (
                      <span className="text-slate-400">
                        Sin coincidencia exacta en directorio local
                      </span>
                    )}
                    {req.atendidoPor?.nombre && (
                      <>
                        <span>·</span>
                        <span className="text-slate-400">
                          Atendida por {req.atendidoPor.nombre}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap shrink-0">
                  {isPending ? (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleOpenResetModal(req)}
                        className="bg-blue-500 hover:bg-blue-600 disabled:opacity-50 text-white text-xs font-semibold px-3.5 py-1.5 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>Restablecer y generar clave</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleQuickAction(req, 'manual')}
                        className="bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium px-3 py-1.5 rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Marcar como atendida</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleQuickAction(req, 'rechazar')}
                        className="text-xs font-medium text-rose-600 hover:text-rose-700 dark:text-rose-400 px-2.5 py-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Rechazar</span>
                      </button>
                    </>
                  ) : (
                    req.estatus === 'atendida' && (
                      <button
                        type="button"
                        onClick={() => handleCopyRowMessage(req)}
                        className="bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        {copiedId === req.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            <span className="text-emerald-600">Copiado</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copiar mensaje</span>
                          </>
                        )}
                      </button>
                    )
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Modal limpio de Restablecimiento para TI */}
      {selectedRequest && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/60 backdrop-blur-[1px] p-4 animate-fade-in">
          <div className="max-w-md w-full bg-[#F4F6FA] dark:bg-slate-950 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
            <div className="h-[3px] w-full bg-gradient-to-r from-blue-500 to-indigo-400" />

            <div className="bg-white dark:bg-[#121826] border-b border-slate-100 dark:border-slate-800 px-5 py-3.5 flex items-center justify-between">
              <div>
                <h3 className="text-[15px] font-semibold text-slate-800 dark:text-slate-100">
                  Restablecer acceso
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                  {selectedRequest.correo}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRequest(null)}
                className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Contraseña temporal generada
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setTempPassword(generateTemporaryPassword());
                      setCopiedModalMsg(false);
                    }}
                    className="text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Regenerar</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={tempPassword}
                    onChange={(e) => setTempPassword(e.target.value)}
                    className="flex-1 h-9.5 px-3 bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 rounded-lg text-xs font-mono font-semibold text-slate-800 dark:text-slate-100 tracking-wider focus:outline-none focus:border-blue-400"
                  />
                  <button
                    type="button"
                    onClick={handleCopyModalMessage}
                    className="h-9.5 px-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    {copiedModalMsg ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-600">Copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copiar mensaje</span>
                      </>
                    )}
                  </button>
                </div>

                {isFirebaseConfigured() && (
                  <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={sendFirebaseEmail}
                      onChange={(e) => setSendFirebaseEmail(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span>
                      Enviar también el enlace oficial de restablecimiento por correo (Firebase Auth)
                    </span>
                  </label>
                )}

                <p className="text-[11px] text-slate-400">
                  Se marcará <code>debeCambiarContrasena: true</code> en el perfil del usuario si existe en Firestore.
                </p>
              </div>

              <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-4">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Nota interna de TI (opcional)
                </label>
                <input
                  type="text"
                  value={notaTI}
                  onChange={(e) => setNotaTI(e.target.value)}
                  placeholder="Ej. Entregado por Slack corporativo"
                  className="w-full h-9 px-3 bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 rounded-lg text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-blue-400"
                />
              </div>
            </div>

            <div className="bg-white dark:bg-[#121826] border-t border-slate-100 dark:border-slate-800 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
              {isFirebaseConfigured() ? (
                <button
                  type="button"
                  disabled={isApplyingReset}
                  onClick={() => handleApplyReset('correo_firebase')}
                  className="text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer disabled:opacity-50"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Solo enviar correo Firebase</span>
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isApplyingReset}
                  onClick={() => setSelectedRequest(null)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isApplyingReset || !tempPassword.trim()}
                  onClick={() => handleApplyReset('clave_temporal')}
                  className="bg-blue-500 hover:bg-blue-600 disabled:opacity-50 text-white text-xs font-semibold px-4 py-2 rounded-lg shadow-sm inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isApplyingReset ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Aplicando...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Aplicar y marcar atendida</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
