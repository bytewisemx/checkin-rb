import { useState, useMemo } from 'react';
import {
  X,
  Send,
  ExternalLink,
  Calendar,
  MapPin,
  FileEdit,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  RotateCcw,
  Clock,
  Hammer,
  ClipboardCheck,
  Play,
  Pause,
} from 'lucide-react';
import type { TaskNode, TaskNote, TeamMember } from '../../types/rayoner';
import { formatMinutesSexagesimal } from '../../services/attendanceService';
import { useCheckinStore } from '../../store/useCheckinStore';
import { useRayonerStore } from '../../store/useRayonerStore';
import { formatTaskCode, formatDrawerDueDate } from './taskFormatters';

interface TaskDetailDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  task: TaskNode | null;
  companyName: string;
  projectName: string;
  companyLogoUrl?: string;
  allocatedMinutes: number;
  actualMinutes: number;
  isCurrentlyActive: boolean;
  activeSecondsRunning?: number;
  onAddNote: (note: { text: string; linkUrl?: string }) => void;
  onToggleTimer?: () => void;
  onFinalizeTask?: () => void;
  onAdjustTime?: (newMinutes: number, reason: string) => Promise<void> | void;
  canReview?: boolean;
  onFinalizeReview?: () => void;
  onReturnReview?: (reason: string) => Promise<void> | void;
  serviceMembers?: TeamMember[];
  onReassignLead?: (newLeadId: string) => void;
}

function getInitials(name: string): string {
  const parts = (name || 'U').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function getPriorityLabel(priority?: string): { label: string; className: string } {
  switch ((priority || 'medium').toLowerCase()) {
    case 'urgent':
      return { label: 'Urgente', className: 'text-rose-700 dark:text-rose-400/90' };
    case 'high':
      return { label: 'Alta', className: 'text-rose-700 dark:text-rose-400/90' };
    case 'low':
      return { label: 'Baja', className: 'text-slate-500 dark:text-slate-400' };
    default:
      return { label: 'Media', className: 'text-amber-700 dark:text-amber-300/80' };
  }
}

export function TaskDetailDrawer({
  isOpen,
  onClose,
  task,
  companyName,
  projectName,
  allocatedMinutes,
  actualMinutes,
  isCurrentlyActive,
  activeSecondsRunning = 0,
  onAddNote,
  onToggleTimer,
  onFinalizeTask,
  onAdjustTime,
  canReview,
  onFinalizeReview,
  onReturnReview,
  serviceMembers,
  onReassignLead,
}: TaskDetailDrawerProps) {
  const addToast = useCheckinStore((state) => state.addToast);
  const teamMembers = useRayonerStore((state) => state.teamMembers);
  const projects = useRayonerStore((state) => state.projects);

  const [noteText, setNoteText] = useState('');
  const [noteUrl, setNoteUrl] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Estados del formulario de modificación manual de tiempo
  const [isEditingTime, setIsEditingTime] = useState(false);
  const [editHours, setEditHours] = useState(0);
  const [editMins, setEditMins] = useState(0);
  const [editReason, setEditReason] = useState('');
  const [isSavingAdjustment, setIsSavingAdjustment] = useState(false);
  const [showAdjustmentDetails, setShowAdjustmentDetails] = useState(false);

  // Estados para devolver avance con observaciones
  const [isReturningReview, setIsReturningReview] = useState(false);
  const [returnReason, setReturnReason] = useState('');
  const [isSubmittingReturn, setIsSubmittingReturn] = useState(false);

  const involvedMembers = useMemo(() => {
    if (!task) return [];
    const list: { id: string; name: string; taskRole: 'Ejecutor' | 'Apoyo' | 'Revisor' }[] = [];
    const seen = new Set<string>();

    const primaryId = task.leadUserId || task.assignedToId || task.assigned_to || '';
    const primaryMember = teamMembers.find((m) => m.id === primaryId);
    const primaryName =
      task.leadUserName || task.assignedToName || primaryMember?.name || 'Colaborador asignado';

    if (primaryId || primaryName) {
      const key = primaryId || primaryName;
      seen.add(key);
      list.push({ id: key, name: primaryName, taskRole: 'Ejecutor' });
    }

    (task.assignedUserIds || []).forEach((uid) => {
      if (!uid || seen.has(uid)) return;
      seen.add(uid);
      const m = teamMembers.find((item) => item.id === uid);
      if (m) {
        list.push({ id: uid, name: m.name, taskRole: 'Apoyo' });
      }
    });

    const project = projects.find((p) => p.id === task.projectId);
    const reviewerId =
      (task as any).reviewedBy?.uid ||
      project?.leadUserId ||
      (Array.isArray(project?.serviceLeadIds) ? project?.serviceLeadIds[0] : '');
    const reviewerName =
      (task as any).reviewedBy?.name ||
      teamMembers.find((m) => m.id === reviewerId)?.name ||
      '';

    if (reviewerName && !seen.has(reviewerId || reviewerName)) {
      list.push({
        id: reviewerId || reviewerName,
        name: reviewerName,
        taskRole: 'Revisor',
      });
    }

    return list;
  }, [task, teamMembers, projects]);

  if (!isOpen || !task) return null;

  const liveMinutes = isCurrentlyActive ? Math.floor(activeSecondsRunning / 60) : 0;
  const totalDisplayActualMinutes = actualMinutes + liveMinutes;
  const percentConsumed =
    allocatedMinutes > 0
      ? Math.round((totalDisplayActualMinutes / allocatedMinutes) * 100)
      : 0;
  const isOverBudget = allocatedMinutes > 0 && totalDisplayActualMinutes > allocatedMinutes;

  const taskCode = formatTaskCode(task.activityNumber, 1);
  const priorityInfo = getPriorityLabel(task.priority);
  const isCompleted = task.status === 'completed' || task.reviewStatus === 'lead_reviewed';
  const isInReview = task.status === 'review';
  const isInProgress =
    task.status === 'progress' || task.status === 'in_progress' || isCurrentlyActive;

  const readableDueText = formatDrawerDueDate(task.dueDate, isCompleted);
  const notesList: TaskNote[] = Array.isArray(task.notes) ? task.notes : [];
  const handoversList = Array.isArray(task.handoverHistory) ? task.handoverHistory : [];

  const statusIconNode = (() => {
    if (isCompleted) {
      return (
        <span
          title={task.reviewStatus === 'lead_reviewed' ? 'Revisión Finalizada' : 'Finalizada'}
          className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400"
        >
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{task.reviewStatus === 'lead_reviewed' ? 'Revisión Finalizada' : 'Finalizada'}</span>
        </span>
      );
    }
    if (isInReview) {
      return (
        <span
          title="En Revisión"
          className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300"
        >
          <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
          <span>En Revisión</span>
        </span>
      );
    }
    if (isInProgress) {
      return (
        <span
          title="En Proceso"
          className="inline-flex items-center gap-1 text-xs text-blue-700 dark:text-blue-400"
        >
          <Hammer className="w-3.5 h-3.5 shrink-0" />
          <span>En Proceso</span>
        </span>
      );
    }
    return (
      <span
        title="Pendiente"
        className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400"
      >
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>Pendiente</span>
      </span>
    );
  })();

  const handleSubmitNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) return;

    setIsSubmitting(true);
    try {
      onAddNote({
        text: noteText.trim(),
        linkUrl: noteUrl.trim() || undefined,
      });
      setNoteText('');
      setNoteUrl('');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenEditTime = () => {
    setIsEditingTime(true);
    setEditHours(Math.floor(totalDisplayActualMinutes / 60));
    setEditMins(totalDisplayActualMinutes % 60);
    setEditReason('');
  };

  const handleSaveAdjustment = async () => {
    if (!editReason.trim()) {
      addToast('Debes ingresar un motivo obligatorio para el ajuste.', 'error');
      return;
    }

    const newTotalMinutes = Math.max(0, editHours * 60 + editMins);
    setIsSavingAdjustment(true);
    try {
      if (onAdjustTime) {
        await onAdjustTime(newTotalMinutes, editReason.trim());
      }
      setIsEditingTime(false);
    } catch {
      addToast('Error al guardar el ajuste de tiempo.', 'error');
    } finally {
      setIsSavingAdjustment(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-end bg-slate-900/35 backdrop-blur-xs animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white dark:bg-[#0B111E] border-l border-slate-200 dark:border-slate-800 shadow-2xl h-full flex flex-col overflow-hidden animate-slide-left text-slate-900 dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera limpia fija */}
        <div className="flex-shrink-0 px-6 py-5 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-2 min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="font-mono text-[11px] font-medium text-slate-400 dark:text-slate-500 tracking-wide">
                  {taskCode}
                </span>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                {statusIconNode}
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <span className={`text-xs font-medium ${priorityInfo.className}`}>
                  Prioridad {priorityInfo.label}
                </span>
                {isCurrentlyActive && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-blue-50 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300">
                    En vivo
                  </span>
                )}
              </div>

              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                {task.title || task.name}
              </h3>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                {companyName} · {projectName}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar detalle"
              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Cuerpo con scroll fluido */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* 1. Bloque de Progreso y Tiempo (Franja plana, sin cajas dentro de cajas) */}
          <div className="bg-slate-50 dark:bg-white/[0.03] rounded-xl p-4 space-y-3.5">
            <div className="flex items-baseline justify-between gap-3 flex-wrap">
              <div>
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500 block">
                  Tiempo ejercido vs presupuestado
                </span>
                <div className="mt-1 flex items-baseline gap-2 tabular-nums">
                  <span className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {formatMinutesSexagesimal(totalDisplayActualMinutes)}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    /{' '}
                    {allocatedMinutes > 0
                      ? formatMinutesSexagesimal(allocatedMinutes)
                      : 'Sin estimación'}
                  </span>
                  {allocatedMinutes > 0 && (
                    <span
                      className={`text-xs font-medium ${
                        isOverBudget
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      ({percentConsumed}%)
                    </span>
                  )}
                </div>
              </div>

              {onAdjustTime && !isEditingTime && (
                <button
                  type="button"
                  onClick={handleOpenEditTime}
                  className="text-xs font-medium text-blue-800 dark:text-blue-300 hover:text-blue-900 dark:hover:text-blue-200 hover:underline transition-colors cursor-pointer"
                >
                  Ajustar tiempo manualmente
                </button>
              )}
            </div>

            <div className="w-full bg-slate-200/80 dark:bg-white/[0.08] rounded-full h-1.5 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isOverBudget ? 'bg-rose-500' : 'bg-blue-800 dark:bg-blue-500'
                }`}
                style={{ width: `${Math.min(100, Math.max(percentConsumed || 0, 3))}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 pt-0.5">
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>{readableDueText}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>
                  {task.locationMode === 'client_site'
                    ? `Cliente${task.locationAddress ? ` (${task.locationAddress})` : ''}`
                    : 'Oficina'}
                </span>
              </span>
            </div>

            {/* Indicador discreto de ajuste manual */}
            {task.isManuallyModified && task.manualAdjustment && (
              <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.06] text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 font-medium text-[11px]">
                    <FileEdit className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span>Modificado de manera manual</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAdjustmentDetails(!showAdjustmentDetails)}
                    className="text-[11px] font-medium text-blue-800 dark:text-blue-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    <span>{showAdjustmentDetails ? 'Ocultar' : 'Ver motivo'}</span>
                    {showAdjustmentDetails ? (
                      <ChevronUp className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                  </button>
                </div>

                {showAdjustmentDetails && (
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 space-y-1 pt-1">
                    <div className="flex justify-between tabular-nums">
                      <span>Original → Ajustado:</span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {formatMinutesSexagesimal(
                          Math.round(task.manualAdjustment.previousSeconds / 60)
                        )}{' '}
                        →{' '}
                        {formatMinutesSexagesimal(
                          Math.round(task.manualAdjustment.adjustedSeconds / 60)
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Por: {task.manualAdjustment.modifiedByName}</span>
                      <span className="tabular-nums">
                        {new Date(task.manualAdjustment.modifiedAt).toLocaleString('es-MX', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="italic text-slate-700 dark:text-slate-300">
                      "{task.manualAdjustment.reason}"
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Formulario inline para ajuste manual */}
            {isEditingTime && (
              <div className="pt-3 border-t border-slate-200/80 dark:border-white/[0.08] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    Ajustar tiempo invertido
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsEditingTime(false)}
                    className="text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block mb-1">
                      Horas
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={editHours}
                      onChange={(e) => setEditHours(Math.max(0, parseInt(e.target.value, 10) || 0))}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-medium tabular-nums outline-none focus:border-blue-700"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block mb-1">
                      Minutos
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="59"
                      value={editMins}
                      onChange={(e) =>
                        setEditMins(Math.min(59, Math.max(0, parseInt(e.target.value, 10) || 0)))
                      }
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-medium tabular-nums outline-none focus:border-blue-700"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block mb-1">
                    Motivo del ajuste *
                  </label>
                  <textarea
                    rows={2}
                    required
                    placeholder="Ej. Olvidé cambiar de actividad en el cronómetro al revisar balanza..."
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white resize-none outline-none focus:border-blue-700"
                  />
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsEditingTime(false)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/[0.06] rounded-lg transition-colors cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={isSavingAdjustment || !editReason.trim()}
                    onClick={handleSaveAdjustment}
                    className="px-3.5 py-1.5 text-xs font-medium bg-blue-800 hover:bg-blue-900 disabled:opacity-50 text-white rounded-lg transition-colors cursor-pointer"
                  >
                    {isSavingAdjustment ? 'Guardando...' : 'Guardar ajuste'}
                  </button>
                </div>
              </div>
            )}

            {/* Desglose multi-colaborador si aplica */}
            {task.hoursByUser &&
              Object.entries(task.hoursByUser).filter(([, h]) => Number(h) > 0).length > 1 && (
                <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.06] space-y-1 text-[11px]">
                  <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400 block">
                    Horas por colaborador
                  </span>
                  {Object.entries(task.hoursByUser)
                    .filter(([, h]) => Number(h) > 0)
                    .map(([uid, h]) => {
                      const memberName = teamMembers.find((m) => m.id === uid)?.name || uid;
                      return (
                        <div key={uid} className="flex items-center justify-between">
                          <span className="text-slate-600 dark:text-slate-300 truncate">
                            {memberName}
                          </span>
                          <span className="font-medium text-slate-900 dark:text-white tabular-nums">
                            {formatMinutesSexagesimal(Math.round(Number(h) * 60))}
                          </span>
                        </div>
                      );
                    })}
                </div>
              )}
          </div>

          {/* 2. Responsables e Involucrados */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Responsables e involucrados
              </h4>
              {((task as any).fase || (task as any).perfilSugerido) && (
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                  {(task as any).fase || 'Operativa'} · {(task as any).perfilSugerido || 'Staff'}
                </span>
              )}
            </div>

            <div className="divide-y divide-slate-100 dark:divide-white/[0.05]">
              {involvedMembers.map((person) => (
                <div key={person.id} className="py-2 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-full bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-slate-200 text-[10px] font-medium flex items-center justify-center shrink-0">
                      {getInitials(person.name)}
                    </div>
                    <span className="text-sm font-medium text-slate-800 dark:text-slate-200 truncate">
                      {person.name}
                    </span>
                  </div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">
                    {person.taskRole}
                  </span>
                </div>
              ))}
            </div>

            {canReview && serviceMembers && serviceMembers.length > 0 && onReassignLead && (
              <div className="pt-1 flex items-center justify-between gap-3 text-xs">
                <span className="text-slate-500 dark:text-slate-400 shrink-0">
                  Reasignar ejecutor:
                </span>
                <select
                  value={task.leadUserId || task.assignedToId || task.assigned_to || ''}
                  onChange={(e) => {
                    if (e.target.value) onReassignLead(e.target.value);
                  }}
                  className="px-2.5 py-1.5 text-xs bg-slate-100/80 dark:bg-white/[0.04] border border-transparent focus:border-slate-300 dark:focus:border-slate-700 rounded-lg font-medium text-slate-800 dark:text-slate-200 outline-none cursor-pointer"
                >
                  <option value="">-- Sin asignar --</option>
                  {serviceMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.roleTitle || m.role || 'Colaborador'})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* 3. Descripción / Papel de Trabajo / Observaciones */}
          {(task.description ||
            (task as any).papelTrabajo ||
            ((task.status === 'review' || task.status === 'progress' || task.status === 'in_progress') &&
              task.supervisorReviewNote)) && (
            <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <h4 className="text-xs font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Descripción y papel de trabajo
              </h4>

              {task.description && (
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                  {task.description}
                </p>
              )}

              {(task as any).papelTrabajo && (
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Papel de trabajo: <span className="text-slate-700 dark:text-slate-200">{(task as any).papelTrabajo}</span>
                </p>
              )}

              {(task.status === 'review' || task.status === 'progress' || task.status === 'in_progress') &&
                task.supervisorReviewNote && (
                  <div className="border-l-2 border-amber-500/80 pl-3 py-1 text-xs text-amber-800 dark:text-amber-300 space-y-0.5">
                    <span className="font-medium block">Observación de devolución</span>
                    <p className="leading-relaxed">{task.supervisorReviewNote}</p>
                  </div>
                )}
            </div>
          )}

          {/* Formulario Inline para Devolver Avance */}
          {isReturningReview && canReview && onReturnReview && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-white/[0.03] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-900 dark:text-white">
                  Devolver avance para corrección
                </span>
                <button
                  type="button"
                  onClick={() => setIsReturningReview(false)}
                  className="text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <textarea
                rows={2}
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                placeholder="Indica qué ajustes o papeles de trabajo se requieren antes de aprobar..."
                className="w-full text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-slate-900 dark:text-white outline-none focus:border-blue-700 resize-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsReturningReview(false)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/[0.06] rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isSubmittingReturn || !returnReason.trim()}
                  onClick={async () => {
                    if (!returnReason.trim()) return;
                    setIsSubmittingReturn(true);
                    try {
                      await onReturnReview(returnReason.trim());
                      setReturnReason('');
                      setIsReturningReview(false);
                    } finally {
                      setIsSubmittingReturn(false);
                    }
                  }}
                  className="px-3.5 py-1.5 text-xs font-medium text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {isSubmittingReturn ? 'Devolviendo...' : 'Confirmar devolución'}
                </button>
              </div>
            </div>
          )}

          {/* 4. Notas e Historial de Movimientos y Revisión */}
          <div className="space-y-4 pt-2 border-t border-slate-100 dark:border-slate-800">
            <h4 className="text-xs font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Historial de movimientos y notas ({notesList.length})
            </h4>

            <form onSubmit={handleSubmitNote} className="space-y-2">
              <textarea
                rows={2}
                required
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="Agrega una nota de avance o evidencia..."
                className="w-full text-xs bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.06] text-slate-900 dark:text-slate-100 p-2.5 rounded-lg outline-none focus:border-slate-300 dark:focus:border-slate-700 resize-none"
              />
              <div className="flex items-center gap-2">
                <input
                  type="url"
                  value={noteUrl}
                  onChange={(e) => setNoteUrl(e.target.value)}
                  placeholder="Enlace de evidencia (opcional)"
                  className="flex-1 text-xs bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.06] text-slate-900 dark:text-slate-100 px-2.5 py-1.5 rounded-lg outline-none focus:border-slate-300 dark:focus:border-slate-700"
                />
                <button
                  type="submit"
                  disabled={isSubmitting || !noteText.trim()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 dark:bg-white/[0.08] dark:hover:bg-white/[0.14] disabled:opacity-40 text-white text-xs font-medium rounded-lg transition-colors cursor-pointer"
                >
                  <Send className="w-3 h-3" />
                  <span>Registrar</span>
                </button>
              </div>
            </form>

            {/* Línea de tiempo vertical minimalista */}
            {(task.reviewStatus === 'lead_reviewed' || handoversList.length > 0 || notesList.length > 0) ? (
              <div className="border-l border-slate-200 dark:border-slate-800 pl-4 space-y-4 ml-1">
                {task.reviewStatus === 'lead_reviewed' && (
                  <div className="relative space-y-1">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 absolute -left-[20.5px] top-1.5 ring-4 ring-white dark:ring-[#0B111E]" />
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-emerald-700 dark:text-emerald-400">
                        Revisión Finalizada
                      </span>
                      {(task as any).reviewedAt && (
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {new Date((task as any).reviewedAt).toLocaleString('es-MX', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Aprobado por {(task as any).reviewedBy?.name || 'Supervisor'} (
                      {(task as any).reviewedBy?.role || 'supervisor'})
                    </p>
                    {(task as any).reviewNotes && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                        "{(task as any).reviewNotes}"
                      </p>
                    )}
                  </div>
                )}

                {handoversList.map((hEntry) => (
                  <div key={hEntry.handoverId} className="relative space-y-1">
                    <span className="w-2 h-2 rounded-full bg-blue-700 absolute -left-[20.5px] top-1.5 ring-4 ring-white dark:ring-[#0B111E]" />
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        Relevo: {hEntry.fromUserName} → {hEntry.toUserName}
                      </span>
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {new Date(hEntry.date).toLocaleString('es-MX', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {hEntry.notes}
                    </p>
                  </div>
                ))}

                {notesList.map((note) => (
                  <div key={note.id} className="relative space-y-1">
                    <span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-600 absolute -left-[20.5px] top-1.5 ring-4 ring-white dark:ring-[#0B111E]" />
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {note.authorName}
                        {note.authorRole ? (
                          <span className="font-normal text-slate-400"> · {note.authorRole}</span>
                        ) : null}
                      </span>
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {new Date(note.createdAt).toLocaleString('es-MX', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                      {note.text}
                    </p>
                    {note.linkUrl && (
                      <a
                        href={note.linkUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-blue-700 dark:text-blue-400 hover:underline"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Ver enlace de evidencia</span>
                      </a>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400 dark:text-slate-500">
                Sin movimientos o notas registradas todavía.
              </p>
            )}
          </div>
        </div>

        {/* Pie fijo */}
        <div className="flex-shrink-0 px-6 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-white/[0.02] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] rounded-lg transition-colors cursor-pointer"
          >
            Cerrar
          </button>

          <div className="flex items-center gap-2 flex-wrap justify-end">
            {onToggleTimer && !isCompleted && !isInReview && (
              <button
                type="button"
                onClick={onToggleTimer}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 bg-white dark:bg-transparent hover:bg-slate-100 dark:hover:bg-white/[0.06] rounded-lg transition-colors cursor-pointer"
              >
                {isCurrentlyActive ? (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    <span>Pausar cronómetro</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    <span>Iniciar cronómetro</span>
                  </>
                )}
              </button>
            )}

            {onFinalizeTask && !isCompleted && !isInReview && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onFinalizeTask();
                }}
                className="px-4 py-2 bg-blue-800 hover:bg-blue-900 text-white text-xs font-medium rounded-lg transition-colors cursor-pointer"
              >
                Finalizar y enviar a revisión
              </button>
            )}

            {canReview &&
              (task.status === 'review' || task.status === 'completed') &&
              onReturnReview &&
              !isReturningReview && (
                <button
                  type="button"
                  onClick={() => setIsReturningReview(true)}
                  className="px-3.5 py-2 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] text-xs font-medium rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Devolver</span>
                </button>
              )}

            {canReview &&
              (task.status === 'review' || task.status === 'completed') &&
              task.reviewStatus !== 'lead_reviewed' &&
              onFinalizeReview && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onFinalizeReview();
                  }}
                  className="px-4 py-2 bg-blue-800 hover:bg-blue-900 text-white text-xs font-medium rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Finalizar revisión</span>
                </button>
              )}
          </div>
        </div>
      </div>
    </div>
  );
}
