import { useState, useEffect, useMemo } from 'react';
import {
  X,
  Check,
  Trash2,
  Sparkles,
  UserCheck,
  Users,
  Plus,
  ShieldCheck,
  ArrowRight,
  ArrowLeft,
} from 'lucide-react';
import { useRayonerStore } from '../../../store/useRayonerStore';
import { useCheckinStore } from '../../../store/useCheckinStore';
import { canCreateOrManageCompanies } from '../../../services/companyService';
import { normalizeRole } from '../../../services/rbac';
import type { Project } from '../../../types/rayoner';
import { TimeInputSexagesimal } from '../../../components/common/TimeInputSexagesimal';
import { CreateCompanyModal } from './CreateCompanyModal';
import { ServiceStructureEditor } from './ServiceStructureEditor';
import {
  ServiceApplicabilityChecklist,
  type ChecklistRubroGroup,
} from './ServiceApplicabilityChecklist';
import {
  getServiceCatalog,
  SERVICE_AUDITORIA_ESTADOS_FINANCIEROS_2026,
  SERVICE_DICTAMEN_FISCAL_IMSS,
  SERVICE_REVISION_LIMITADA,
  SERVICE_CONSULTORIA_CONTROL_INTERNO,
  calculateTemplateTotalHours,
} from '../../../services/serviceCatalogService';

// Etiquetas de enfoque para el Catálogo de Servicios
const CATALOG_ITEM_BADGES: Record<string, string> = {
  [SERVICE_AUDITORIA_ESTADOS_FINANCIEROS_2026]: 'NIA / Integral',
  [SERVICE_DICTAMEN_FISCAL_IMSS]: 'Fiscal / IMSS',
  [SERVICE_REVISION_LIMITADA]: 'Financiero',
  [SERVICE_CONSULTORIA_CONTROL_INTERNO]: 'COSO / TI',
};

// Formatea el nombre sugerido evitando duplicar el año (ej: "Auditoría de Estados Financieros 2026")
function formatSuggestedServiceName(templateName: string): string {
  if (/\b20\d{2}\b/.test(templateName)) {
    return templateName;
  }
  return `${templateName} ${new Date().getFullYear()}`;
}
import type {
  ServiceTemplate,
  ServiceTemplateRubro,
  ServiceTemplateActivity,
} from '../../../types/serviceTemplate';

interface RayonerProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId?: string | null;
  initialClientId?: string | null;
}

export function RayonerProjectModal({
  isOpen,
  onClose,
  projectId,
  initialClientId,
}: RayonerProjectModalProps) {
  const {
    projects,
    clients,
    tasks,
    teamMembers,
    addProject,
    addProjectWithActivities,
    updateProject,
    deleteProject,
  } = useRayonerStore();

  const user = useCheckinStore((state) => state.user);
  const addToast = useCheckinStore((state) => state.addToast);
  const canCreateCompany = canCreateOrManageCompanies(user?.role);

  const [isQuickCompanyOpen, setIsQuickCompanyOpen] = useState(false);

  const existingProject = projectId ? projects.find((p) => p.id === projectId) : null;
  const isEditing = !!existingProject;

  // Control de Pasos: 1 = Definición y Estructura, 2 = Equipo y Asignación, 3 = Checklist de Aplicabilidad (Opcional)
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1);

  // Modalidad: Catálogo de Servicios vs Nuevo Servicio en Blanco
  const [creationMode, setCreationMode] = useState<'catalog' | 'blank'>('catalog');
  const [catalogServices, setCatalogServices] = useState<ServiceTemplate[]>([]);
  const [selectedCatalogId, setSelectedCatalogId] = useState<string>(
    SERVICE_AUDITORIA_ESTADOS_FINANCIEROS_2026
  );
  const [catalogRubros, setCatalogRubros] = useState<ServiceTemplateRubro[]>([]);
  const [showRubrosEstimation, setShowRubrosEstimation] = useState(false);

  // Paso 1: Campos del Servicio
  const [clientId, setClientId] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [deadline, setDeadline] = useState('');
  const [totalBudgetHours, setTotalBudgetHours] = useState(226.2);
  const [notes, setNotes] = useState('');
  const [isActive, setIsActive] = useState(true);

  // Paso 2: Asignación de Equipo Obligatorio + Rol Operativo Encargado (`serviceLeadIds` y `supervisedByMap`)
  const [leadUserId, setLeadUserId] = useState<string>(''); // Encargado Principal del Servicio (Obligatorio)
  const [secondMemberId, setSecondMemberId] = useState<string>(''); // Segundo Colaborador (Obligatorio)
  const [additionalMemberIds, setAdditionalMemberIds] = useState<string[]>([]); // Colaboradores Adicionales
  const [extraServiceLeadIds, setExtraServiceLeadIds] = useState<string[]>([]); // Otros integrantes designados como Encargado
  const [supervisedByMap, setSupervisedByMap] = useState<Record<string, string>>({}); // { colaboradorUid: encargadoUid }

  const currentNormRole = normalizeRole(user?.role);
  const isCurrentUserSupervisor = currentNormRole === 'Supervisor';

  // Cargar Catálogo Oficial de Servicios desde Firestore al abrir
  useEffect(() => {
    if (!isOpen) return;
    void getServiceCatalog().then((services) => {
      setCatalogServices(services);
      const initialSrv =
        services.find((s) => s.id === SERVICE_AUDITORIA_ESTADOS_FINANCIEROS_2026) ||
        services[0];
      if (initialSrv && !isEditing) {
        setSelectedCatalogId(initialSrv.id);
        setCatalogRubros(JSON.parse(JSON.stringify(initialSrv.rubros)));
        setTotalBudgetHours(initialSrv.totalBudgetHours || 226.2);
        if (!name) {
          setName(formatSuggestedServiceName(initialSrv.name));
        }
      }
    });
  }, [isOpen, isEditing]);

  // Sincronizar formulario al abrir o cambiar de proyecto
  useEffect(() => {
    if (!isOpen) return;
    setCurrentStep(1);
    if (existingProject) {
      setClientId(existingProject.clientId);
      setName(existingProject.name);
      setCode(existingProject.code);
      setDeadline(existingProject.deadline || new Date().toISOString().split('T')[0]);
      setTotalBudgetHours(existingProject.totalBudgetHours || 60);
      setNotes(existingProject.notes || '');
      setIsActive(existingProject.isActive ?? true);
      setCreationMode('blank');
      setLeadUserId(existingProject.leadUserId || '');
      const existingLeads = Array.isArray(existingProject.serviceLeadIds)
        ? existingProject.serviceLeadIds.filter((id) => id && id !== existingProject.leadUserId)
        : [];
      setExtraServiceLeadIds(existingLeads);
      setSupervisedByMap(existingProject.supervisedByMap ? { ...existingProject.supervisedByMap } : {});

      const assigned = existingProject.assignedUserIds || [];
      if (assigned.length > 0) {
        const firstColab = assigned.find((id) => id !== existingProject.leadUserId);
        setSecondMemberId(firstColab || assigned[0] || '');
        setAdditionalMemberIds(
          assigned.filter(
            (id) => id !== existingProject.leadUserId && id !== firstColab
          )
        );
      } else {
        setSecondMemberId('');
        setAdditionalMemberIds([]);
      }
    } else {
      const defaultClientId = initialClientId || clients[0]?.id || '';
      setClientId(defaultClientId);
      setCode(`PRJ-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`);

      // Fecha límite sugerida: 45 días para auditoría
      const nextMonth = new Date();
      nextMonth.setDate(nextMonth.getDate() + 45);
      setDeadline(nextMonth.toISOString().split('T')[0]);
      setNotes('');
      setIsActive(true);

      // Si el creador es Supervisor, queda automáticamente como líder operativo del servicio
      const selfAsSupervisor = isCurrentUserSupervisor && user?.id
        ? teamMembers.find((m) => m.id === user.id || (user.email && m.email.toLowerCase() === user.email.toLowerCase()))
        : null;

      const defaultLeader =
        selfAsSupervisor ||
        teamMembers.find((m) => normalizeRole(m.role) === 'Supervisor') ||
        teamMembers.find((m) => normalizeRole(m.role) === 'Gerente') ||
        teamMembers.find((m) => normalizeRole(m.role) === 'Colaborador');
      const resolvedLeaderId = isCurrentUserSupervisor && user?.id
        ? (selfAsSupervisor?.id || user.id)
        : (defaultLeader?.id || user?.id || '');

      const defaultColab = teamMembers.find(
        (m) =>
          normalizeRole(m.role) === 'Colaborador' && m.id !== resolvedLeaderId
      );

      setLeadUserId(resolvedLeaderId);
      setSecondMemberId(defaultColab?.id || '');
      setAdditionalMemberIds([]);
      setExtraServiceLeadIds([]);
      setSupervisedByMap(
        defaultColab?.id && resolvedLeaderId
          ? { [defaultColab.id]: resolvedLeaderId }
          : {}
      );
    }
  }, [existingProject?.id, initialClientId, isOpen]);

  // Al cambiar el servicio seleccionado en el Catálogo de Servicios
  const handleSelectCatalogService = (serviceId: string) => {
    setSelectedCatalogId(serviceId);
    setCreationMode('catalog');
    const srv = catalogServices.find((s) => s.id === serviceId);
    if (srv) {
      const clonedRubros = JSON.parse(JSON.stringify(srv.rubros));
      setCatalogRubros(clonedRubros);
      const totalH = calculateTemplateTotalHours(clonedRubros);
      setTotalBudgetHours(totalH);
      setName(formatSuggestedServiceName(srv.name));
    }
  };

  // Actualización en vivo de rubros y actividades desde el editor de planeación
  const handleStructureChange = (
    nextRubros: ServiceTemplateRubro[],
    nextTotalHours: number
  ) => {
    setCatalogRubros(nextRubros);
    setTotalBudgetHours(nextTotalHours);
  };

  // Mapeo de rubros a estructura del Checklist de Aplicabilidad (Paso 3)
  const checklistGroups = useMemo<ChecklistRubroGroup[]>(() => {
    let seq = 0;
    return catalogRubros.map((r, rIdx) => ({
      key: `r-${rIdx}`,
      number: r.number,
      name: r.name,
      activities: (r.activities || []).map((act, aIdx) => {
        seq += 1;
        return {
          key: `r-${rIdx}__a-${aIdx}`,
          activityNumber: act.activityNumber || seq,
          procedimiento: act.procedimiento || 'Actividad sin título',
          papelTrabajo: act.papelTrabajo,
          cuentaContable: act.cuentaContable,
          fase: act.fase,
          budgetedHours: Number(act.budgetedHours) || 0,
          isApplicable: act.isApplicable !== false,
        };
      }),
    }));
  }, [catalogRubros]);

  const plannedActivitiesTotal = useMemo(
    () => catalogRubros.reduce((acc, r) => acc + (r.activities?.length || 0), 0),
    [catalogRubros]
  );

  const applicableActivitiesTotal = useMemo(
    () =>
      catalogRubros.reduce(
        (acc, r) =>
          acc + (r.activities || []).filter((a) => a.isApplicable !== false).length,
        0
      ),
    [catalogRubros]
  );

  const handleChecklistToggleActivity = (activityKey: string, nextApplicable: boolean) => {
    const match = /^r-(\d+)__a-(\d+)$/.exec(activityKey);
    if (!match) return;
    const rIdx = Number(match[1]);
    const aIdx = Number(match[2]);
    setCatalogRubros((prev) => {
      const next = prev.map((r, ri) => {
        if (ri !== rIdx) return r;
        return {
          ...r,
          activities: r.activities.map((a, ai) =>
            ai === aIdx ? { ...a, isApplicable: nextApplicable } : a
          ),
        };
      });
      setTotalBudgetHours(calculateTemplateTotalHours(next));
      return next;
    });
  };

  const handleChecklistToggleRubro = (rubroKey: string, nextApplicable: boolean) => {
    const match = /^r-(\d+)$/.exec(rubroKey);
    if (!match) return;
    const rIdx = Number(match[1]);
    setCatalogRubros((prev) => {
      const next = prev.map((r, ri) =>
        ri === rIdx
          ? { ...r, activities: r.activities.map((a) => ({ ...a, isApplicable: nextApplicable })) }
          : r
      );
      setTotalBudgetHours(calculateTemplateTotalHours(next));
      return next;
    });
  };

  const handleChecklistToggleAll = (nextApplicable: boolean) => {
    setCatalogRubros((prev) => {
      const next = prev.map((r) => ({
        ...r,
        activities: r.activities.map((a) => ({ ...a, isApplicable: nextApplicable })),
      }));
      setTotalBudgetHours(calculateTemplateTotalHours(next));
      return next;
    });
  };

  const handleOpenChecklistStep = () => {
    if (!leadUserId) {
      addToast('Debes asignar un Encargado del Servicio antes de abrir el checklist.', 'error');
      return;
    }
    if (!secondMemberId) {
      addToast('Debes asignar al menos un Segundo Colaborador operativo antes de abrir el checklist.', 'error');
      return;
    }
    setCurrentStep(3);
  };

  // Si aún no había empresa seleccionada y aparece la primera, seleccionarla
  useEffect(() => {
    if (isOpen && !isEditing && !clientId && clients.length > 0) {
      setClientId(clients[0].id);
    }
  }, [isOpen, isEditing, clientId, clients]);

  // Autogenerar código sugerido si cambia el nombre del proyecto
  const handleAutoGenerateCode = () => {
    const selectedClient = clients.find((c) => c.id === clientId);
    const clientPrefix = selectedClient
      ? selectedClient.name.substring(0, 3).toUpperCase()
      : 'CLI';
    const words = name.trim().split(' ').filter(Boolean);
    const namePrefix =
      words.length >= 2
        ? words.slice(0, 2).map((w) => w[0].toUpperCase()).join('')
        : 'PRJ';
    const year = new Date().getFullYear();
    setCode(`${namePrefix}-${year}-${clientPrefix}`);
  };

  // -------------------------------------------------------------
  // Listas de Miembros Filtradas para el Paso 2
  // -------------------------------------------------------------
  // Socio Institucional (vinculado automáticamente)
  const socioMember = useMemo(() => {
    return (
      teamMembers.find(
        (m) =>
          normalizeRole(m.role) === 'Socio' ||
          (m.roleTitle || '').toLowerCase().includes('socio') ||
          (m.email || '').toLowerCase().includes('socio.')
      ) || null
    );
  }, [teamMembers]);

  // Candidatos para Encargado del Servicio: designación operativa que puede asumir Colaborador, Supervisor (o Gerente)
  const eligibleLeaders = useMemo(() => {
    const filtered = teamMembers.filter((m) => {
      const r = normalizeRole(m.role);
      const title = (m.roleTitle || '').toLowerCase();
      const rawRole = (m.role || '').toLowerCase();
      const isRH = r === 'RH' || rawRole.includes('rh') || title.includes('recursos');
      const isTI = r === 'TI' || rawRole.includes('ti') || title.includes('tecnolog');
      const isSocio = r === 'Socio' || rawRole.includes('socio');
      return !isRH && !isTI && !isSocio;
    });
    // Garantizar que si el usuario actual es Supervisor y aún no aparece en teamMembers, pueda seleccionarse
    if (isCurrentUserSupervisor && user?.id && !filtered.some((m) => m.id === user.id)) {
      return [
        {
          id: user.id,
          name: user.name || 'Supervisor',
          email: user.email || '',
          role: 'Supervisor' as const,
          roleTitle: 'Supervisor',
          team: user.team || '',
          status: 'active' as const,
          workedMinutesToday: 0,
          isLate: false,
          minutesLate: 0,
          allowedClientIds: [],
        },
        ...filtered,
      ];
    }
    return filtered;
  }, [teamMembers, isCurrentUserSupervisor, user]);

  // Candidatos para Segundo Colaborador y Adicionales (Operativos, excluye RH y TI)
  const eligibleOperativeMembers = useMemo(() => {
    return teamMembers.filter((m) => {
      const r = normalizeRole(m.role);
      const rawRole = (m.role || '').toLowerCase();
      const title = (m.roleTitle || '').toLowerCase();
      const isRH = r === 'RH' || rawRole.includes('rh') || title.includes('recursos');
      const isTI = r === 'TI' || rawRole.includes('ti') || title.includes('tecnolog');
      const isSocio = r === 'Socio' || rawRole.includes('socio');

      return !isRH && !isTI && !isSocio;
    });
  }, [teamMembers]);

  // Colaboradores operativos disponibles para segundo colaborador (excluye al líder elegido)
  const secondMemberOptions = useMemo(() => {
    return eligibleOperativeMembers.filter((m) => m.id !== leadUserId);
  }, [eligibleOperativeMembers, leadUserId]);

  // Colaboradores operativos disponibles para miembros adicionales
  const additionalMemberOptions = useMemo(() => {
    const selectedSet = new Set([leadUserId, secondMemberId, ...additionalMemberIds]);
    return eligibleOperativeMembers.filter((m) => !selectedSet.has(m.id));
  }, [eligibleOperativeMembers, leadUserId, secondMemberId, additionalMemberIds]);

  const handleAddAdditionalMember = () => {
    const nextAvailable = additionalMemberOptions[0];
    if (nextAvailable) {
      setAdditionalMemberIds((prev) => [...prev, nextAvailable.id]);
    } else {
      addToast('No hay más colaboradores operativos disponibles para asignar.', 'info');
    }
  };

  const handleRemoveAdditionalMember = (indexToRemove: number) => {
    setAdditionalMemberIds((prev) => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const handleUpdateAdditionalMember = (indexToUpdate: number, newId: string) => {
    setAdditionalMemberIds((prev) => {
      const updated = [...prev];
      updated[indexToUpdate] = newId;
      return updated;
    });
  };

  // -------------------------------------------------------------
  // Navegación de Pasos
  // -------------------------------------------------------------
  const handleProceedToStep2 = (e: React.FormEvent) => {
    e.preventDefault();

    if (!name.trim()) {
      addToast('El nombre del proyecto o servicio es obligatorio.', 'error');
      return;
    }
    if (!clientId) {
      addToast('Debes seleccionar una empresa o cliente para este servicio.', 'error');
      return;
    }
    if (!code.trim()) {
      addToast('El código del proyecto es obligatorio.', 'error');
      return;
    }
    if (!deadline) {
      addToast('La fecha límite de entrega es obligatoria.', 'error');
      return;
    }

    setCurrentStep(2);
  };

  if (!isOpen) return null;

  // -------------------------------------------------------------
  // Guardado Final (Paso 2 Confirmado)
  // -------------------------------------------------------------
  const handleFinalSave = (e: React.FormEvent) => {
    e.preventDefault();

    if (!leadUserId) {
      addToast('Debes asignar un Encargado del Servicio (Supervisor o Gerente).', 'error');
      return;
    }

    if (!secondMemberId) {
      addToast('Debes asignar al menos un Segundo Colaborador operativo.', 'error');
      return;
    }

    const leadMember = teamMembers.find((m) => m.id === leadUserId);
    const secondMember = teamMembers.find((m) => m.id === secondMemberId);

    const leadName = leadMember
      ? leadMember.name.trim()
      : 'Encargado';
    const secondName = secondMember
      ? secondMember.name.trim()
      : 'Colaborador';

    // Lista consolidada de Encargados operativos (`serviceLeadIds`)
    const consolidatedServiceLeadIds = Array.from(
      new Set(
        [
          leadUserId,
          ...(isCurrentUserSupervisor && user?.id ? [user.id] : []),
          ...extraServiceLeadIds.filter((id) =>
            [secondMemberId, ...additionalMemberIds].includes(id)
          ),
        ].filter(Boolean)
      )
    );

    // Lista consolidada de participantes operativos asignados
    const allAssignedIds = Array.from(
      new Set(
        [
          leadUserId,
          ...(isCurrentUserSupervisor && user?.id ? [user.id] : []),
          secondMemberId,
          ...additionalMemberIds,
          ...consolidatedServiceLeadIds,
        ].filter(Boolean)
      )
    );

    // Mapa limpio de supervisión (`supervisedByMap`): cada colaborador no-encargado apunta a un Encargado válido
    const cleanSupervisedMap: Record<string, string> = {};
    allAssignedIds.forEach((memberId) => {
      if (memberId === leadUserId) return;
      const chosenLead = supervisedByMap[memberId];
      if (chosenLead && consolidatedServiceLeadIds.includes(chosenLead) && chosenLead !== memberId) {
        cleanSupervisedMap[memberId] = chosenLead;
      } else if (!consolidatedServiceLeadIds.includes(memberId) && leadUserId) {
        cleanSupervisedMap[memberId] = leadUserId;
      }
    });

    const plannedMinutes = Math.max(
      0,
      Math.round((Number(totalBudgetHours) || 0) * 60)
    );

    const selectedCatalogItem = catalogServices.find((s) => s.id === selectedCatalogId);
    const isUsingCatalog = !isEditing && creationMode === 'catalog';
    const resolvedPartnerId = socioMember?.id || user?.socioId || user?.partnerId || '';
    const resolvedSupervisorId = isCurrentUserSupervisor && user?.id
      ? user.id
      : leadUserId;

    const projectPayload: Omit<Project, 'id'> = {
      clientId,
      name: name.trim(),
      code: code.trim().toUpperCase() || `PRJ-${Date.now()}`,
      leadUserId,
      leadUserName: leadName,
      managerId: currentNormRole === 'Gerente' && user?.id ? user.id : leadUserId,
      managerName: currentNormRole === 'Gerente' && user?.name ? user.name : leadName,
      partnerId: resolvedPartnerId,
      supervisorId: resolvedSupervisorId,
      createdBy: existingProject?.createdBy || user?.id || leadUserId,
      serviceLeadIds: consolidatedServiceLeadIds,
      supervisedByMap: cleanSupervisedMap,
      deadline,
      totalBudgetHours: Number((plannedMinutes / 60).toFixed(4)),
      plannedMinutes,
      notes: notes.trim(),
      isActive,
      assignedUserIds: allAssignedIds,
      assignedToIds: allAssignedIds,
      templateId: isUsingCatalog ? selectedCatalogId : undefined,
      templateName: isUsingCatalog ? selectedCatalogItem?.name : undefined,
      isFromTemplate: isUsingCatalog,
    };

    const flatPlannedActivities = catalogRubros.flatMap((r) =>
      (r.activities || []).map((act) => ({
        ...act,
        rubro: r.name.trim() || `Rubro ${r.number}`,
        rubroNumber: r.number,
        procedimiento: (act.procedimiento || '').trim() || 'Actividad del servicio',
        papelTrabajo: (act.papelTrabajo || '').trim() || 'Papel de trabajo (PT)',
      }))
    );

    if (isEditing && existingProject) {
      updateProject(existingProject.id, projectPayload);
      addToast(`Servicio "${name.trim()}" actualizado con éxito`, 'success');
    } else if (flatPlannedActivities.length > 0) {
      // Auto-asignación a todas las actividades planeadas (tanto desde Catálogo como desde Servicio en Blanco customizado)
      const flatActivities: ServiceTemplateActivity[] = flatPlannedActivities.map((act, index) => {
        const isLeadLevel = act.perfilSugerido === 'Gerente';
        const assignedLeadId = isLeadLevel ? leadUserId : secondMemberId;
        const assignedLeadName = isLeadLevel ? leadName : secondName;

        return {
          ...act,
          activityNumber: index + 1,
          assignedUserIds: allAssignedIds,
          leadUserId: assignedLeadId,
          leadUserName: assignedLeadName,
          status: 'pending',
        } as ServiceTemplateActivity & { leadUserName: string };
      });

      addProjectWithActivities(projectPayload, flatActivities);
      const excludedCount = flatActivities.filter((a) => a.isApplicable === false).length;
      addToast(
        excludedCount > 0
          ? `Servicio "${name.trim()}" creado con ${flatActivities.length - excludedCount} actividades aplicables (${excludedCount} excluidas como No Aplica).`
          : `Servicio "${name.trim()}" creado con ${catalogRubros.length} rubros y ${flatActivities.length} actividades configuradas.`,
        'success'
      );
    } else {
      addProject(projectPayload);
      addToast(`Servicio en blanco "${name.trim()}" creado con éxito.`, 'success');
    }

    onClose();
  };

  const handleDelete = () => {
    if (!existingProject) return;
    const projectTasksCount = tasks.filter(
      (t) => t.projectId === existingProject.id
    ).length;
    const confirmMsg =
      projectTasksCount > 0
        ? `¿Estás seguro de eliminar el servicio "${existingProject.name}"? Se eliminarán también sus ${projectTasksCount} actividades asociadas.`
        : `¿Estás seguro de eliminar el servicio "${existingProject.name}"?`;

    if (window.confirm(confirmMsg)) {
      deleteProject(existingProject.id);
      addToast('Servicio eliminado con éxito', 'info');
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-fade-in">
      <div
        className={`bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full ${
          (showRubrosEstimation && currentStep === 1) || currentStep === 3
            ? 'max-w-4xl'
            : 'max-w-2xl'
        } max-h-[90vh] overflow-hidden border border-slate-200 dark:border-slate-800 flex flex-col transition-all`}
      >
        {/* Cabecera del Modal con Navegación de Pasos */}
        <div className="shrink-0 px-6 py-4.5 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                {isEditing ? 'Gestión de Servicio' : 'Nuevo Servicio'}
              </span>
              {!isEditing && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300">
                  {currentStep === 3
                    ? 'Checklist de Alcance'
                    : `Paso ${currentStep} de 2`}
                </span>
              )}
            </div>
            <h3 className="font-bold text-slate-900 dark:text-white text-base tracking-tight mt-0.5">
              {currentStep === 1
                ? isEditing
                  ? 'Editar Parámetros del Servicio'
                  : 'Nuevo Servicio'
                : currentStep === 2
                ? 'Paso 2: Equipo y Asignación Inicial'
                : 'Checklist de Aplicabilidad de Actividades'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {currentStep === 1
                ? 'Define la empresa, el tipo de servicio y personaliza rubros, actividades y horas.'
                : currentStep === 2
                ? 'Asigna al Encargado del Servicio y al equipo operativo. Luego podrás depurar el checklist o crear el servicio directamente.'
                : 'Marca qué actividades aplican a este cliente. Las marcadas como No Aplica se ocultarán del tablero y no sumarán horas.'}
            </p>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* ------------------------------------------------------------- */}
        {/* PASO 1: DEFINICIÓN DEL SERVICIO Y CATÁLOGO */}
        {/* ------------------------------------------------------------- */}
        {currentStep === 1 && (
          <form onSubmit={handleProceedToStep2} className="p-6 space-y-5 overflow-y-auto flex-1">
            {/* Modalidad: Catálogo de Servicios (Rediseño Compacto: Bloque A y Bloque B) */}
            {!isEditing && (
              <div className="space-y-3">
                {/* Bloque A: Lista Seleccionable Compacta (Filas de 1 línea) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider block">
                      Catálogo de Servicios de la Firma
                    </label>
                    <span className="text-[11px] text-slate-400 font-medium">
                      Selecciona una plantilla o servicio en blanco
                    </span>
                  </div>

                  <div className="divide-y divide-slate-200 dark:divide-slate-700 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-white dark:bg-slate-850 shadow-xs">
                    {/* Filas 1 a 4: Plantillas Institucionales */}
                    {catalogServices.map((srv) => {
                      const isSelected = creationMode === 'catalog' && selectedCatalogId === srv.id;
                      const rubrosCount = srv.rubros?.length || 0;
                      const activitiesCount = srv.totalActivities || (srv.rubros ? srv.rubros.reduce((acc, r) => acc + (r.activities?.length || 0), 0) : 0);
                      const displayHours = Number(
                        isSelected
                          ? totalBudgetHours
                          : (srv.totalBudgetHours || calculateTemplateTotalHours(srv.rubros))
                      ).toFixed(1);
                      const badgeText = CATALOG_ITEM_BADGES[srv.id] || 'Oficial';

                      return (
                        <div
                          key={srv.id}
                          onClick={() => handleSelectCatalogService(srv.id)}
                          className={`flex items-center gap-2.5 py-2.5 px-3.5 transition-all cursor-pointer ${isSelected
                            ? 'bg-blue-50/80 dark:bg-blue-950/40 border-l-4 border-l-blue-700'
                            : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                            }`}
                        >
                          {/* Radio indicador */}
                          <div
                            className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-colors ${isSelected
                              ? 'border-blue-700 bg-blue-700 text-white'
                              : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                              }`}
                          >
                            {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                          </div>

                          {/* Nombre del Servicio */}
                          <span
                            className={`text-xs truncate ${isSelected
                              ? 'text-blue-950 dark:text-blue-100 font-semibold'
                              : 'text-slate-800 dark:text-slate-200 font-medium'
                              }`}
                          >
                            {srv.name}
                          </span>

                          {/* Etiqueta corta de enfoque */}
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-300 shrink-0">
                            {badgeText}
                          </span>

                          {/* Métricas alineadas a la derecha */}
                          <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0 ml-auto">
                            <span>{rubrosCount} rubros</span>
                            <span>•</span>
                            <span>{activitiesCount} act.</span>
                            <span>•</span>
                            <span
                              className={`font-bold ${isSelected ? 'text-blue-700 dark:text-sky-400' : 'text-slate-700 dark:text-slate-300'
                                }`}
                            >
                              {displayHours}h
                            </span>
                          </div>
                        </div>
                      );
                    })}

                    {/* Fila 5: Servicio en Blanco (Personalizado) */}
                    {(() => {
                      const isBlankSelected = creationMode === 'blank';
                      return (
                        <div
                          onClick={() => {
                            setCreationMode('blank');
                            setSelectedCatalogId('blank');
                            setCatalogRubros([]);
                            setTotalBudgetHours(60);
                            setName('');
                          }}
                          className={`flex items-center gap-2.5 py-2.5 px-3.5 transition-all cursor-pointer ${isBlankSelected
                            ? 'bg-blue-50/80 dark:bg-blue-950/40 border-l-4 border-l-blue-700'
                            : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                            }`}
                        >
                          {/* Radio indicador */}
                          <div
                            className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-colors ${isBlankSelected
                              ? 'border-blue-700 bg-blue-700 text-white'
                              : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                              }`}
                          >
                            {isBlankSelected && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                          </div>

                          {/* Nombre del Servicio */}
                          <span
                            className={`text-xs truncate ${isBlankSelected
                              ? 'text-blue-950 dark:text-blue-100 font-semibold'
                              : 'text-slate-800 dark:text-slate-200 font-medium'
                              }`}
                          >
                            Servicio en Blanco (Personalizado)
                          </span>

                          {/* Etiqueta corta de enfoque */}
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 shrink-0">
                            0 actividades
                          </span>

                          {/* Métricas alineadas a la derecha */}
                          <span className="text-xs text-slate-500 dark:text-slate-400 font-medium ml-auto">
                            Personalizable
                          </span>
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {/* Bloque B: Editor Interactivo de Planeación (Rubros y Actividades 100% Customizables) */}
                <ServiceStructureEditor
                  rubros={catalogRubros}
                  onChange={handleStructureChange}
                  isExpanded={showRubrosEstimation}
                  onToggleExpand={() => setShowRubrosEstimation((prev) => !prev)}
                  isBlankMode={creationMode === 'blank'}
                />
              </div>
            )}

            {/* Fila 1: Empresa y Código */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
              {/* Empresa / Cliente Asignado */}
              <div className="sm:col-span-7">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Empresa / Cliente Asignado *
                  </label>
                  {canCreateCompany && (
                    <button
                      type="button"
                      onClick={() => setIsQuickCompanyOpen(true)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      <span>Registrar empresa</span>
                    </button>
                  )}
                </div>
                {clients.length === 0 ? (
                  <div className="w-full px-3.5 py-2 text-xs bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl text-slate-500 flex items-center justify-between gap-2">
                    <span>No hay empresas registradas aún.</span>
                    {canCreateCompany && (
                      <button
                        type="button"
                        onClick={() => setIsQuickCompanyOpen(true)}
                        className="inline-flex items-center text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer shrink-0"
                      >
                        Registrar empresa
                      </button>
                    )}
                  </div>
                ) : (
                  <select
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    required
                    className="w-full px-3.5 py-2 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700 outline-none"
                  >
                    <option value="">-- Seleccionar empresa --</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.code ? `(${c.code})` : c.taxId ? `(${c.taxId})` : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Código del Servicio */}
              <div className="sm:col-span-5">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Código del Servicio *
                  </label>
                  <button
                    type="button"
                    onClick={handleAutoGenerateCode}
                    className="text-[10px] font-semibold text-blue-700 dark:text-blue-400 hover:underline flex items-center cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3 mr-0.5" />
                    Sugerir
                  </button>
                </div>
                <input
                  type="text"
                  required
                  placeholder="AUD-2026-01"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  className="w-full px-3.5 py-2 text-xs bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl font-sans font-medium tabular-nums text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700 outline-none"
                />
              </div>
            </div>

            {/* Fila 2: Nombre del Servicio */}
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                Nombre del Servicio *
              </label>
              <input
                type="text"
                required
                placeholder="Ej. Auditoría de Estados Financieros 2026 / Dictamen Fiscal"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3.5 py-2.5 text-xs bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700 outline-none"
              />
            </div>

            {/* Fila 3: Fecha Límite y Horas Presupuestadas */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                  Fecha Límite / Entrega *
                </label>
                <input
                  type="date"
                  required
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  className="w-full px-3.5 py-2 text-xs bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700 outline-none"
                />
              </div>

              <div>
                <TimeInputSexagesimal
                  label="Total de Horas Estimadas *"
                  totalHours={totalBudgetHours}
                  onChange={(newH) => setTotalBudgetHours(newH)}
                />
              </div>
            </div>

            {/* Fila 4: Notas */}
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                Notas u Observaciones del Proyecto
              </label>
              <textarea
                rows={2}
                placeholder="Alcance operativo, requerimientos técnicos o instrucciones al equipo..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3.5 py-2 text-xs bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700 outline-none resize-none"
              />
            </div>

            {/* Fila 5: Estado Activo / Inactivo */}
            <div className="p-3 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
                  Proyecto Activo
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Solo se puede registrar tiempo en proyectos activos.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsActive(!isActive)}
                className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors duration-200 cursor-pointer ${isActive ? 'bg-blue-700' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
              >
                <div
                  className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ${isActive ? 'translate-x-5' : 'translate-x-0'
                    }`}
                />
              </button>
            </div>

            {/* Botones de Navegación del Paso 1 */}
            <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800">
              {isEditing ? (
                <button
                  type="button"
                  onClick={handleDelete}
                  className="flex items-center text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/30 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5 mr-1" />
                  Eliminar Servicio
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
              )}

              <button
                type="submit"
                className="flex items-center px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl shadow-sm transition-all cursor-pointer gap-1.5"
              >
                <span>Continuar a Asignación de Equipo</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        )}

        {/* ------------------------------------------------------------- */}
        {/* PASO 2: EQUIPO Y ASIGNACIÓN INICIAL */}
        {/* ------------------------------------------------------------- */}
        {currentStep === 2 && (
          <form onSubmit={handleFinalSave} className="p-6 space-y-5 overflow-y-auto flex-1">
            {/* Tarjeta de Resumen del Servicio */}
            <div className="flex items-center justify-between p-3.5 bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/50 rounded-xl">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                  {code} • {name}
                </span>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  {catalogRubros.length > 0
                    ? `${catalogRubros.length} rubros • ${catalogRubros.reduce((acc, r) => acc + r.activities.length, 0)} actividades planeadas`
                    : 'Servicio en blanco (0 actividades iniciales)'}{' '}
                  • Entrega: {deadline}
                </p>
              </div>
              <span className="text-xs font-bold text-blue-800 dark:text-blue-300 px-2.5 py-1 bg-white dark:bg-slate-800 border border-blue-200 dark:border-blue-800 rounded-lg">
                {totalBudgetHours}h estimadas
              </span>
            </div>

            {/* 1. Socio Institucional (Automático) */}
            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 font-bold text-xs flex items-center justify-center border border-blue-200 dark:border-blue-900">
                  SP
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      {socioMember ? socioMember.name : 'Socio Prueba (Institucional)'}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300">
                      <ShieldCheck className="w-3 h-3" />
                      Acceso Directivo por Defecto
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5">
                    {socioMember?.email || 'socio.prueba@russellbedford.mx'} • Supervisión ejecutiva y firma
                  </span>
                </div>
              </div>
            </div>

            {/* 2. Encargado Principal del Servicio (Obligatorio — Colaborador o Supervisor) */}
            <div className="p-4 bg-white dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  <span>Encargado del Servicio * (Atributo Operativo)</span>
                </label>
                <span className="text-[10px] font-semibold text-blue-700 dark:text-sky-400 uppercase tracking-wider">
                  Colaborador o Supervisor
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                Designación operativa en este servicio. Puede revisar papeles de trabajo (PT), aprobar/devolver avances y reasignar responsables.
              </p>
              <select
                value={leadUserId}
                onChange={(e) => setLeadUserId(e.target.value)}
                required
                className="w-full px-3.5 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700 outline-none"
              >
                <option value="">-- Seleccionar Encargado del Servicio --</option>
                {eligibleLeaders.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.roleTitle || m.role}) • {m.email}
                  </option>
                ))}
              </select>
              {isCurrentUserSupervisor && (
                <p className="text-[11px] text-blue-800 dark:text-sky-300 bg-blue-50/70 dark:bg-blue-950/40 px-2.5 py-1.5 rounded-lg border border-blue-200/70 dark:border-blue-900">
                  Al crear como Supervisor, quedarás vinculado como líder operativo junto con el Socio institucional.
                </p>
              )}
            </div>

            {/* 3. Segundo Colaborador (Obligatorio - mínimo 1) */}
            <div className="p-4 bg-white dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  <span>Segundo Colaborador * (Obligatorio - mínimo 1)</span>
                </label>
                <span className="text-[10px] font-bold text-blue-700 dark:text-blue-400 uppercase tracking-wider">
                  Responsable Inicial de Actividades
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                Colaborador operativo que ejecutará los procedimientos sustantivos y quedará como Responsable por defecto de las actividades generadas.
              </p>
              <select
                value={secondMemberId}
                onChange={(e) => {
                  const newId = e.target.value;
                  setSecondMemberId(newId);
                  if (newId && leadUserId) {
                    setSupervisedByMap((prev) => ({ ...prev, [newId]: prev[newId] || leadUserId }));
                  }
                }}
                required
                className="w-full px-3.5 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-600/20 focus:border-blue-700 outline-none"
              >
                <option value="">-- Seleccionar Segundo Colaborador --</option>
                {secondMemberOptions.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.roleTitle || m.role}) • {m.email}
                  </option>
                ))}
              </select>

              {secondMemberId && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-700/60">
                  <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={extraServiceLeadIds.includes(secondMemberId)}
                      onChange={(e) => {
                        setExtraServiceLeadIds((prev) =>
                          e.target.checked
                            ? Array.from(new Set([...prev, secondMemberId]))
                            : prev.filter((id) => id !== secondMemberId)
                        );
                      }}
                      className="w-3.5 h-3.5 text-blue-700 rounded border-slate-300 cursor-pointer"
                    />
                    <span>Designar también como Encargado en este servicio</span>
                  </label>

                  {!extraServiceLeadIds.includes(secondMemberId) && (
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span className="text-slate-500">Revisado por:</span>
                      <select
                        value={supervisedByMap[secondMemberId] || leadUserId}
                        onChange={(e) =>
                          setSupervisedByMap((prev) => ({ ...prev, [secondMemberId]: e.target.value }))
                        }
                        className="px-2 py-1 text-[11px] bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg font-medium text-slate-800 dark:text-slate-100 outline-none focus:border-blue-700"
                      >
                        {Array.from(new Set([leadUserId, ...extraServiceLeadIds].filter(Boolean))).map((lid) => {
                          const lObj = eligibleLeaders.find((m) => m.id === lid);
                          return (
                            <option key={lid} value={lid}>
                              {lObj?.name || 'Encargado'}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 4. Colaboradores Adicionales (Opcional) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Colaboradores Adicionales y Esquema de Supervisión (Opcional)
                </label>
                <button
                  type="button"
                  onClick={handleAddAdditionalMember}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Añadir otro colaborador</span>
                </button>
              </div>

              {additionalMemberIds.length === 0 ? (
                <div className="p-3 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                  No se han agregado colaboradores adicionales. Puedes sumar más integrantes según el tamaño del encargo.
                </div>
              ) : (
                <div className="space-y-2">
                  {additionalMemberIds.map((memberId, idx) => {
                    const isExtraLead = Boolean(memberId && extraServiceLeadIds.includes(memberId));
                    const availableLeadsForRow = Array.from(
                      new Set([leadUserId, ...extraServiceLeadIds].filter((id) => id && id !== memberId))
                    );
                    return (
                      <div
                        key={idx}
                        className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 space-y-2"
                      >
                        <div className="flex items-center gap-2">
                          <select
                            value={memberId}
                            onChange={(e) => handleUpdateAdditionalMember(idx, e.target.value)}
                            className="flex-1 px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 outline-none focus:border-blue-700"
                          >
                            <option value="">-- Seleccionar colaborador --</option>
                            {eligibleOperativeMembers
                              .filter(
                                (m) =>
                                  m.id === memberId ||
                                  (m.id !== leadUserId &&
                                    m.id !== secondMemberId &&
                                    !additionalMemberIds.includes(m.id))
                              )
                              .map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name} ({m.roleTitle || m.role}) • {m.email}
                                </option>
                              ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => handleRemoveAdditionalMember(idx)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg transition-colors cursor-pointer"
                            title="Remover de la cuadrilla"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        {memberId && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-700/60">
                            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={isExtraLead}
                                onChange={(e) => {
                                  setExtraServiceLeadIds((prev) =>
                                    e.target.checked
                                      ? Array.from(new Set([...prev, memberId]))
                                      : prev.filter((id) => id !== memberId)
                                  );
                                }}
                                className="w-3.5 h-3.5 text-blue-700 rounded border-slate-300 cursor-pointer"
                              />
                              <span>Designar como Encargado</span>
                            </label>

                            {!isExtraLead && availableLeadsForRow.length > 0 && (
                              <div className="flex items-center gap-1.5 text-[11px]">
                                <span className="text-slate-500">Revisado por:</span>
                                <select
                                  value={supervisedByMap[memberId] || leadUserId}
                                  onChange={(e) =>
                                    setSupervisedByMap((prev) => ({ ...prev, [memberId]: e.target.value }))
                                  }
                                  className="px-2 py-1 text-[11px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg font-medium text-slate-800 dark:text-slate-100 outline-none focus:border-blue-700"
                                >
                                  {availableLeadsForRow.map((lid) => {
                                    const lObj = eligibleLeaders.find((m) => m.id === lid);
                                    return (
                                      <option key={lid} value={lid}>
                                        {lObj?.name || 'Encargado'}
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
                </div>
              )}
            </div>

            {/* Aviso de Auto-Asignación */}
            <div className="p-3 bg-blue-50/60 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 rounded-xl text-xs text-blue-900 dark:text-blue-200 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
              <span className="leading-snug">
                Al confirmar, el sistema vinculará a los participantes seleccionados en <strong>todas las actividades generadas</strong> del servicio y establecerá al Segundo Colaborador como el <strong>Responsable</strong> inicial, pudiendo reasignar actividades individualmente en cualquier momento.
              </span>
            </div>

            {/* Botones de Navegación del Paso 2 (Opción de Checklist o Creación Directa) */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-4 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setCurrentStep(1)}
                className="flex items-center justify-center px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Volver al Paso 1</span>
              </button>

              <div className="flex flex-wrap items-center justify-end gap-2">
                {!isEditing && plannedActivitiesTotal > 0 && (
                  <button
                    type="button"
                    onClick={handleOpenChecklistStep}
                    className="px-3.5 py-2 border border-blue-300 text-blue-800 hover:bg-blue-50 dark:border-blue-700 dark:text-sky-300 dark:hover:bg-blue-950/40 bg-white dark:bg-slate-900 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                  >
                    Configurar Checklist de Actividades
                  </button>
                )}

                <button
                  type="submit"
                  className="flex items-center px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg shadow-sm transition-all cursor-pointer gap-1.5"
                >
                  <Check className="w-4 h-4 stroke-[2.5]" />
                  <span>
                    {isEditing
                      ? 'Guardar Cambios del Servicio'
                      : plannedActivitiesTotal > 0
                      ? 'Omitir Checklist y Crear Servicio'
                      : 'Crear Servicio'}
                  </span>
                </button>
              </div>
            </div>
          </form>
        )}

        {/* ------------------------------------------------------------- */}
        {/* PASO 3 (OPCIONAL): CHECKLIST DE APLICABILIDAD DE ACTIVIDADES */}
        {/* ------------------------------------------------------------- */}
        {currentStep === 3 && !isEditing && (
          <form onSubmit={handleFinalSave} className="p-6 space-y-4 overflow-y-auto flex-1">
            <ServiceApplicabilityChecklist
              groups={checklistGroups}
              onToggleActivity={handleChecklistToggleActivity}
              onToggleRubro={handleChecklistToggleRubro}
              onToggleAll={handleChecklistToggleAll}
              maxHeightClass="max-h-[48vh]"
            />

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-4 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setCurrentStep(2)}
                className="flex items-center justify-center px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Volver al Paso 2</span>
              </button>

              <div className="flex items-center justify-end gap-2">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums hidden sm:inline">
                  {applicableActivitiesTotal} aplicables • {totalBudgetHours.toFixed(1)}h
                </span>
                <button
                  type="submit"
                  className="flex items-center px-4.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg shadow-sm transition-all cursor-pointer gap-1.5"
                >
                  <Check className="w-4 h-4 stroke-[2.5]" />
                  <span>Confirmar Checklist y Crear Servicio</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Acceso Rápido Inline: Registrar nueva empresa sin salir del modal de proyecto */}
      <CreateCompanyModal
        isOpen={isQuickCompanyOpen}
        onClose={() => setIsQuickCompanyOpen(false)}
        onCreated={(newCompanyId) => {
          setClientId(newCompanyId);
        }}
      />
    </div>
  );
}
