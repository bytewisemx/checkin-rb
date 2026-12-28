import { useState, useMemo, useEffect } from 'react';
import {
  X,
  UserPlus,
  RefreshCw,
  Copy,
  Check,
  ShieldCheck,
  Mail,
  Key,
} from 'lucide-react';
import { useCheckinStore } from '../../store/useCheckinStore';
import { useTeamStore } from '../../store/useTeamStore';
import { useRayonerStore } from '../../store/useRayonerStore';
import { normalizeRole, getRoleDisplayName } from '../../services/rbac';
import {
  createDirectUserByIT,
  generateTemporaryPassword,
} from '../../services/accountRequestService';
import { buildLoginUrl } from '../../services/n8nWebhookService';

export interface CrearUsuarioModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUserCreated?: (result: {
    uid: string;
    correo: string;
    contrasenaTemporal: string;
    nombreCompleto: string;
  }) => void;
}

const ROLES_DISPONIBLES = [
  { value: 'Colaborador', label: 'Colaborador' },
  { value: 'Supervisor', label: 'Supervisor' },
  { value: 'Gerente', label: 'Gerente' },
  { value: 'RH', label: 'Recursos Humanos (RH)' },
  { value: 'Socio', label: 'Socio' },
  { value: 'TI', label: 'Administrador TI' },
] as const;

export function CrearUsuarioModal({
  isOpen,
  onClose,
  onUserCreated,
}: CrearUsuarioModalProps) {
  const { user: actorTI, userPermissionsDirectory, addToast } = useCheckinStore();
  const { teams, fetchTeams } = useTeamStore();
  const { teamMembers } = useRayonerStore();

  const esRolTI =
    normalizeRole(actorTI?.role) === 'TI' ||
    String(actorTI?.role || '').trim().toLowerCase() === 'ti';

  const activeTeams = useMemo(
    () => teams.filter((t) => t.status !== 'inactive'),
    [teams]
  );

  // Estados del formulario en español natural
  const [nombre, setNombre] = useState('');
  const [apellido, setApellido] = useState('');
  const [correo, setCorreo] = useState('');
  const [rol, setRol] = useState<string>('Colaborador');
  const [idEquipo, setIdEquipo] = useState<string>('');
  const [equiposRh, setEquiposRh] = useState<string[]>([]);
  const [idSupervisor, setIdSupervisor] = useState<string>('');
  const [idGerente, setIdGerente] = useState<string>('');
  const [costoPorHora, setCostoPorHora] = useState<string>('');
  const [contrasenaTemporal, setContrasenaTemporal] = useState<string>('');
  const [notificarPorCorreo, setNotificarPorCorreo] = useState<boolean>(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedPass, setCopiedPass] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const [createdCredentials, setCreatedCredentials] = useState<{
    uid: string;
    nombreCompleto: string;
    correo: string;
    rol: string;
    nombreEquipo: string;
    contrasenaTemporal: string;
  } | null>(null);

  // Cargar equipos y reiniciar formulario al abrir
  useEffect(() => {
    if (!isOpen) return;
    fetchTeams();
    setNombre('');
    setApellido('');
    setCorreo('');
    setRol('Colaborador');
    setIdSupervisor('');
    setIdGerente('');
    setCostoPorHora('');
    setNotificarPorCorreo(false);
    setContrasenaTemporal(generateTemporaryPassword());
    setErrorMsg('');
    setCopiedPass(false);
    setCopiedSummary(false);
    setCreatedCredentials(null);
  }, [isOpen, fetchTeams]);

  // Preseleccionar primer equipo disponible
  useEffect(() => {
    if (!isOpen) return;
    if (!idEquipo && activeTeams.length > 0) {
      setIdEquipo(activeTeams[0].id);
    }
    if (equiposRh.length === 0 && activeTeams.length > 0) {
      setEquiposRh(activeTeams.map((t) => t.name));
    }
  }, [isOpen, activeTeams, idEquipo, equiposRh.length]);

  // Catálogo de posibles supervisores y gerentes directos desde directorio
  const { supervisoresDisponibles, gerentesDisponibles } = useMemo(() => {
    const mapa = new Map<string, { id: string; nombre: string; rol: string }>();

    Object.values(userPermissionsDirectory).forEach((u) => {
      const r = normalizeRole(u.role);
      if (r === 'Supervisor' || r === 'Gerente' || r === 'Socio') {
        mapa.set(u.id, { id: u.id, nombre: u.name, rol: r });
      }
    });

    teamMembers.forEach((m) => {
      if (!mapa.has(m.id)) {
        const r = normalizeRole(m.role);
        if (r === 'Supervisor' || r === 'Gerente' || r === 'Socio') {
          mapa.set(m.id, { id: m.id, nombre: m.name, rol: r });
        }
      }
    });

    const todos = Array.from(mapa.values());
    return {
      supervisoresDisponibles: todos.filter(
        (u) => u.rol === 'Supervisor' || u.rol === 'Gerente'
      ),
      gerentesDisponibles: todos.filter(
        (u) => u.rol === 'Gerente' || u.rol === 'Socio'
      ),
    };
  }, [userPermissionsDirectory, teamMembers]);

  if (!isOpen || !esRolTI) return null;

  const normRol = normalizeRole(rol);
  const esTi = normRol === 'TI';
  const esRh = normRol === 'RH';
  const requiereEquipoUnico = !esTi && !esRh;
  const mostrarSupervisor = normRol === 'Colaborador';
  const mostrarGerente = normRol === 'Colaborador' || normRol === 'Supervisor';

  const handleToggleEquipoRh = (teamName: string) => {
    setEquiposRh((prev) =>
      prev.includes(teamName)
        ? prev.filter((item) => item !== teamName)
        : [...prev, teamName]
    );
  };

  const handleRegeneratePassword = () => {
    setContrasenaTemporal(generateTemporaryPassword());
    setCopiedPass(false);
    addToast('Nueva contraseña temporal generada.', 'info');
  };

  const handleCopyPassword = async () => {
    const passToCopy = createdCredentials?.contrasenaTemporal || contrasenaTemporal;
    if (!passToCopy) return;
    try {
      await navigator.clipboard.writeText(passToCopy);
      setCopiedPass(true);
      addToast('Contraseña temporal copiada al portapapeles.', 'success');
      setTimeout(() => setCopiedPass(false), 2500);
    } catch {
      addToast('No se pudo copiar automáticamente al portapapeles.', 'error');
    }
  };

  const handleCopyCredentialsSummary = async () => {
    if (!createdCredentials) return;
    const mensaje = [
      `Cuenta corporativa lista para ${createdCredentials.nombreCompleto}`,
      `• Enlace de ingreso: ${buildLoginUrl()}`,
      `• Correo: ${createdCredentials.correo}`,
      `• Contraseña temporal: ${createdCredentials.contrasenaTemporal}`,
      `• Rol asignado: ${getRoleDisplayName(normalizeRole(createdCredentials.rol))}`,
      `• Equipo: ${createdCredentials.nombreEquipo}`,
      '• Al iniciar sesión por primera vez deberás establecer tu contraseña personal.',
    ].join('\n');

    try {
      await navigator.clipboard.writeText(mensaje);
      setCopiedSummary(true);
      addToast('Credenciales y acceso copiados para entregar al usuario.', 'success');
      setTimeout(() => setCopiedSummary(false), 2500);
    } catch {
      addToast('No se pudo copiar automáticamente al portapapeles.', 'error');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanNombre = nombre.trim();
    const cleanApellido = apellido.trim();
    const cleanCorreo = correo.trim().toLowerCase();

    if (!cleanNombre || !cleanApellido || !cleanCorreo || !contrasenaTemporal.trim()) {
      setErrorMsg('Completa nombre, apellidos, correo y contraseña temporal.');
      return;
    }

    if (contrasenaTemporal.trim().length < 6) {
      setErrorMsg('La contraseña temporal debe tener al menos 6 caracteres.');
      return;
    }

    const equipoObj = activeTeams.find((t) => t.id === idEquipo);
    const nombreEquipo = esTi
      ? 'Acceso Global TI'
      : esRh
        ? equiposRh.join(', ') || 'Sin equipo asignado'
        : equipoObj?.name || 'Sin equipo asignado';

    const supObj = supervisoresDisponibles.find((s) => s.id === idSupervisor);
    const parsedCost =
      costoPorHora.trim() !== '' && !Number.isNaN(parseFloat(costoPorHora))
        ? Math.max(0, parseFloat(costoPorHora))
        : undefined;

    setIsSubmitting(true);
    try {
      const res = await createDirectUserByIT({
        nombre: cleanNombre,
        apellido: cleanApellido,
        correo: cleanCorreo,
        rol: normRol,
        idEquipo: requiereEquipoUnico ? idEquipo || null : null,
        nombreEquipo,
        equiposAsignados: esRh ? equiposRh : undefined,
        idSupervisor: mostrarSupervisor && idSupervisor ? idSupervisor : null,
        nombreSupervisor: mostrarSupervisor && supObj ? supObj.nombre : null,
        idGerente: mostrarGerente && idGerente ? idGerente : null,
        costoPorHora: parsedCost,
        contrasenaTemporal: contrasenaTemporal.trim(),
        notificarPorCorreo,
        actorTI: {
          id: actorTI?.id || 'demo_ti',
          nombre: actorTI?.name || 'Administrador TI',
          correo: actorTI?.email || 'ti.root@russellbedford.mx',
          rol: 'TI',
        },
      });

      if (!res.success || !res.uid) {
        setErrorMsg(res.error || 'No fue posible crear el usuario directo.');
        return;
      }

      await fetchTeams();

      const nombreCompleto = `${cleanNombre} ${cleanApellido}`.trim();
      setCreatedCredentials({
        uid: res.uid,
        nombreCompleto,
        correo: res.correo || cleanCorreo,
        rol: normRol,
        nombreEquipo,
        contrasenaTemporal: contrasenaTemporal.trim(),
      });

      addToast(
        `Usuario ${nombreCompleto} creado directamente. Credenciales listas para copiar.`,
        'success'
      );

      if (onUserCreated) {
        onUserCreated({
          uid: res.uid,
          correo: res.correo || cleanCorreo,
          contrasenaTemporal: contrasenaTemporal.trim(),
          nombreCompleto,
        });
      }
    } catch (err: any) {
      console.error('[CrearUsuarioModal] Error inesperado:', err);
      setErrorMsg(err?.message || 'Error inesperado al crear la cuenta.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetForAnother = () => {
    setNombre('');
    setApellido('');
    setCorreo('');
    setCostoPorHora('');
    setContrasenaTemporal(generateTemporaryPassword());
    setErrorMsg('');
    setCopiedPass(false);
    setCopiedSummary(false);
    setCreatedCredentials(null);
  };

  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/60 backdrop-blur-[1px] p-4 animate-fade-in font-sans antialiased">
      <div className="max-w-xl w-full max-h-[90vh] flex flex-col bg-[#F4F6FA] dark:bg-slate-950 rounded-2xl shadow-2xl overflow-hidden">
        {/* Acento superior de 3px */}
        <div className="h-[3px] w-full bg-gradient-to-r from-blue-500 to-indigo-400 shrink-0" />

        {/* Cabecera blanca fija */}
        <div className="bg-white dark:bg-[#121826] border-b border-slate-100 dark:border-slate-800 px-6 py-4 shrink-0 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <UserPlus className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[15px] font-semibold text-slate-800 dark:text-slate-100">
                {createdCredentials ? 'Usuario creado correctamente' : 'Crear usuario directo'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {createdCredentials
                  ? 'Entrega el correo y contraseña temporal al colaborador'
                  : 'Alta directa en Firebase Auth y Firestore sin solicitud previa'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Contenido scrollable */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {createdCredentials ? (
            <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden">
              <div className="h-[3px] w-full bg-gradient-to-r from-emerald-400 to-teal-400" />
              <div className="p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-0.5 rounded-full">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Alta directa por TI completada
                    </span>
                    <h4 className="text-base font-semibold text-slate-800 dark:text-slate-100 mt-2">
                      {createdCredentials.nombreCompleto}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {getRoleDisplayName(normalizeRole(createdCredentials.rol))} ·{' '}
                      {createdCredentials.nombreEquipo}
                    </p>
                  </div>
                </div>

                <div className="bg-slate-50/80 dark:bg-slate-900 rounded-xl p-4 border border-slate-200/70 dark:border-slate-800 space-y-3">
                  <div>
                    <span className="text-[11px] font-medium text-slate-400 block">
                      Correo electrónico corporativo
                    </span>
                    <span className="text-xs font-mono font-semibold text-slate-800 dark:text-slate-100">
                      {createdCredentials.correo}
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] font-medium text-slate-400 block mb-1">
                      Contraseña temporal inicial
                    </span>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 bg-white dark:bg-[#121826] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono font-bold text-blue-700 dark:text-blue-300 tracking-wider">
                        {createdCredentials.contrasenaTemporal}
                      </code>
                      <button
                        type="button"
                        onClick={handleCopyPassword}
                        className="px-3 py-2 bg-white dark:bg-[#121826] border border-slate-200 dark:border-slate-700 hover:border-blue-300 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedPass ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            <span className="text-emerald-600">Copiada</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copiar</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Al iniciar sesión por primera vez, el sistema le solicitará definir su propia contraseña.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleCopyCredentialsSummary}
                  className="w-full py-2.5 px-4 bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/50 dark:hover:bg-blue-950 text-blue-700 dark:text-blue-300 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  {copiedSummary ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-600" />
                      <span>Mensaje completo copiado al portapapeles</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>Copiar correo y contraseña listos para entregar</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            <form id="direct-create-user-form" onSubmit={handleSubmit} className="space-y-4">
              {errorMsg && (
                <div className="bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800 rounded-xl px-4 py-2.5 text-xs font-medium">
                  {errorMsg}
                </div>
              )}

              {/* Tarjeta 1: Datos del Colaborador y Jerarquía */}
              <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Nombre(s) *
                    </label>
                    <input
                      type="text"
                      required
                      value={nombre}
                      onChange={(e) => setNombre(e.target.value)}
                      placeholder="Ej. Laura Elena"
                      className="w-full h-9.5 px-3 bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-400 focus:outline-none rounded-lg text-xs text-slate-800 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Apellido(s) *
                    </label>
                    <input
                      type="text"
                      required
                      value={apellido}
                      onChange={(e) => setApellido(e.target.value)}
                      placeholder="Ej. Mendoza Ruiz"
                      className="w-full h-9.5 px-3 bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-400 focus:outline-none rounded-lg text-xs text-slate-800 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Correo electrónico corporativo asignado *
                  </label>
                  <div className="relative">
                    <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                    <input
                      type="email"
                      required
                      value={correo}
                      onChange={(e) => setCorreo(e.target.value)}
                      placeholder="nombre.apellido@russellbedford.mx"
                      className="w-full h-9.5 pl-8.5 pr-3 bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-400 focus:outline-none rounded-lg text-xs font-mono text-slate-800 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Rol / Perfil *
                    </label>
                    <select
                      value={rol}
                      onChange={(e) => setRol(e.target.value)}
                      className="w-full h-9.5 px-3 bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 focus:border-blue-400 focus:outline-none rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      {ROLES_DISPONIBLES.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {requiereEquipoUnico ? (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Equipo asignado *
                      </label>
                      <select
                        value={idEquipo}
                        onChange={(e) => setIdEquipo(e.target.value)}
                        className="w-full h-9.5 px-3 bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 focus:border-blue-400 focus:outline-none rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        {activeTeams.length === 0 ? (
                          <option value="">Sin equipos activos</option>
                        ) : (
                          activeTeams.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Alcance organizacional
                      </label>
                      <div className="h-9.5 px-3 rounded-lg bg-slate-50/80 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700 flex items-center text-xs text-slate-500 dark:text-slate-400">
                        {esTi
                          ? 'Acceso global de administración TI'
                          : `${equiposRh.length} equipos seleccionados`}
                      </div>
                    </div>
                  )}
                </div>

                {esRh && activeTeams.length > 0 && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Equipos asignados a RH
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {activeTeams.map((team) => {
                        const active = equiposRh.includes(team.name);
                        return (
                          <button
                            key={team.id}
                            type="button"
                            onClick={() => handleToggleEquipoRh(team.name)}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                              active
                                ? 'bg-blue-50 text-blue-700 border border-blue-300 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-700'
                                : 'bg-slate-50 text-slate-500 border border-slate-200 dark:bg-slate-900 dark:text-slate-400 dark:border-slate-700'
                            }`}
                          >
                            {team.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {(mostrarSupervisor || mostrarGerente) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {mostrarSupervisor && (
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                          Supervisor directo
                        </label>
                        <select
                          value={idSupervisor}
                          onChange={(e) => setIdSupervisor(e.target.value)}
                          className="w-full h-9.5 px-3 bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 focus:border-blue-400 focus:outline-none rounded-lg text-xs text-slate-700 dark:text-slate-200 cursor-pointer"
                        >
                          <option value="">-- Asignar después --</option>
                          {supervisoresDisponibles.map((sup) => (
                            <option key={sup.id} value={sup.id}>
                              {sup.nombre} ({sup.rol})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {mostrarGerente && (
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                          Gerente / Socio directo
                        </label>
                        <select
                          value={idGerente}
                          onChange={(e) => setIdGerente(e.target.value)}
                          className="w-full h-9.5 px-3 bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 focus:border-blue-400 focus:outline-none rounded-lg text-xs text-slate-700 dark:text-slate-200 cursor-pointer"
                        >
                          <option value="">-- Asignar después --</option>
                          {gerentesDisponibles.map((ger) => (
                            <option key={ger.id} value={ger.id}>
                              {ger.nombre} ({ger.rol})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Costo por hora (MXN){' '}
                      <span className="text-slate-400 font-normal">(Opcional)</span>
                    </label>
                    <span className="text-[10px] font-medium text-slate-400">
                      Privado · Socio / Gerente
                    </span>
                  </div>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                      $
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="350.00"
                      value={costoPorHora}
                      onChange={(e) => setCostoPorHora(e.target.value)}
                      className="w-full h-9.5 pl-7 pr-14 bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-400 focus:outline-none rounded-lg text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-100"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-medium text-slate-400">
                      MXN/h
                    </span>
                  </div>
                </div>
              </div>

              {/* Tarjeta 2: Contraseña temporal inicial */}
              <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                    <Key className="w-3.5 h-3.5 text-blue-500" />
                    <span>Contraseña temporal inicial *</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleRegeneratePassword}
                    className="text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Generar contraseña segura</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    required
                    value={contrasenaTemporal}
                    onChange={(e) => setContrasenaTemporal(e.target.value)}
                    className="flex-1 h-9.5 px-3 bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-400 focus:outline-none rounded-lg text-xs font-mono font-semibold text-slate-800 dark:text-slate-100 tracking-wider"
                  />
                  <button
                    type="button"
                    onClick={handleCopyPassword}
                    className="h-9.5 px-3 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 hover:border-blue-300 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    {copiedPass ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-600">Copiada</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copiar</span>
                      </>
                    )}
                  </button>
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={notificarPorCorreo}
                    onChange={(e) => setNotificarPorCorreo(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>Notificar también credenciales por correo vía n8n</span>
                </label>

                <p className="text-[11px] text-slate-400">
                  La cuenta se guardará con cambio obligatorio de contraseña en el primer inicio de sesión.
                </p>
              </div>
            </form>
          )}
        </div>

        {/* Pie blanco fijo */}
        <div className="bg-white dark:bg-[#121826] border-t border-slate-100 dark:border-slate-800 px-6 py-3.5 shrink-0 flex items-center justify-end gap-2">
          {createdCredentials ? (
            <>
              <button
                type="button"
                onClick={handleResetForAnother}
                className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              >
                Crear otro usuario
              </button>
              <button
                type="button"
                onClick={onClose}
                className="bg-blue-500 hover:bg-blue-600 text-white text-xs font-semibold px-5 py-2 rounded-lg shadow-sm transition-colors cursor-pointer"
              >
                Listo
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                form="direct-create-user-form"
                disabled={isSubmitting}
                className="bg-blue-500 hover:bg-blue-600 disabled:opacity-50 text-white text-xs font-semibold px-5 py-2 rounded-lg shadow-sm transition-colors inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Creando usuario...</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Crear usuario directo</span>
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
