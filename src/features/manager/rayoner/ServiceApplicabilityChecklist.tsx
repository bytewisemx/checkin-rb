import { useState, useMemo } from 'react';
import { Search, ChevronDown, ChevronRight } from 'lucide-react';

export interface ChecklistActivityItem {
  key: string;
  activityNumber: number;
  procedimiento: string;
  papelTrabajo?: string;
  cuentaContable?: string;
  fase?: string;
  budgetedHours: number;
  isApplicable: boolean;
}

export interface ChecklistRubroGroup {
  key: string;
  number: number;
  name: string;
  activities: ChecklistActivityItem[];
}

interface ServiceApplicabilityChecklistProps {
  groups: ChecklistRubroGroup[];
  onToggleActivity: (activityKey: string, nextApplicable: boolean) => void;
  onToggleRubro: (rubroKey: string, nextApplicable: boolean) => void;
  onToggleAll: (nextApplicable: boolean) => void;
  maxHeightClass?: string;
}

/**
 * Checklist de Aplicabilidad de Actividades (Aplica vs. No Aplica).
 * Reutilizable tanto en el Paso previo a crear un Nuevo Servicio como en el modal
 * "Checklist de Actividades" de un servicio ya creado.
 */
export function ServiceApplicabilityChecklist({
  groups,
  onToggleActivity,
  onToggleRubro,
  onToggleAll,
  maxHeightClass = 'max-h-[52vh]',
}: ServiceApplicabilityChecklistProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'applicable' | 'not_applicable'>('all');
  const [collapsedRubros, setCollapsedRubros] = useState<Set<string>>(new Set());

  const stats = useMemo(() => {
    let totalCount = 0;
    let applicableCount = 0;
    let applicableHours = 0;
    let totalHours = 0;

    groups.forEach((g) => {
      g.activities.forEach((a) => {
        totalCount += 1;
        const hrs = Math.max(0, Number(a.budgetedHours) || 0);
        totalHours += hrs;
        if (a.isApplicable) {
          applicableCount += 1;
          applicableHours += hrs;
        }
      });
    });

    return {
      totalCount,
      applicableCount,
      excludedCount: totalCount - applicableCount,
      applicableHours: Number(applicableHours.toFixed(1)),
      totalHours: Number(totalHours.toFixed(1)),
    };
  }, [groups]);

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return groups
      .map((g) => {
        const matchesRubroName = q ? g.name.toLowerCase().includes(q) : false;
        const activities = g.activities.filter((a) => {
          if (statusFilter === 'applicable' && !a.isApplicable) return false;
          if (statusFilter === 'not_applicable' && a.isApplicable) return false;
          if (!q || matchesRubroName) return true;
          return (
            a.procedimiento.toLowerCase().includes(q) ||
            (a.papelTrabajo || '').toLowerCase().includes(q) ||
            (a.cuentaContable || '').toLowerCase().includes(q)
          );
        });
        return { ...g, activities };
      })
      .filter((g) => g.activities.length > 0);
  }, [groups, searchQuery, statusFilter]);

  const toggleCollapse = (rubroKey: string) => {
    setCollapsedRubros((prev) => {
      const next = new Set(prev);
      if (next.has(rubroKey)) next.delete(rubroKey);
      else next.add(rubroKey);
      return next;
    });
  };

  return (
    <div className="space-y-3">
      {/* 1. Resumen Compacto de Alcance y Horas Aplicables */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 rounded-xl text-xs">
        <div className="flex items-center gap-2 flex-wrap tabular-nums">
          <span className="font-bold text-blue-950 dark:text-white">
            {stats.applicableCount} de {stats.totalCount} actividades aplican
          </span>
          <span className="text-blue-300 dark:text-slate-700">•</span>
          <span className="font-bold text-blue-700 dark:text-sky-400">
            {stats.applicableHours}h presupuestadas
          </span>
          {stats.excludedCount > 0 && (
            <>
              <span className="text-blue-300 dark:text-slate-700">•</span>
              <span className="font-medium text-slate-600 dark:text-slate-400">
                {stats.excludedCount} marcadas como No Aplica
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onToggleAll(true)}
            className="text-[11px] font-semibold text-blue-700 dark:text-sky-400 hover:underline cursor-pointer"
          >
            Marcar todas
          </button>
          <span className="text-slate-300 dark:text-slate-700">|</span>
          <button
            type="button"
            onClick={() => onToggleAll(false)}
            className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:underline cursor-pointer"
          >
            Desmarcar todas
          </button>
        </div>
      </div>

      {/* 2. Buscador Rápido y Filtro por Estado */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar actividad, papel de trabajo (PT) o rubro..."
            className="w-full pl-8.5 pr-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder-slate-400 outline-none focus:border-blue-700 transition-colors"
          />
        </div>

        <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] shrink-0">
          {(
            [
              ['all', 'Todas'],
              ['applicable', 'Aplican'],
              ['not_applicable', 'No Aplican'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setStatusFilter(val)}
              className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                statusFilter === val
                  ? 'bg-white dark:bg-slate-900 text-blue-800 dark:text-sky-400 shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* 3. Lista Agrupada por Rubro con Checkboxes Aplica / No Aplica */}
      <div className={`${maxHeightClass} overflow-y-auto space-y-2.5 pr-1`}>
        {filteredGroups.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
            No se encontraron actividades con el criterio de búsqueda o filtro actual.
          </div>
        ) : (
          filteredGroups.map((group) => {
            const isCollapsed = collapsedRubros.has(group.key);
            const applicableInGroup = group.activities.filter((a) => a.isApplicable).length;
            const groupApplicableHours = Number(
              group.activities
                .filter((a) => a.isApplicable)
                .reduce((acc, a) => acc + (Number(a.budgetedHours) || 0), 0)
                .toFixed(1)
            );
            const cleanRubroTitle = group.name.replace(/^Rubro \d+\s*—\s*/i, '');

            return (
              <div
                key={group.key}
                className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900"
              >
                {/* Cabecera del Rubro */}
                <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => toggleCollapse(group.key)}
                    className="flex items-center gap-2 text-left min-w-0 flex-1 cursor-pointer"
                  >
                    {isCollapsed ? (
                      <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    )}
                    <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {group.number === 0
                        ? '0. Planeación General y Cierre'
                        : `${group.number}. ${cleanRubroTitle}`}
                    </span>
                    <span className="text-[11px] font-semibold text-blue-800 dark:text-sky-400 tabular-nums shrink-0">
                      ({applicableInGroup}/{group.activities.length} • {groupApplicableHours}h)
                    </span>
                  </button>

                  <div className="flex items-center gap-2 text-[11px] shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleRubro(group.key, true)}
                      className="font-semibold text-blue-700 dark:text-sky-400 hover:underline cursor-pointer"
                    >
                      Marcar todo el rubro
                    </button>
                    <span className="text-slate-300 dark:text-slate-700">•</span>
                    <button
                      type="button"
                      onClick={() => onToggleRubro(group.key, false)}
                      className="font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:underline cursor-pointer"
                    >
                      Desmarcar rubro
                    </button>
                  </div>
                </div>

                {/* Filas de Actividades del Rubro */}
                {!isCollapsed && (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {group.activities.map((act) => (
                      <label
                        key={act.key}
                        className={`flex items-center justify-between gap-3 px-3.5 py-2 text-xs transition-colors cursor-pointer ${
                          act.isApplicable
                            ? 'bg-white dark:bg-slate-900 hover:bg-blue-50/30 dark:hover:bg-slate-800/40'
                            : 'bg-slate-50/80 dark:bg-slate-950/50 opacity-70 hover:opacity-100'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <input
                            type="checkbox"
                            checked={act.isApplicable}
                            onChange={(e) => onToggleActivity(act.key, e.target.checked)}
                            className="w-4 h-4 mt-0.5 text-blue-700 rounded border-slate-300 dark:border-slate-600 focus:ring-blue-600 cursor-pointer shrink-0 accent-blue-700"
                          />
                          <div className="min-w-0">
                            <span
                              className={`block leading-snug ${
                                act.isApplicable
                                  ? 'font-semibold text-slate-900 dark:text-slate-100'
                                  : 'font-medium text-slate-500 dark:text-slate-400 line-through'
                              }`}
                            >
                              {act.procedimiento}
                            </span>
                            {(act.papelTrabajo || act.cuentaContable || act.fase) && (
                              <div className="flex items-center gap-2 text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 flex-wrap">
                                {act.papelTrabajo && (
                                  <span className="truncate max-w-[240px]">PT: {act.papelTrabajo}</span>
                                )}
                                {act.fase && (
                                  <>
                                    <span>•</span>
                                    <span className="font-semibold text-slate-600 dark:text-slate-300">
                                      {act.fase}
                                    </span>
                                  </>
                                )}
                                {act.cuentaContable && (
                                  <>
                                    <span>•</span>
                                    <span className="font-mono text-blue-700 dark:text-sky-400">
                                      {act.cuentaContable}
                                    </span>
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="text-xs font-bold tabular-nums text-slate-700 dark:text-slate-300">
                            {Number(act.budgetedHours || 0).toFixed(1)}h
                          </span>
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded border min-w-[66px] text-center ${
                              act.isApplicable
                                ? 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-sky-300 dark:border-blue-800'
                                : 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                            }`}
                          >
                            {act.isApplicable ? 'Aplica' : 'No Aplica'}
                          </span>
                        </div>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
