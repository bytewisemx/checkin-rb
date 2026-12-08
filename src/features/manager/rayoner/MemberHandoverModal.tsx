import { useMemo, useState } from 'react';
import { X, ArrowRight, ShieldCheck, Lock, Check } from 'lucide-react';
import { useRayonerStore } from '../../../store/useRayonerStore';
import { useCheckinStore } from '../../../store/useCheckinStore';
import { normalizeRole } from '../../../services/rbac';
import {
  computeMemberProjectHandoverSummary,
  executeMemberHandover,
} from '../../../services/handoverService';
import type { Project, TeamMember } from '../../../types/rayoner';

interface MemberHandoverModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: Project;
  outgoingMember: TeamMember;
  eligibleReplacements: TeamMember[];
  onHandoverCompleted?: (updatedProject: Project) => void;
}

export function MemberHandoverModal({
  isOpen,
  onClose,
  project,
  outgoingMember,
  eligibleReplacements,
  onHandoverCompleted,
}: MemberHandoverModalProps) {
  const { tasks, assignments, taskActualHours, userTaskActualHours } = useRayonerStore();
  const user = useCheckinStore((state) => state.user);
  const addToast = useCheckinStore((state) => state.addToast);

  const summary = useMemo(
    () =>
      computeMemberProjectHandoverSummary({
        project,
        tasks,
        assignments,
        taskActualHours,
        userTaskActualHours,
        outgoingMember,
      }),
    [project, tasks, assignments, taskActualHours, userTaskActualHours, outgoingMember]
  );

  // Candidatos operativos excluyendo RH, TI y al propio colaborador saliente
  const availableIncomingMembers = useMemo(() => {
    return eligibleReplacements.filter((m) => {
      if (m.id === outgoingMember.id) return false;
      const r = normalizeRole(m.role);
      if (r === 'RH' || r === 'TI') return false;
      return true;
    });
  }, [eligibleReplacements, outgoingMember.id]);

  const [incomingMemberId, setIncomingMemberId] = useState<string>(
    availableIncomingMembers[0]?.id || ''
  );
  const [transferActiveTasks, setTransferActiveTasks] = useState<boolean>(true);
  const [transferReviewResponsibilities, setTransferReviewResponsibilities] = useState<boolean>(true);
  const [keepOutgoingReadOnly, setKeepOutgoingReadOnly] = useState<boolean>(false);
  const [handoverNotes, setHandoverNotes] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  if (!isOpen) return null;

  const selectedIncomingMember =
    availableIncomingMembers.find((m) => m.id === incomingMemberId) || null;

  const outgoingRoleLabel = summary.isProjectServiceLead
    ? `Encargado • ${outgoingMember.roleTitle || normalizeRole(outgoingMember.role)}`
    : outgoingMember.roleTitle || normalizeRole(outgoingMember.role);

  const totalReviewScopeCount =
    summary.reviewLeadTasks.length + (summary.isProjectServiceLead ? 1 : 0);

  const handleConfirmHandover = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    if (!selectedIncomingMember) {
      setValidationError('Debes seleccionar al colaborador entrante que asumirá el relevo.');
      return;
    }
    if (!handoverNotes.trim()) {
      setValidationError(
        'Debes documentar las notas de entrega y contexto operativo antes de confirmar el relevo.'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await executeMemberHandover({
        project,
        fromMember: outgoingMember,
        toMember: selectedIncomingMember,
        transferActiveTasks,
        transferReviewResponsibilities,
        keepOutgoingReadOnly,
        handoverNotes: handoverNotes.trim(),
        actor: {
          uid: user?.id || 'system',
          name: user?.name || 'Responsable',
          email: user?.email || '',
          role: normalizeRole(user?.role),
        },
      });

      if (!res.success) {
        setValidationError(res.error || 'No se pudo completar el traspaso de colaborador.');
        return;
      }

      addToast(
        `Relevo aplicado: ${outgoingMember.name} → ${selectedIncomingMember.name} (${res.transferredCount} actividades transferidas, ${summary.frozenHistoricalHours}h históricas protegidas).`,
        'success'
      );

      if (res.updatedProject && onHandoverCompleted) {
        onHandoverCompleted(res.updatedProject);
      }
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-fade-in"
      onClick={() => !isSubmitting && onClose()}
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl animate-scale-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera limpia sin iconos decorativos */}
        <div className="shrink-0 px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-sky-400 block">
              Relevo Operativo de Servicio
            </span>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white leading-tight mt-0.5">
              Traspaso de Colaborador
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {project.name} • {project.code}
            </p>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Cerrar modal de traspaso"
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Cuerpo del Formulario */}
        <form onSubmit={handleConfirmHandover} className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* 1. Comparativa Saliente -> Entrante */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Bloque Colaborador Saliente */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Colaborador Saliente
                </span>
                {summary.isProjectServiceLead && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-700 text-white">
                    Encargado
                  </span>
                )}
              </div>

              <div>
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  {outgoingMember.name}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {outgoingRoleLabel}
                </div>
              </div>

              {/* Métricas congeladas y actividades activas */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-900/60">
                  <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-blue-800 dark:text-sky-300">
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>Horas Históricas</span>
                  </div>
                  <div className="text-base font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {summary.frozenHistoricalHours}h
                  </div>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400">
                    Congeladas y protegidas
                  </span>
                </div>

                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                    Carga Activa
                  </span>
                  <div className="text-base font-bold text-blue-800 dark:text-sky-300 tabular-nums mt-0.5">
                    {summary.activeAssignedTasks.length}
                  </div>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400">
                    {summary.activeAssignedTasks.length === 1
                      ? 'actividad activa'
                      : 'actividades activas'}
                  </span>
                </div>
              </div>
            </div>

            {/* Bloque Colaborador Entrante (Relevo) */}
            <div className="p-4 rounded-xl bg-blue-50/50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900/60 space-y-3 flex flex-col justify-between">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-blue-800 dark:text-sky-300">
                    Colaborador Entrante (Relevo) *
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-blue-700 dark:text-sky-400" />
                </div>

                {availableIncomingMembers.length > 0 ? (
                  <>
                    <select
                      value={incomingMemberId}
                      onChange={(e) => {
                        setIncomingMemberId(e.target.value);
                        setValidationError(null);
                      }}
                      className="w-full px-3 py-2 text-xs font-semibold rounded-lg border border-blue-300 dark:border-blue-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-white outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 cursor-pointer"
                    >
                      {availableIncomingMembers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} — {m.roleTitle || normalizeRole(m.role)}
                        </option>
                      ))}
                    </select>

                    {selectedIncomingMember && (
                      <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800 text-[11px] space-y-0.5">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {selectedIncomingMember.name}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400">
                          {selectedIncomingMember.roleTitle || normalizeRole(selectedIncomingMember.role)} •{' '}
                          {selectedIncomingMember.email}
                        </div>
                        <div className="text-blue-800 dark:text-sky-300 font-medium pt-1">
                          Registrará sus horas de forma independiente a partir del traspaso.
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
                    No hay otros integrantes operativos disponibles en el equipo para asumir el relevo.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 2. Alcance del Traspaso */}
          <div className="space-y-2.5">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 block">
              Alcance del Traspaso
            </span>

            <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              {/* Checkbox 1: Actividades pendientes y en ejecución */}
              <label className="flex items-start gap-3 p-3.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                <input
                  type="checkbox"
                  checked={transferActiveTasks}
                  onChange={(e) => setTransferActiveTasks(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700 cursor-pointer shrink-0"
                />
                <div className="text-xs space-y-0.5">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    Transferir todas las actividades Pendientes y En Ejecución ({summary.activeAssignedTasks.length})
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    El colaborador entrante hereda las actividades activas conservando exactamente el porcentaje de avance y estatus desde donde lo dejó el anterior.
                  </p>
                </div>
              </label>

              {/* Checkbox 2: Responsabilidades de revisión / Encargado */}
              <label className="flex items-start gap-3 p-3.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                <input
                  type="checkbox"
                  checked={transferReviewResponsibilities}
                  onChange={(e) => setTransferReviewResponsibilities(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700 cursor-pointer shrink-0"
                />
                <div className="text-xs space-y-0.5">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    Transferir responsabilidades de revisión y rol de Encargado
                    {totalReviewScopeCount > 0 ? ` (${totalReviewScopeCount} asignaciones)` : ''}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    Si el colaborador saliente era Encargado del servicio o revisor en actividades, dichas facultades y colaboradores supervisados pasan al relevo.
                  </p>
                </div>
              </label>

              {/* Checkbox 3: Modo de acceso del colaborador saliente */}
              <label className="flex items-start gap-3 p-3.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                <input
                  type="checkbox"
                  checked={keepOutgoingReadOnly}
                  onChange={(e) => setKeepOutgoingReadOnly(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700 cursor-pointer shrink-0"
                />
                <div className="text-xs space-y-0.5">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    Mantener al colaborador saliente en modo Solo Lectura Histórica
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    {keepOutgoingReadOnly
                      ? 'Activado: el saliente conserva visibilidad histórica en modo consulta sin poder registrar nuevas horas activas.'
                      : 'Desactivado (por defecto): se removerá al saliente del acceso activo al proyecto al confirmar el relevo.'}
                  </p>
                </div>
              </label>
            </div>
          </div>

          {/* 3. Notas de Entrega / Contexto Operativo (Obligatorio) */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
              Notas de Entrega / Contexto Operativo <span className="text-blue-700">*</span>
            </label>
            <textarea
              rows={3}
              required
              value={handoverNotes}
              onChange={(e) => {
                setHandoverNotes(e.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder="Documenta en qué punto exacto quedó el trabajo, papeles de trabajo (PT) entregados, hallazgos clave y pendientes inmediatos para el colaborador entrante..."
              className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder-slate-400 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 resize-none"
            />
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
              Esta nota se archivará en el acta digital del relevo (`handovers`), en la Bitácora de Auditoría y en el detalle de cada actividad traspasada.
            </span>
          </div>

          {/* 4. Banner de Garantía de Integridad Histórica */}
          <div className="flex items-start gap-2.5 px-3.5 py-3 rounded-xl bg-blue-50/80 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 text-xs text-blue-900 dark:text-blue-200">
            <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-sky-400 shrink-0 mt-0.5" />
            <div className="leading-snug">
              <strong>Integridad Histórica Garantizada:</strong> Las{' '}
              <strong>{summary.frozenHistoricalHours}h</strong> ya registradas por{' '}
              <strong>{outgoingMember.name}</strong> permanecerán inmutables bajo su nombre en{' '}
              <code className="text-[11px] font-mono bg-white/80 dark:bg-slate-900 px-1 py-0.5 rounded border border-blue-200/80 dark:border-blue-800">
                hoursByUser
              </code>
              . Jamás se borran ni se transfieren al relevo.
            </div>
          </div>

          {/* Mensaje de validación */}
          {validationError && (
            <div className="px-3.5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-medium">
              {validationError}
            </div>
          )}

          {/* Botones de Acción */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !selectedIncomingMember || !handoverNotes.trim()}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg shadow-sm transition-colors cursor-pointer inline-flex items-center gap-1.5"
            >
              <Check className="w-4 h-4 stroke-[2.5]" />
              <span>{isSubmitting ? 'Aplicando relevo...' : 'Confirmar Relevo y Traspaso'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
