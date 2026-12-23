import { useState, useEffect } from 'react';
import { X, AlertCircle, Check } from 'lucide-react';
import type { TaskNode } from '../../types/rayoner';
import { formatMinutesSexagesimal } from '../../services/attendanceService';
import { DurationPicker } from '../../components/common/DurationPicker';

interface FinalizeTaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  task: TaskNode | null;
  clientName: string;
  projectName: string;
  currentHours: number;
  allocatedHours: number;
  onConfirmFinalize: (finalHours: number, note?: string) => void;
}

export function FinalizeTaskModal({
  isOpen,
  onClose,
  task,
  clientName,
  projectName,
  currentHours,
  allocatedHours,
  onConfirmFinalize,
}: FinalizeTaskModalProps) {
  const [totalMinutes, setTotalMinutes] = useState<number>(0);
  const [deliveryNote, setDeliveryNote] = useState<string>('');

  const baseMinutes = Math.max(0, Math.round((currentHours || 0) * 60));
  const budgetMinutes = Math.max(0, Math.round((allocatedHours || 0) * 60));

  useEffect(() => {
    if (isOpen && task) {
      setTotalMinutes(Math.max(0, Math.round((currentHours || 0) * 60)));
      setDeliveryNote('');
    }
  }, [isOpen, task, currentHours]);

  if (!isOpen || !task) return null;

  const isOverAllocated = budgetMinutes > 0 && totalMinutes > budgetMinutes;
  const overBudgetMinutes = Math.max(0, totalMinutes - budgetMinutes);

  const handleConfirm = () => {
    const finalHoursDecimal = Number((totalMinutes / 60).toFixed(4));
    onConfirmFinalize(finalHoursDecimal, deliveryNote.trim());
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[170] flex items-center justify-center bg-slate-950/60 backdrop-blur-[1px] p-4 animate-fade-in font-sans antialiased">
      <div className="bg-[#F4F6FA] dark:bg-[#0B0F17] rounded-2xl shadow-2xl overflow-hidden max-w-md w-full flex flex-col animate-scale-up">
        {/* Acento superior fino de 3px */}
        <div className="h-[3px] w-full bg-gradient-to-r from-blue-500 to-indigo-400" />

        {/* Cabecera limpia */}
        <div className="bg-white dark:bg-[#121826] px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100">
            Finalizar Tarea
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
            className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Cuerpo con tarjetas blancas flotantes */}
        <div className="p-5 space-y-4 overflow-y-auto max-h-[75vh]">
          {/* 1. Aviso sutil de irreversibilidad */}
          <div className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/60 dark:border-amber-900/50 text-amber-800 dark:text-amber-300 rounded-lg px-3.5 py-2.5 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0 text-amber-500 mt-0.5" />
            <span>
              Al confirmar, no podrás modificar el tiempo ni reabrir esta tarea.
            </span>
          </div>

          {/* 2. Tarjeta de resumen de la tarea */}
          <div className="bg-white dark:bg-[#121826] rounded-xl p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <p className="text-xs text-slate-400 truncate">
              {clientName} · {projectName}
            </p>
            <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100 leading-snug mt-1">
              {task.name}
            </h4>
            <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">Presupuesto</span>
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md tabular-nums">
                {budgetMinutes > 0 ? formatMinutesSexagesimal(budgetMinutes) : 'Sin límite'}
              </span>
            </div>
          </div>

          {/* 3. Tarjeta de ajuste de tiempo */}
          <div className="bg-white dark:bg-[#121826] rounded-xl p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Tiempo invertido
              </span>
              {isOverAllocated && (
                <span className="text-[11px] font-medium text-rose-600 dark:text-rose-400 tabular-nums">
                  +{formatMinutesSexagesimal(overBudgetMinutes)} sobre presupuesto
                </span>
              )}
            </div>

            <DurationPicker
              totalMinutes={totalMinutes}
              onChange={setTotalMinutes}
              baseMinutes={baseMinutes}
              budgetMinutes={budgetMinutes}
            />
          </div>

          {/* 4. Comentario de cierre (opcional) */}
          <textarea
            rows={2}
            value={deliveryNote}
            onChange={(e) => setDeliveryNote(e.target.value)}
            placeholder="Comentario de cierre (opcional)..."
            className="w-full bg-white dark:bg-[#121826] border border-slate-200/80 dark:border-slate-700 focus:border-blue-400 rounded-xl px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-200 placeholder-slate-400 outline-none transition-colors resize-none"
          />
        </div>

        {/* Pie fijo limpio */}
        <div className="bg-white dark:bg-[#121826] border-t border-slate-100 dark:border-slate-800 px-6 py-3.5 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 px-4 py-2 rounded-lg transition-colors cursor-pointer"
          >
            Cancelar
          </button>

          <button
            type="button"
            onClick={handleConfirm}
            className="bg-blue-500 hover:bg-blue-600 text-white text-xs font-semibold px-4 py-2 rounded-lg shadow-sm inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Confirmar y Finalizar</span>
          </button>
        </div>
      </div>
    </div>
  );
}
