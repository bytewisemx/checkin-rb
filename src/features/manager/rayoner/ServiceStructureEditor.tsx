import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import type {
  ServiceTemplateRubro,
  ServiceTemplateActivity,
  AuditPhase,
} from '../../../types/serviceTemplate';
import { calculateTemplateTotalHours } from '../../../services/serviceCatalogService';

interface ServiceStructureEditorProps {
  rubros: ServiceTemplateRubro[];
  onChange: (nextRubros: ServiceTemplateRubro[], nextTotalHours: number) => void;
  isExpanded: boolean;
  onToggleExpand: () => void;
  isBlankMode?: boolean;
}

/**
 * Editor interactivo de planeación para Rubros y Actividades en el alta de Nuevo Servicio.
 * Permite agregar, renombrar, reordenar y eliminar rubros, así como agregar, editar inline
 * (procedimiento, PT, fase, horas presupuestadas) y eliminar actividades antes de guardar en Firestore.
 */
export function ServiceStructureEditor({
  rubros,
  onChange,
  isExpanded,
  onToggleExpand,
  isBlankMode = false,
}: ServiceStructureEditorProps) {
  const [expandedRubroKeys, setExpandedRubroKeys] = useState<Set<number>>(new Set());

  const totalActivities = rubros.reduce((acc, r) => acc + (r.activities?.length || 0), 0);
  const totalHours = calculateTemplateTotalHours(rubros);

  const commit = (nextRubros: ServiceTemplateRubro[]) => {
    const normalized = nextRubros.map((r, idx) => ({
      ...r,
      number: isBlankMode ? idx + 1 : r.number,
      activities: (r.activities || []).map((act) => ({
        ...act,
        rubro: r.name,
        rubroNumber: isBlankMode ? idx + 1 : r.number,
      })),
    }));
    const total = calculateTemplateTotalHours(normalized);
    onChange(normalized, total);
  };

  const toggleRubroOpen = (rubroIdx: number) => {
    setExpandedRubroKeys((prev) => {
      const next = new Set(prev);
      if (next.has(rubroIdx)) next.delete(rubroIdx);
      else next.add(rubroIdx);
      return next;
    });
  };

  // 1. Agregar nuevo rubro customizable
  const handleAddRubro = () => {
    const maxNum = rubros.reduce((max, r) => Math.max(max, r.number), -1);
    const nextNum = rubros.length === 0 ? 1 : maxNum + 1;
    const newRubroName = `Nuevo Rubro ${nextNum}`;
    const defaultActivity: ServiceTemplateActivity = {
      activityNumber: totalActivities + 1,
      rubro: newRubroName,
      rubroNumber: nextNum,
      procedimiento: 'Actividad inicial del rubro',
      papelTrabajo: 'Papel de trabajo (PT)',
      fase: 'Previa',
      perfilSugerido: 'Staff',
      budgetedHours: 2,
      unbudgetedHours: 0,
      status: 'pending',
    };
    const nextRubros: ServiceTemplateRubro[] = [
      ...rubros,
      {
        number: nextNum,
        name: newRubroName,
        activities: [defaultActivity],
      },
    ];
    if (!isExpanded) onToggleExpand();
    setExpandedRubroKeys((prev) => new Set(prev).add(nextRubros.length - 1));
    commit(nextRubros);
  };

  // 2. Renombrar rubro
  const handleRenameRubro = (rubroIdx: number, newName: string) => {
    const nextRubros = rubros.map((r, idx) => {
      if (idx !== rubroIdx) return r;
      return {
        ...r,
        name: newName,
        activities: r.activities.map((a) => ({ ...a, rubro: newName })),
      };
    });
    commit(nextRubros);
  };

  // 3. Eliminar rubro
  const handleDeleteRubro = (rubroIdx: number) => {
    const nextRubros = rubros.filter((_, idx) => idx !== rubroIdx);
    setExpandedRubroKeys((prev) => {
      const next = new Set<number>();
      prev.forEach((k) => {
        if (k < rubroIdx) next.add(k);
        else if (k > rubroIdx) next.add(k - 1);
      });
      return next;
    });
    commit(nextRubros);
  };

  // 4. Reordenar rubros (subir / bajar)
  const handleMoveRubro = (rubroIdx: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? rubroIdx - 1 : rubroIdx + 1;
    if (targetIdx < 0 || targetIdx >= rubros.length) return;
    const nextRubros = [...rubros];
    const [moved] = nextRubros.splice(rubroIdx, 1);
    nextRubros.splice(targetIdx, 0, moved);

    // Renumerar respetando 0 si el primero era 0, o secuencial 1..N
    const startsAtZero = nextRubros.some((r) => r.number === 0) && !isBlankMode;
    const reindexed = nextRubros.map((r, idx) => {
      const nextNum = startsAtZero ? idx : idx + 1;
      return {
        ...r,
        number: nextNum,
        activities: r.activities.map((a) => ({ ...a, rubroNumber: nextNum })),
      };
    });

    setExpandedRubroKeys((prev) => {
      const next = new Set<number>();
      prev.forEach((k) => {
        if (k === rubroIdx) next.add(targetIdx);
        else if (k === targetIdx) next.add(rubroIdx);
        else next.add(k);
      });
      return next;
    });

    const total = calculateTemplateTotalHours(reindexed);
    onChange(reindexed, total);
  };

  // 5. Escalar horas totales del rubro desde el input de cabecera
  const handleRubroTotalHoursChange = (rubroIdx: number, newHours: number) => {
    const validHours = Math.max(0, Number(newHours) || 0);
    const nextRubros = rubros.map((r, idx) => {
      if (idx !== rubroIdx) return r;
      if (!r.activities || r.activities.length === 0) return r;
      const currentSum = r.activities.reduce((acc, a) => acc + (a.budgetedHours || 0), 0);
      const updatedActs = r.activities.map((a) => {
        if (currentSum > 0) {
          return {
            ...a,
            budgetedHours: Number(((a.budgetedHours / currentSum) * validHours).toFixed(2)),
          };
        }
        return {
          ...a,
          budgetedHours: Number((validHours / r.activities.length).toFixed(2)),
        };
      });
      return { ...r, activities: updatedActs };
    });
    commit(nextRubros);
  };

  // 6. Agregar actividad dentro de un rubro
  const handleAddActivity = (rubroIdx: number) => {
    const target = rubros[rubroIdx];
    if (!target) return;
    const newAct: ServiceTemplateActivity = {
      activityNumber: totalActivities + 1,
      rubro: target.name,
      rubroNumber: target.number,
      procedimiento: '',
      papelTrabajo: '',
      fase: 'Previa',
      perfilSugerido: 'Staff',
      budgetedHours: 1,
      unbudgetedHours: 0,
      status: 'pending',
    };
    const nextRubros = rubros.map((r, idx) =>
      idx === rubroIdx ? { ...r, activities: [...r.activities, newAct] } : r
    );
    setExpandedRubroKeys((prev) => new Set(prev).add(rubroIdx));
    commit(nextRubros);
  };

  // 7. Editar campos de una actividad inline
  const handleUpdateActivity = (
    rubroIdx: number,
    actIdx: number,
    patch: Partial<ServiceTemplateActivity>
  ) => {
    const nextRubros = rubros.map((r, rIdx) => {
      if (rIdx !== rubroIdx) return r;
      return {
        ...r,
        activities: r.activities.map((a, aIdx) =>
          aIdx === actIdx ? { ...a, ...patch } : a
        ),
      };
    });
    commit(nextRubros);
  };

  // 8. Eliminar actividad
  const handleDeleteActivity = (rubroIdx: number, actIdx: number) => {
    const nextRubros = rubros.map((r, rIdx) => {
      if (rIdx !== rubroIdx) return r;
      return {
        ...r,
        activities: r.activities.filter((_, aIdx) => aIdx !== actIdx),
      };
    });
    commit(nextRubros);
  };

  return (
    <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl p-3 space-y-2.5">
      {/* Resumen superior en una línea + Controles */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 flex-wrap">
          <span className="font-medium text-slate-500 dark:text-slate-400">
            {isBlankMode ? 'Estructura personalizada:' : 'Estructura incluida:'}
          </span>
          <span className="font-bold text-slate-900 dark:text-white tabular-nums">
            {rubros.length} {rubros.length === 1 ? 'Rubro' : 'Rubros'}
          </span>
          <span>•</span>
          <span className="font-bold text-slate-900 dark:text-white tabular-nums">
            {totalActivities} {totalActivities === 1 ? 'Actividad' : 'Actividades'}
          </span>
          <span>•</span>
          <span className="font-bold text-blue-700 dark:text-sky-400 tabular-nums">
            Total: {totalHours.toFixed(1)}h estimadas
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleAddRubro}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-blue-800 dark:text-sky-300 bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-800 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>Agregar Rubro</span>
          </button>

          {rubros.length > 0 && (
            <button
              type="button"
              onClick={onToggleExpand}
              className="text-xs font-semibold text-blue-700 dark:text-sky-400 hover:text-blue-800 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>
                {isExpanded
                  ? `Ocultar estructura (${rubros.length})`
                  : `Editar rubros y actividades (${rubros.length})`}
              </span>
              {isExpanded ? (
                <ChevronDown className="w-3.5 h-3.5 rotate-180 transition-transform" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 transition-transform" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Estado vacío en Servicio en Blanco */}
      {rubros.length === 0 && (
        <div className="text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200/70 dark:border-slate-700/60">
          Sin rubros iniciales. Usa <strong>Agregar Rubro</strong> para estructurar tu plan de trabajo a medida antes de guardar, o continúa directamente para crear un servicio libre.
        </div>
      )}

      {/* Editor Desplegable de Rubros y Actividades */}
      {isExpanded && rubros.length > 0 && (
        <div className="pt-2.5 border-t border-slate-200 dark:border-slate-700 space-y-2 max-h-80 overflow-y-auto pr-1">
          {rubros.map((rubro, rubroIdx) => {
            const isRubroOpen = expandedRubroKeys.has(rubroIdx);
            const rubroHours = Number(
              (rubro.activities || [])
                .reduce((acc, a) => acc + (Number(a.budgetedHours) || 0), 0)
                .toFixed(1)
            );

            return (
              <div
                key={`rubro-${rubroIdx}-${rubro.number}`}
                className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 overflow-hidden"
              >
                {/* Fila Cabecera de Rubro */}
                <div className="flex items-center gap-2 px-2.5 py-2 bg-white dark:bg-slate-900">
                  <button
                    type="button"
                    onClick={() => toggleRubroOpen(rubroIdx)}
                    className="p-1 rounded text-slate-500 hover:text-blue-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                    title={isRubroOpen ? 'Ocultar actividades' : 'Ver y editar actividades del rubro'}
                  >
                    {isRubroOpen ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                  </button>

                  <span className="text-[11px] font-bold text-blue-700 dark:text-sky-400 tabular-nums shrink-0 w-5 text-center">
                    {rubro.number}.
                  </span>

                  {/* Input inline para renombrar rubro */}
                  <input
                    type="text"
                    value={rubro.name}
                    onChange={(e) => handleRenameRubro(rubroIdx, e.target.value)}
                    placeholder="Nombre del rubro..."
                    className="flex-1 min-w-0 px-2 py-1 text-xs font-semibold text-slate-900 dark:text-white bg-transparent hover:bg-slate-50 dark:hover:bg-slate-800/60 focus:bg-white dark:focus:bg-slate-950 border border-transparent hover:border-slate-200 focus:border-blue-700 rounded outline-none transition-colors"
                  />

                  <span className="text-[11px] text-slate-400 tabular-nums shrink-0 hidden sm:inline">
                    {rubro.activities.length} act.
                  </span>

                  {/* Input numérico de horas totales del rubro */}
                  <div className="flex items-center gap-1 shrink-0">
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={rubroHours}
                      onChange={(e) =>
                        handleRubroTotalHoursChange(rubroIdx, parseFloat(e.target.value) || 0)
                      }
                      title="Horas estimadas totales del rubro"
                      className="w-16 px-1.5 py-1 text-right text-xs font-bold border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:border-blue-700 tabular-nums"
                    />
                    <span className="text-[11px] text-slate-500 font-semibold">h</span>
                  </div>

                  {/* Controles de orden y eliminación del rubro */}
                  <div className="flex items-center gap-0.5 shrink-0 pl-1 border-l border-slate-200 dark:border-slate-700">
                    <button
                      type="button"
                      disabled={rubroIdx === 0}
                      onClick={() => handleMoveRubro(rubroIdx, 'up')}
                      className="p-1 text-slate-400 hover:text-blue-700 disabled:opacity-30 rounded transition-colors cursor-pointer"
                      title="Subir orden del rubro"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={rubroIdx === rubros.length - 1}
                      onClick={() => handleMoveRubro(rubroIdx, 'down')}
                      className="p-1 text-slate-400 hover:text-blue-700 disabled:opacity-30 rounded transition-colors cursor-pointer"
                      title="Bajar orden del rubro"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteRubro(rubroIdx)}
                      className="p-1 text-slate-400 hover:text-rose-600 rounded transition-colors cursor-pointer"
                      title="Eliminar rubro"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Lista Editable de Actividades del Rubro */}
                {isRubroOpen && (
                  <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-2.5 space-y-2">
                    {rubro.activities.length === 0 ? (
                      <div className="text-[11px] text-slate-400 text-center py-2">
                        Este rubro no tiene actividades aún.
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {/* Encabezado sutil de columnas */}
                        <div className="hidden sm:grid sm:grid-cols-12 gap-2 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          <span className="col-span-5">Procedimiento</span>
                          <span className="col-span-3">Papel de Trabajo (PT)</span>
                          <span className="col-span-2">Fase</span>
                          <span className="col-span-1 text-right">Hrs</span>
                          <span className="col-span-1 text-right" />
                        </div>

                        {rubro.activities.map((act, actIdx) => (
                          <div
                            key={`act-${rubroIdx}-${actIdx}`}
                            className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center p-1.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-lg"
                          >
                            <input
                              type="text"
                              value={act.procedimiento}
                              onChange={(e) =>
                                handleUpdateActivity(rubroIdx, actIdx, {
                                  procedimiento: e.target.value,
                                })
                              }
                              placeholder="Descripción del procedimiento..."
                              className="sm:col-span-5 px-2 py-1 text-xs text-slate-900 dark:text-slate-100 bg-slate-50/70 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded outline-none focus:border-blue-700"
                            />

                            <input
                              type="text"
                              value={act.papelTrabajo}
                              onChange={(e) =>
                                handleUpdateActivity(rubroIdx, actIdx, {
                                  papelTrabajo: e.target.value,
                                })
                              }
                              placeholder="Papel de trabajo (PT)..."
                              className="sm:col-span-3 px-2 py-1 text-xs text-slate-700 dark:text-slate-300 bg-slate-50/70 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded outline-none focus:border-blue-700"
                            />

                            <select
                              value={act.fase || 'Previa'}
                              onChange={(e) =>
                                handleUpdateActivity(rubroIdx, actIdx, {
                                  fase: e.target.value as AuditPhase,
                                })
                              }
                              className="sm:col-span-2 px-2 py-1 text-xs font-medium text-slate-800 dark:text-slate-200 bg-slate-50/70 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded outline-none focus:border-blue-700 cursor-pointer"
                            >
                              <option value="Previa">Previa</option>
                              <option value="Final">Final</option>
                              <option value="Especialista">Especialista</option>
                            </select>

                            <input
                              type="number"
                              min="0"
                              step="0.5"
                              value={act.budgetedHours}
                              onChange={(e) =>
                                handleUpdateActivity(rubroIdx, actIdx, {
                                  budgetedHours: Math.max(0, parseFloat(e.target.value) || 0),
                                })
                              }
                              className="sm:col-span-1 px-1.5 py-1 text-right text-xs font-bold tabular-nums text-slate-900 dark:text-white bg-slate-50/70 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded outline-none focus:border-blue-700"
                            />

                            <div className="sm:col-span-1 flex justify-end">
                              <button
                                type="button"
                                onClick={() => handleDeleteActivity(rubroIdx, actIdx)}
                                className="p-1 text-slate-400 hover:text-rose-600 rounded transition-colors cursor-pointer"
                                title="Eliminar actividad"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="pt-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleAddActivity(rubroIdx)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-blue-700 dark:text-sky-400 bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 shrink-0" />
                        <span>Agregar Actividad</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
