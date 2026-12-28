import { useState, useMemo, useEffect } from 'react';
import { X, Users, Check, RefreshCw } from 'lucide-react';
import { useTeamStore } from '../../store/useTeamStore';
import { useCheckinStore } from '../../store/useCheckinStore';
import { useRayonerStore } from '../../store/useRayonerStore';
import { normalizeRole } from '../../services/rbac';
import { logSystemMovement } from '../../services/auditLogger';
import type { Team } from '../../types/team';

export interface CrearEquipoModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingTeam?: Team | null;
  onTeamSaved?: (team: Team) => void;
}

function generateSlugIdentifier(name: string, indexSeed: number): string {
  const normalized = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^equipo-/, '');

  const suffix = String(Math.max(1, indexSeed)).padStart(2, '0');
  if (!normalized) return `team-nuevo-${suffix}`;
  return `team-${normalized.slice(0, 28)}-${suffix}`;
}

function sanitizeSlug(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function CrearEquipoModal({
  isOpen,
  onClose,
  editingTeam = null,
  onTeamSaved,
}: CrearEquipoModalProps) {
  const { user: actorTI, userPermissionsDirectory, addToast } = useCheckinStore();
  const { teamMembers } = useRayonerStore();
  const { teams, createTeam, updateTeam } = useTeamStore();

  const esRolTI =
    normalizeRole(actorTI?.role) === 'TI' ||
    String(actorTI?.role || '').trim().toLowerCase() === 'ti';

  const [nombre, setNombre] = useState('');
  const [codigo, setCodigo] = useState('');
  const [codigoEditadoManualmente, setCodigoEditadoManualmente] = useState(false);
  const [descripcion, setDescripcion] = useState('');
  const [idSupervisor, setIdSupervisor] = useState('');
  const [idGerente, setIdGerente] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    if (editingTeam) {
      setNombre(editingTeam.name || '');
      setCodigo(editingTeam.code || editingTeam.id || '');
      setCodigoEditadoManualmente(true);
      setDescripcion(editingTeam.description || '');
      setIdSupervisor(editingTeam.supervisorId || editingTeam.leaderId || '');
      setIdGerente(editingTeam.gerenteId || editingTeam.parentLeaderId || '');
    } else {
      setNombre('');
      setCodigo('');
      setCodigoEditadoManualmente(false);
      setDescripcion('');
      setIdSupervisor('');
      setIdGerente('');
    }
  }, [isOpen, editingTeam]);

  // Autogenerar identificador slug en minúsculas al escribir el nombre
  useEffect(() => {
    if (!isOpen || editingTeam || codigoEditadoManualmente) return;
    if (!nombre.trim()) {
      setCodigo('');
      return;
    }
    setCodigo(generateSlugIdentifier(nombre, teams.length + 1));
  }, [nombre, isOpen, editingTeam, codigoEditadoManualmente, teams.length]);

  const { posiblesSupervisores, posiblesGerentes } = useMemo(() => {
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
      posiblesSupervisores: todos,
      posiblesGerentes: todos.filter((u) => u.rol === 'Gerente' || u.rol === 'Socio'),
    };
  }, [userPermissionsDirectory, teamMembers]);

  if (!isOpen || !esRolTI) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanNombre = nombre.trim();
    const cleanSlug = sanitizeSlug(codigo || generateSlugIdentifier(cleanNombre, teams.length + 1));

    if (!cleanNombre || !cleanSlug) {
      setErrorMsg('Ingresa un nombre y un código identificador válido en minúsculas.');
      return;
    }

    if (!editingTeam) {
      const existeId = teams.some(
        (t) =>
          t.id.toLowerCase() === cleanSlug ||
          t.name.trim().toLowerCase() === cleanNombre.toLowerCase()
      );
      if (existeId) {
        setErrorMsg('Ya existe un equipo con ese nombre o identificador.');
        return;
      }
    }

    const supObj = posiblesSupervisores.find((u) => u.id === idSupervisor);
    const gerObj = posiblesGerentes.find((u) => u.id === idGerente);

    setIsSubmitting(true);
    try {
      if (editingTeam) {
        const memberSet = new Set(editingTeam.memberIds || []);
        if (idSupervisor) memberSet.add(idSupervisor);
        if (idGerente) memberSet.add(idGerente);

        await updateTeam(editingTeam.id, {
          name: cleanNombre,
          code: cleanSlug,
          description: descripcion.trim(),
          supervisorId: idSupervisor || '',
          leaderId: idSupervisor || gerObj?.id || editingTeam.leaderId || '',
          leaderName: supObj?.nombre || gerObj?.nombre || editingTeam.leaderName || 'Responsable asignado',
          leaderRole: supObj?.rol || gerObj?.rol || editingTeam.leaderRole || 'Supervisor',
          gerenteId: idGerente || '',
          parentLeaderId: idGerente || '',
          memberIds: Array.from(memberSet),
        });

        const updatedObj: Team = {
          ...editingTeam,
          name: cleanNombre,
          code: cleanSlug,
          description: descripcion.trim(),
          supervisorId: idSupervisor || '',
          leaderId: idSupervisor || gerObj?.id || editingTeam.leaderId || '',
          leaderName: supObj?.nombre || gerObj?.nombre || editingTeam.leaderName || 'Responsable asignado',
          leaderRole: supObj?.rol || gerObj?.rol || editingTeam.leaderRole || 'Supervisor',
          gerenteId: idGerente || '',
          parentLeaderId: idGerente || '',
          memberIds: Array.from(memberSet),
          updatedAt: new Date().toISOString(),
        };

        await logSystemMovement({
          eventType: 'TEAM_UPDATED',
          module: 'Consola TI y Accesos',
          actorId: actorTI?.id || 'demo_ti',
          actorName: actorTI?.name || 'Administrador TI',
          actorEmail: actorTI?.email || 'ti.root@russellbedford.mx',
          actorRole: 'TI',
          targetResource: `Equipo: ${cleanNombre} (${cleanSlug})`,
          details: `Equipo "${cleanNombre}" actualizado por TI.`,
        });

        addToast(`Equipo "${cleanNombre}" actualizado en Firestore.`, 'success');
        onTeamSaved?.(updatedObj);
        onClose();
        return;
      }

      const initialMembers: string[] = [];
      if (idSupervisor) initialMembers.push(idSupervisor);
      if (idGerente && !initialMembers.includes(idGerente)) initialMembers.push(idGerente);

      const created = await createTeam({
        id: cleanSlug,
        name: cleanNombre,
        code: cleanSlug,
        description: descripcion.trim(),
        supervisorId: idSupervisor || '',
        leaderId: idSupervisor || idGerente || '',
        leaderName: supObj?.nombre || gerObj?.nombre || 'Por asignar',
        leaderRole: supObj?.rol || gerObj?.rol || 'Supervisor',
        gerenteId: idGerente || '',
        parentLeaderId: idGerente || '',
        memberIds: initialMembers,
        status: 'active',
      });

      await logSystemMovement({
        eventType: 'TEAM_CREATED',
        module: 'Consola TI y Accesos',
        actorId: actorTI?.id || 'demo_ti',
        actorName: actorTI?.name || 'Administrador TI',
        actorEmail: actorTI?.email || 'ti.root@russellbedford.mx',
        actorRole: 'TI',
        targetResource: `Nuevo Equipo: ${created.name} (${created.id})`,
        details: `Equipo "${created.name}" (${created.id}) creado en Firestore por TI.`,
      });

      addToast(`Equipo "${created.name}" creado y disponible en toda la firma.`, 'success');
      onTeamSaved?.(created);
      onClose();
    } catch (err: any) {
      console.error('[CrearEquipoModal] Error al guardar equipo:', err);
      setErrorMsg(err?.message || 'Ocurrió un error al guardar el equipo en Firestore.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/60 backdrop-blur-[1px] p-4 animate-fade-in font-sans antialiased">
      <div className="max-w-lg w-full max-h-[90vh] flex flex-col bg-[#F4F6FA] dark:bg-slate-950 rounded-2xl shadow-2xl overflow-hidden">
        {/* Acento superior azul de 3px */}
        <div className="h-[3px] w-full bg-gradient-to-r from-blue-500 to-indigo-400 shrink-0" />

        {/* Cabecera */}
        <div className="bg-white dark:bg-[#121826] border-b border-slate-100 dark:border-slate-800 px-6 py-4 shrink-0 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[15px] font-semibold text-slate-800 dark:text-slate-100">
                {editingTeam ? 'Editar equipo' : 'Crear nuevo equipo'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                Disponible de inmediato para usuarios, proyectos, RH y solicitudes de alta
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

        {/* Formulario */}
        <form
          id="create-team-form"
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto p-5 space-y-4"
        >
          {errorMsg && (
            <div className="bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800 rounded-xl px-4 py-2.5 text-xs font-medium">
              {errorMsg}
            </div>
          )}

          <div className="bg-white dark:bg-[#121826] rounded-xl shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-5 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Nombre del equipo *
              </label>
              <input
                type="text"
                required
                autoFocus
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Ej. Equipo Auditoría Norte"
                className="w-full h-9.5 px-3 bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-400 focus:outline-none rounded-lg text-xs text-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Código / Identificador (slug) *
              </label>
              <input
                type="text"
                required
                disabled={Boolean(editingTeam)}
                value={codigo}
                onChange={(e) => {
                  setCodigoEditadoManualmente(true);
                  setCodigo(sanitizeSlug(e.target.value));
                }}
                placeholder="Ej. team-auditoria-norte-02"
                className="w-full h-9.5 px-3 bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-400 focus:outline-none rounded-lg text-xs font-mono text-slate-700 dark:text-slate-200 disabled:opacity-60"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                Identificador único del documento en Firestore (`teams/{codigo || 'team-...'}`).
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Descripción breve{' '}
                <span className="text-slate-400 font-normal">(Opcional)</span>
              </label>
              <textarea
                rows={2}
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                placeholder="Práctica, sede o área operativa a la que atiende este equipo..."
                className="w-full px-3 py-2 bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-400 focus:outline-none rounded-lg text-xs text-slate-800 dark:text-slate-100 resize-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Líder / Supervisor asignado
                </label>
                <select
                  value={idSupervisor}
                  onChange={(e) => setIdSupervisor(e.target.value)}
                  className="w-full h-9.5 px-3 bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 focus:border-blue-400 focus:outline-none rounded-lg text-xs text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <option value="">-- Sin asignar (Opcional) --</option>
                  {posiblesSupervisores.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nombre} ({u.rol})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Gerente responsable
                </label>
                <select
                  value={idGerente}
                  onChange={(e) => setIdGerente(e.target.value)}
                  className="w-full h-9.5 px-3 bg-slate-50/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 focus:border-blue-400 focus:outline-none rounded-lg text-xs text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <option value="">-- Sin asignar (Opcional) --</option>
                  {posiblesGerentes.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nombre} ({u.rol})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </form>

        {/* Pie fijo */}
        <div className="bg-white dark:bg-[#121826] border-t border-slate-100 dark:border-slate-800 px-6 py-3.5 shrink-0 flex items-center justify-end gap-2">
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
            form="create-team-form"
            disabled={isSubmitting}
            className="bg-blue-500 hover:bg-blue-600 disabled:opacity-50 text-white text-xs font-semibold px-5 py-2 rounded-lg shadow-sm transition-colors inline-flex items-center gap-1.5 cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Guardando...</span>
              </>
            ) : (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>{editingTeam ? 'Guardar cambios' : 'Crear equipo'}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
