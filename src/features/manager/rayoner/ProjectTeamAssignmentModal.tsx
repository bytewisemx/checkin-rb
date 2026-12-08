import { useState, useMemo } from 'react';
import { X, Search, Check, UserPlus, ShieldCheck } from 'lucide-react';
import { useRayonerStore } from '../../../store/useRayonerStore';
import { useCheckinStore } from '../../../store/useCheckinStore';
import { normalizeRole } from '../../../services/rbac';
import { MemberHandoverModal } from './MemberHandoverModal';
import type { Project, TeamMember } from '../../../types/rayoner';

interface ProjectTeamAssignmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: Project | null;
}

export function ProjectTeamAssignmentModal({
  isOpen,
  onClose,
  project,
}: ProjectTeamAssignmentModalProps) {
  const { teamMembers, tasks, assignments, updateProject, setAssignmentsForTask } = useRayonerStore();
  const addToast = useCheckinStore((state) => state.addToast);
  const user = useCheckinStore((state) => state.user);

  const [searchQuery, setSearchQuery] = useState('');

  // Regla directiva: Exclusión total de Socio, Gerente, RH y TI en el equipo operativo.
  // Socio y Gerente tienen visualización, supervisión y acceso ejecutivo por default (no se asignan manualmente).
  const eligibleTeamMembers = useMemo(() => {
    return teamMembers.filter((m) => {
      const r = normalizeRole(m.role);
      const rawRole = (m.role || '').toLowerCase();
      const title = (m.roleTitle || '').toLowerCase();
      const email = (m.email || '').toLowerCase();
      const name = (m.name || '').toLowerCase();

      const isSocio =
        r === 'Socio' ||
        rawRole.includes('socio') ||
        rawRole.includes('partner') ||
        title.includes('socio') ||
        title.includes('partner') ||
        email.includes('socio.') ||
        name.includes('socio');

      const isGerente =
        r === 'Gerente' ||
        rawRole.includes('gerent') ||
        rawRole.includes('manager') ||
        title.includes('gerent') ||
        title.includes('manager') ||
        email.includes('gerente.') ||
        name.includes('gerente');

      const isRH =
        r === 'RH' ||
        rawRole.includes('rh') ||
        rawRole.includes('recursos') ||
        title.includes('rh') ||
        title.includes('recursos') ||
        email.includes('rh.');

      const isTI =
        r === 'TI' ||
        rawRole.includes('ti') ||
        rawRole.includes('tecnolog') ||
        rawRole.includes('sistemas') ||
        rawRole.includes('admin') ||
        title.includes('ti') ||
        title.includes('tecnolog') ||
        title.includes('sistemas') ||
        title.includes('admin') ||
        email.includes('ti.');

      return !isSocio && !isGerente && !isRH && !isTI;
    });
  }, [teamMembers]);

  // Identificar los IDs de los usuarios actualmente asignados a este proyecto (solo participantes operativos)
  const currentAssignedIds = useMemo(() => {
    if (!project) return new Set<string>();
    const eligibleIds = new Set(eligibleTeamMembers.map((m) => m.id));
    const ids = new Set<string>();

    (project.assignedUserIds || []).forEach((id) => {
      if (eligibleIds.has(id)) ids.add(id);
    });

    // Incluir al líder si es operativo elegible
    if (project.leadUserId && eligibleIds.has(project.leadUserId)) {
      ids.add(project.leadUserId);
    }

    // Incluir a los asignados a tareas del proyecto si son elegibles
    const projectTasks = tasks.filter((t) => t.projectId === project.id);
    projectTasks.forEach((t) => {
      if (t.assigned_to && eligibleIds.has(t.assigned_to)) ids.add(t.assigned_to);
      const taskAssignees = assignments.filter((a) => a.taskId === t.id);
      taskAssignees.forEach((a) => {
        if (eligibleIds.has(a.userId)) ids.add(a.userId);
      });
    });

    return ids;
  }, [project, tasks, assignments, eligibleTeamMembers]);

  const [selectedUserIds, setSelectedUserIds] = useState<Set<string>>(new Set());
  const [serviceLeadIds, setServiceLeadIds] = useState<Set<string>>(new Set());
  const [supervisedByMap, setSupervisedByMap] = useState<Record<string, string>>({});
  const [handoverTargetMember, setHandoverTargetMember] = useState<TeamMember | null>(null);

  // Sincronizar al abrir el modal con el proyecto seleccionado
  const [lastProjectId, setLastProjectId] = useState<string | null>(null);
  if (project && project.id !== lastProjectId) {
    setLastProjectId(project.id);
    setSelectedUserIds(new Set(currentAssignedIds));
    const initialLeads = new Set<string>(
      Array.isArray(project.serviceLeadIds) && project.serviceLeadIds.length > 0
        ? project.serviceLeadIds
        : project.leadUserId
        ? [project.leadUserId]
        : []
    );
    setServiceLeadIds(initialLeads);
    setSupervisedByMap(project.supervisedByMap ? { ...project.supervisedByMap } : {});
  }

  const filteredMembers = useMemo(() => {
    return eligibleTeamMembers.filter((m) => {
      const q = searchQuery.toLowerCase();
      return (
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        (m.roleTitle && m.roleTitle.toLowerCase().includes(q))
      );
    });
  }, [eligibleTeamMembers, searchQuery]);

  if (!isOpen || !project) return null;

  const handleToggleUser = (memberId: string) => {
    setSelectedUserIds((prev) => {
      const next = new Set(prev);
      if (next.has(memberId)) {
        // No permitir revocar al líder principal desde este modal si es el único
        if (memberId === project.leadUserId && next.size === 1) {
          addToast('El responsable del proyecto debe permanecer asignado.', 'error');
          return prev;
        }
        next.delete(memberId);
        setServiceLeadIds((prevLeads) => {
          const nextLeads = new Set(prevLeads);
          nextLeads.delete(memberId);
          return nextLeads;
        });
        setSupervisedByMap((prevMap) => {
          const nextMap = { ...prevMap };
          delete nextMap[memberId];
          Object.keys(nextMap).forEach((k) => {
            if (nextMap[k] === memberId) delete nextMap[k];
          });
          return nextMap;
        });
      } else {
        next.add(memberId);
        const defaultLead = Array.from(serviceLeadIds)[0] || project.leadUserId || '';
        if (defaultLead && defaultLead !== memberId) {
          setSupervisedByMap((prevMap) => ({ ...prevMap, [memberId]: prevMap[memberId] || defaultLead }));
        }
      }
      return next;
    });
  };

  const handleToggleServiceLead = (memberId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!selectedUserIds.has(memberId)) {
      setSelectedUserIds((prev) => new Set(prev).add(memberId));
    }
    setServiceLeadIds((prev) => {
      const next = new Set(prev);
      if (next.has(memberId)) {
        if (next.size <= 1) {
          addToast('El servicio debe conservar al menos un Encargado operativo.', 'info');
          return prev;
        }
        next.delete(memberId);
      } else {
        next.add(memberId);
        // Un Encargado no se supervisa a sí mismo
        setSupervisedByMap((prevMap) => {
          const nextMap = { ...prevMap };
          if (nextMap[memberId] === memberId) delete nextMap[memberId];
          return nextMap;
        });
      }
      return next;
    });
  };

  const handleSave = () => {
    const assignedArray = Array.from(selectedUserIds);
    const assignedEmails = assignedArray
      .map((id) => teamMembers.find((m) => m.id === id)?.email?.trim().toLowerCase() || '')
      .filter(Boolean);

    const validLeads = Array.from(serviceLeadIds).filter((id) => selectedUserIds.has(id));
    if (validLeads.length === 0 && project.leadUserId && selectedUserIds.has(project.leadUserId)) {
      validLeads.push(project.leadUserId);
    }

    const cleanSupervisedMap: Record<string, string> = {};
    assignedArray.forEach((uid) => {
      const assignedLead = supervisedByMap[uid];
      if (assignedLead && validLeads.includes(assignedLead) && assignedLead !== uid) {
        cleanSupervisedMap[uid] = assignedLead;
      } else if (!validLeads.includes(uid) && validLeads[0]) {
        cleanSupervisedMap[uid] = validLeads[0];
      }
    });

    updateProject(project.id, {
      assignedUserIds: assignedArray,
      assignedToIds: assignedArray,
      assignedUserEmails: Array.from(new Set(assignedEmails)),
      serviceLeadIds: validLeads,
      supervisedByMap: cleanSupervisedMap,
    });

    // Asegurar que si hay tareas en el proyecto, los colaboradores asignados tengan visibilidad
    const projectTasks = tasks.filter((t) => t.projectId === project.id);
    if (projectTasks.length > 0) {
      const primaryTask = projectTasks[0];
      const existingTaskAssignments = assignments.filter((a) => a.taskId === primaryTask.id);
      
      const updatedTaskAssignments = [...existingTaskAssignments];
      assignedArray.forEach((userId) => {
        if (!updatedTaskAssignments.some((a) => a.userId === userId)) {
          const member = teamMembers.find((m) => m.id === userId);
          if (member) {
            updatedTaskAssignments.push({
              id: `asg-${Date.now()}-${userId}`,
              taskId: primaryTask.id,
              userId: member.id,
              userName: member.name,
              userRoleTitle: member.roleTitle || 'Colaborador',
              allocatedHours: Math.round(primaryTask.plannedHours / Math.max(assignedArray.length, 1)) || 5,
              blockOnLimit: false,
            });
          }
        }
      });
      setAssignmentsForTask(primaryTask.id, updatedTaskAssignments, user?.id, user?.name);
    }

    addToast(`Equipo asignado actualizado (${assignedArray.length} participantes).`, 'success');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        data-tour="assign-members-modal"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-5 animate-scale-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera sin iconos decorativos */}
        <div className="flex items-start justify-between">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-400">
              Gestión de Equipo del Proyecto
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-1">
              {project.name}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {project.code} • Asigna o revoca participantes operativos (supervisores y colaboradores).
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-white p-1 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Banner Institucional: Acceso Directivo por Defecto */}
        <div className="flex items-start gap-2.5 px-3.5 py-2.5 bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/60 rounded-xl text-xs text-blue-900 dark:text-blue-200">
          <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
          <span className="leading-snug">
            <strong>Acceso Directivo por Defecto:</strong> Los perfiles de <strong>Socio</strong> y <strong>Gerente</strong> visualizan, supervisan y pueden registrar horas en todos los proyectos automáticamente sin requerir asignación manual en este modal.
          </span>
        </div>

        {/* Buscador de Colaboradores */}
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por nombre, cargo o correo..."
            className="w-full pl-9 pr-4 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 placeholder-slate-400 outline-none focus:border-blue-700 transition"
          />
        </div>

        {/* Lista de Colaboradores y Designación de Encargados */}
        <div className="max-h-80 overflow-y-auto space-y-2 pr-1 no-scrollbar">
          {filteredMembers.map((member: TeamMember) => {
            const isAssigned = selectedUserIds.has(member.id);
            const isEncargado = isAssigned && serviceLeadIds.has(member.id);
            const isLeader = member.id === project.leadUserId;
            const isReadOnlyHistorical =
              !isAssigned &&
              Array.isArray(project.readonlyHistoricalUserIds) &&
              project.readonlyHistoricalUserIds.includes(member.id);
            const photo = (member as any).photoURL || (member as any).avatarUrl;
            const availableLeadsForMember = Array.from(serviceLeadIds).filter(
              (lid) => lid !== member.id && selectedUserIds.has(lid)
            );

            return (
              <div
                key={member.id}
                onClick={() => handleToggleUser(member.id)}
                className={`p-3 rounded-xl border transition-all cursor-pointer space-y-2.5 ${
                  isAssigned
                    ? 'border-blue-200 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/30'
                    : 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/60 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 font-bold text-xs flex items-center justify-center shrink-0 border border-blue-200 dark:border-blue-900/60 overflow-hidden select-none">
                      {photo ? (
                        <img
                          src={photo}
                          referrerPolicy="no-referrer"
                          className="w-full h-full rounded-full object-cover"
                          alt={member.name}
                        />
                      ) : (
                        member.name
                          .split(' ')
                          .map((n) => n[0])
                          .slice(0, 2)
                          .join('')
                          .toUpperCase()
                      )}
                    </div>

                    <div className="text-left min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                          {member.name}
                        </span>
                        {isEncargado && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-700 text-white">
                            Encargado
                          </span>
                        )}
                        {isLeader && !isEncargado && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">
                            Responsable
                          </span>
                        )}
                        {isReadOnlyHistorical && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                            Solo lectura histórica
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-400 dark:text-slate-500 block truncate">
                        {member.roleTitle || member.team || 'Colaborador'} • {member.email}
                      </span>
                    </div>
                  </div>

                  <div className="shrink-0">
                    {isAssigned ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-700 text-white text-xs font-semibold shadow-xs">
                        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                        Asignado
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 text-xs font-medium hover:border-blue-400">
                        <UserPlus className="w-3.5 h-3.5" />
                        Asignar
                      </span>
                    )}
                  </div>
                </div>

                {/* Configuración Operativa del Encargado, Supervisión Directa y Relevo */}
                {isAssigned && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-blue-200/60 dark:border-blue-900/40"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => handleToggleServiceLead(member.id, e)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                          isEncargado
                            ? 'bg-blue-800 text-white border-blue-800 hover:bg-blue-900'
                            : 'bg-white dark:bg-slate-800 text-blue-800 dark:text-sky-300 border-blue-300 dark:border-blue-800 hover:bg-blue-50'
                        }`}
                      >
                        {isEncargado ? 'Quitar Encargado' : 'Designar Encargado'}
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setHandoverTargetMember(member);
                        }}
                        className="text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-lg hover:bg-blue-100 dark:bg-blue-950/40 dark:text-sky-300 dark:border-blue-800 dark:hover:bg-blue-900/60 transition-colors cursor-pointer"
                      >
                        Relevar / Traspasar
                      </button>
                    </div>

                    {!isEncargado && availableLeadsForMember.length > 0 && (
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <span className="text-slate-500 dark:text-slate-400 font-medium">Revisado por:</span>
                        <select
                          value={supervisedByMap[member.id] || availableLeadsForMember[0] || ''}
                          onChange={(e) =>
                            setSupervisedByMap((prev) => ({ ...prev, [member.id]: e.target.value }))
                          }
                          className="px-2 py-1 text-[11px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-blue-700 cursor-pointer"
                        >
                          {availableLeadsForMember.map((lid) => {
                            const leadObj = teamMembers.find((tm) => tm.id === lid);
                            return (
                              <option key={lid} value={lid}>
                                {leadObj?.name || 'Encargado'}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {filteredMembers.length === 0 && (
            <p className="text-center text-xs text-slate-400 py-6">
              No se encontraron participantes operativos con ese criterio.
            </p>
          )}
        </div>

        {/* Resumen y Acciones */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>
              {selectedUserIds.size} de {eligibleTeamMembers.length} participantes operativos seleccionados
            </span>
            {Array.isArray(project.handoverHistory) && project.handoverHistory.length > 0 && (
              <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-800 border border-blue-200 dark:bg-blue-950/40 dark:text-sky-300 dark:border-blue-800">
                {project.handoverHistory.length}{' '}
                {project.handoverHistory.length === 1 ? 'relevo registrado' : 'relevos registrados'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg shadow-sm transition-colors cursor-pointer"
            >
              Guardar Asignaciones
            </button>
          </div>
        </div>
      </div>

      {/* Modal de Traspaso / Relevo de Colaborador */}
      {handoverTargetMember && (
        <MemberHandoverModal
          isOpen={Boolean(handoverTargetMember)}
          onClose={() => setHandoverTargetMember(null)}
          project={project}
          outgoingMember={handoverTargetMember}
          eligibleReplacements={eligibleTeamMembers}
          onHandoverCompleted={(updatedProject) => {
            setSelectedUserIds(new Set(updatedProject.assignedUserIds || []));
            setServiceLeadIds(new Set(updatedProject.serviceLeadIds || []));
            setSupervisedByMap({ ...(updatedProject.supervisedByMap || {}) });
            setHandoverTargetMember(null);
          }}
        />
      )}
    </div>
  );
}
