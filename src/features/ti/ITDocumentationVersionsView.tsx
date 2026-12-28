import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Search,
  RefreshCw,
  Download,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  FileText,
  Printer,
  ShieldAlert,
} from 'lucide-react';
import { useCheckinStore } from '../../store/useCheckinStore';
import { normalizeRole } from '../../services/rbac';
import {
  fetchSystemEvolutionHistory,
  formatDateMexicoCity,
  exportEvolutionHistoryToMarkdown,
  exportEvolutionHistoryToCSV,
  type SystemEvolutionEntry,
} from '../../services/githubChangelogService';
import {
  subscribeAuditLogsFromFirestore,
  fetchAuditLogsFromFirestore,
  type FirestoreAuditLogRecord,
} from '../../services/auditLogger';
import {
  IT_MANUAL_SECTIONS,
  generateTechnicalManualMarkdown,
} from './itTechnicalManualContent';
import {
  ROLE_USER_MANUALS,
  generateRoleManualMarkdown,
  generateAllRolesManualsMarkdown,
  type RoleUserManual,
} from './itUserManualsContent';
import {
  RichWikiText,
  DiccionarioEquivalenciasWiki,
  ArchitectureFlowSvg,
  FirestoreRelationsSvg,
} from './WikiRenderers';
import { DICCIONARIO_EQUIVALENCIAS } from '../../utils/diccionarioAtributos';

type MainDocTab = 'full_history' | 'technical_manual' | 'role_manuals';
type HistorySubMode = 'evolution' | 'audit_logs';
type SortDirection = 'desc' | 'asc';

type DateRangePreset = 'today' | 'last_7_days' | 'this_month' | 'all' | 'custom';
type AuditCategoryFilter =
  | 'ALL'
  | 'MANUAL_TIME_EDIT'
  | 'SERVICE_SCOPE_UPDATED'
  | 'RBAC_AND_IT'
  | 'HANDOVER_AND_REVIEWS';

const PAGE_SIZE = 50;

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function downloadTextFile(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function openExecutivePrintView(title: string, subtitle: string, bodyHtml: string) {
  const printWin = window.open('', '_blank', 'width=1020,height=800');
  if (!printWin) return false;

  printWin.document.write(`
    <!doctype html>
    <html lang="es">
    <head>
      <meta charset="utf-8" />
      <title>${escapeHtml(title)}</title>
      <style>
        body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; padding: 32px; color: #0f172a; background: #ffffff; }
        h1 { font-size: 20px; margin: 4px 0 6px 0; color: #0f172a; }
        h2 { font-size: 15px; color: #1d4ed8; border-bottom: 1px solid #cbd5e1; padding-bottom: 5px; margin: 18px 0 8px 0; }
        h3 { font-size: 13px; color: #0f172a; margin: 10px 0 4px 0; }
        p, li { font-size: 12px; color: #1e293b; line-height: 1.55; }
        code, pre { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
        code { padding: 1px 5px; font-size: 11px; }
        pre { padding: 10px 12px; font-size: 11px; white-space: pre-wrap; }
        table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 11px; }
        th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
        th { background: #f1f5f9; color: #0f172a; font-weight: 700; }
        .badge { display: inline-block; padding: 2px 6px; border-radius: 4px; background: #eff6ff; color: #1e40af; border: 1px solid #bfdbfe; font-size: 10px; font-weight: 700; }
      </style>
    </head>
    <body>
      <header style="border-bottom:2px solid #1d4ed8;padding-bottom:12px;margin-bottom:20px;">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#1d4ed8;">
          Consola Exclusiva Administrador TI (Root)
        </div>
        <h1>${escapeHtml(title)}</h1>
        <div style="font-size:11px;color:#475569;">
          ${escapeHtml(subtitle)} • Generado: ${escapeHtml(formatDateMexicoCity(new Date()))} (America/Mexico_City)
        </div>
      </header>
      ${bodyHtml}
    </body>
    </html>
  `);
  printWin.document.close();
  printWin.focus();
  setTimeout(() => {
    printWin.print();
  }, 250);
  return true;
}

function getAuditCategory(eventType: string): AuditCategoryFilter {
  const t = (eventType || '').toUpperCase();
  if (t.includes('MANUAL_TIME') || t.includes('TIME_EDIT')) return 'MANUAL_TIME_EDIT';
  if (t.includes('SERVICE_SCOPE') || t.includes('PROJECT_BUDGET')) return 'SERVICE_SCOPE_UPDATED';
  if (
    t.includes('RBAC') ||
    t.includes('USER_PROVISIONED') ||
    t.includes('ROLE_CHANGED') ||
    t.includes('ACCOUNT_REQUEST') ||
    t.includes('PASSWORD') ||
    t.includes('INVITATION') ||
    t.includes('HOURLY_COST')
  ) {
    return 'RBAC_AND_IT';
  }
  if (t.includes('HANDOVER') || t.includes('TASK_REVIEW') || t.includes('STATUS_CHANGED')) {
    return 'HANDOVER_AND_REVIEWS';
  }
  return 'ALL';
}

function getEventDisplayLabel(eventType: string): string {
  const map: Record<string, string> = {
    MANUAL_TIME_EDIT: 'Ajuste Manual de Tiempo',
    SERVICE_SCOPE_UPDATED: 'Alcance / Checklist de Servicio',
    RBAC_UPDATE: 'Actualización RBAC',
    USER_ROLE_CHANGED: 'Cambio de Rol',
    USER_PROVISIONED_BY_IT: 'Alta Aprovisionada por TI',
    ACCOUNT_REQUEST_CREATED: 'Solicitud de Alta',
    USER_PASSWORD_INITIALIZED: 'Contraseña Inicializada',
    PROJECT_MEMBER_HANDOVER: 'Relevo de Colaborador',
    TASK_REVIEW_FINALIZED: 'Revisión Finalizada',
    TASK_REVIEW_RETURNED: 'Avance Devuelto',
    ATTENDANCE_ADJUSTED: 'Ajuste de Asistencia / RH',
    REPORT_DOWNLOADED: 'Descarga de Informe',
    PROJECT_BUDGET_EDITED: 'Edición de Presupuesto',
    INVITATION_CREATED: 'Invitación Emitida',
    INVITATION_REVOKED: 'Invitación Revocada',
    USER_HOURLY_COST_UPDATED: 'Costo por Hora Actualizado',
  };
  return map[eventType] || eventType;
}

export function ITDocumentationVersionsView() {
  const user = useCheckinStore((state) => state.user);
  const addToast = useCheckinStore((state) => state.addToast);

  // Protección estricta: exclusivo Administrador TI (Root)
  const isStrictTI =
    normalizeRole(user?.role) === 'TI' ||
    String(user?.role || '').trim().toLowerCase() === 'ti';

  const [mainTab, setMainTab] = useState<MainDocTab>('full_history');
  const [historySubMode, setHistorySubMode] = useState<HistorySubMode>('evolution');

  // =========================================================================
  // 1. HISTORIAL OFICIAL DE COMMITS (GIT)
  // =========================================================================
  const [evolutionEntries, setEvolutionEntries] = useState<SystemEvolutionEntry[]>([]);
  const [repoLabel, setRepoLabel] = useState('bytewisemx/checkin-rb');
  const [evolutionMeta, setEvolutionMeta] = useState<{
    totalGitCommits: number;
    firstEntryDate: string | null;
    latestEntryDate: string | null;
    syncedWithGithubApi: boolean;
    warning?: string;
  }>({
    totalGitCommits: 0,
    firstEntryDate: null,
    latestEntryDate: null,
    syncedWithGithubApi: false,
  });
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [historySearch, setHistorySearch] = useState('');
  const [historyDateFrom, setHistoryDateFrom] = useState('');
  const [historyDateTo, setHistoryDateTo] = useState('');
  const [historyPage, setHistoryPage] = useState(1);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const loadFullEvolution = useCallback(
    async (syncRemote = false, notify = false) => {
      setIsLoadingHistory(true);
      try {
        const res = await fetchSystemEvolutionHistory(syncRemote);
        setEvolutionEntries(res.entries);
        setRepoLabel(`${res.repoOwner}/${res.repoName}`);
        setEvolutionMeta({
          totalGitCommits: res.totalGitCommits,
          firstEntryDate: res.firstEntryDate,
          latestEntryDate: res.latestEntryDate,
          syncedWithGithubApi: res.syncedWithGithubApi,
          warning: res.warning,
        });
        setHistoryPage(1);

        if (notify) {
          addToast(
            res.syncedWithGithubApi
              ? `Sincronizado con GitHub API (${res.totalGitCommits} commits).`
              : `Historial de commits cargado (${res.entries.length} commits).`,
            'success'
          );
        }
      } finally {
        setIsLoadingHistory(false);
      }
    },
    [addToast]
  );

  useEffect(() => {
    if (!isStrictTI) return;
    void loadFullEvolution(false, false);
  }, [isStrictTI, loadFullEvolution]);

  const availableBranches = useMemo(() => {
    const set = new Set<string>();
    evolutionEntries.forEach((e) => {
      if (e.branch) set.add(e.branch);
    });
    return Array.from(set);
  }, [evolutionEntries]);

  const filteredEvolution = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    const fromMs = historyDateFrom ? new Date(`${historyDateFrom}T00:00:00`).getTime() : null;
    const toMs = historyDateTo ? new Date(`${historyDateTo}T23:59:59`).getTime() : null;

    const list = evolutionEntries.filter((entry) => {
      if (branchFilter !== 'ALL' && entry.branch !== branchFilter) return false;

      const t = new Date(entry.date).getTime();
      if (fromMs && !Number.isNaN(fromMs) && t < fromMs) return false;
      if (toMs && !Number.isNaN(toMs) && t > toMs) return false;

      if (q) {
        const hay = `${entry.hash} ${entry.fullHash} ${entry.author} ${entry.branch} ${entry.message} ${entry.body} ${entry.filesChanged.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return sortDirection === 'desc' ? [...list].reverse() : list;
  }, [
    evolutionEntries,
    branchFilter,
    historySearch,
    historyDateFrom,
    historyDateTo,
    sortDirection,
  ]);

  const totalHistoryPages = Math.max(1, Math.ceil(filteredEvolution.length / PAGE_SIZE));
  const pagedEvolution = useMemo(() => {
    const safePage = Math.min(historyPage, totalHistoryPages);
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredEvolution.slice(start, start + PAGE_SIZE);
  }, [filteredEvolution, historyPage, totalHistoryPages]);

  const toggleExpandEntry = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handlePrintEvolutionPDF = () => {
    const rowsHtml = filteredEvolution
      .map(
        (e) => `
      <tr>
        <td style="white-space:nowrap;">${escapeHtml(e.dateFormattedMX || formatDateMexicoCity(e.date))}</td>
        <td style="font-family:monospace;">#${escapeHtml(e.hash)}</td>
        <td>${escapeHtml(e.branch)}</td>
        <td>${escapeHtml(e.author)}</td>
        <td>
          <strong>${escapeHtml(e.message)}</strong>
          ${e.statSummary ? `<div style="color:#475569;font-size:10px;margin-top:2px;">${escapeHtml(e.statSummary)}</div>` : ''}
        </td>
      </tr>
    `
      )
      .join('');

    const ok = openExecutivePrintView(
      'Historial Oficial de Commits del Sistema',
      `Repositorio: ${repoLabel} • Commits: ${filteredEvolution.length}`,
      `<table>
        <thead>
          <tr>
            <th>Fecha y Hora (MX)</th>
            <th>Hash</th>
            <th>Rama</th>
            <th>Autor</th>
            <th>Cambio / Explicación</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>`
    );
    if (!ok) addToast('Permite ventanas emergentes para imprimir o guardar el PDF.', 'info');
  };

  // =========================================================================
  // 1B. BITÁCORA OPERATIVA FIRESTORE (audit_logs)
  // =========================================================================
  const [auditLogs, setAuditLogs] = useState<FirestoreAuditLogRecord[]>([]);
  const [isLoadingAudit, setIsLoadingAudit] = useState(true);
  const [auditDatePreset, setAuditDatePreset] = useState<DateRangePreset>('last_7_days');
  const [auditCustomFrom, setAuditCustomFrom] = useState('');
  const [auditCustomTo, setAuditCustomTo] = useState('');
  const [auditCategory, setAuditCategory] = useState<AuditCategoryFilter>('ALL');
  const [auditSearch, setAuditSearch] = useState('');

  useEffect(() => {
    if (!isStrictTI) return;
    setIsLoadingAudit(true);
    const unsub = subscribeAuditLogsFromFirestore((rows) => {
      setAuditLogs(rows);
      setIsLoadingAudit(false);
    }, 200);
    return () => unsub();
  }, [isStrictTI]);

  const handleRefreshAuditLogs = async () => {
    setIsLoadingAudit(true);
    try {
      const rows = await fetchAuditLogsFromFirestore(200);
      setAuditLogs(rows);
      addToast(`Bitácora actualizada (${rows.length} registros).`, 'success');
    } finally {
      setIsLoadingAudit(false);
    }
  };

  const filteredAuditTimeline = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0).getTime();
    const sevenDaysAgo = startOfToday - 6 * 24 * 60 * 60 * 1000;
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0).getTime();
    const customFromMs = auditCustomFrom ? new Date(auditCustomFrom).getTime() : null;
    const customToMs = auditCustomTo ? new Date(auditCustomTo).getTime() : null;
    const q = auditSearch.trim().toLowerCase();

    return auditLogs.filter((entry) => {
      if (auditDatePreset === 'today' && entry.timestampMs < startOfToday) return false;
      if (auditDatePreset === 'last_7_days' && entry.timestampMs < sevenDaysAgo) return false;
      if (auditDatePreset === 'this_month' && entry.timestampMs < startOfMonth) return false;
      if (auditDatePreset === 'custom') {
        if (customFromMs && !Number.isNaN(customFromMs) && entry.timestampMs < customFromMs) return false;
        if (customToMs && !Number.isNaN(customToMs) && entry.timestampMs > customToMs) return false;
      }
      if (auditCategory !== 'ALL' && getAuditCategory(entry.eventType) !== auditCategory) return false;
      if (q) {
        const hay = `${entry.actorName} ${entry.actorRole} ${entry.module} ${entry.eventType} ${entry.targetResource} ${entry.details} ${entry.previousValue || ''} ${entry.newValue || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [auditLogs, auditDatePreset, auditCustomFrom, auditCustomTo, auditCategory, auditSearch]);

  // =========================================================================
  // 2. MANUAL TÉCNICO INTEGRAL
  // =========================================================================
  const [activeManualSectionId, setActiveManualSectionId] = useState<string>('all');
  const [techWikiSearch, setTechWikiSearch] = useState<string>('');

  const getChapterAccent = (id: string) => {
    switch (id) {
      case 'architecture':
        return 'from-blue-500 to-indigo-400';
      case 'firestore_dictionary':
        return 'from-emerald-400 to-teal-400';
      case 'time_gamification_engine':
        return 'from-orange-400 to-amber-400';
      case 'security_rbac_deploy':
        return 'from-pink-500 to-rose-400';
      default:
        return 'from-blue-500 to-indigo-400';
    }
  };

  const filteredTechSections = useMemo(() => {
    const q = techWikiSearch.trim().toLowerCase();
    const coincideDiccionario =
      !q ||
      DICCIONARIO_EQUIVALENCIAS.some((item) =>
        `${item.modulo} ${item.coleccion} ${item.coleccionEspanol} ${item.atributoEspanol} ${item.llaveFirestore} ${item.etiquetaInterfaz} ${item.descripcion}`
          .toLowerCase()
          .includes(q)
      );

    return IT_MANUAL_SECTIONS.filter(
      (sec) => activeManualSectionId === 'all' || sec.id === activeManualSectionId
    )
      .map((sec) => {
        if (!q) return sec;
        const filteredBlocks = sec.blocks.filter((b) => {
          const hay = `${b.subtitle} ${b.items.join(' ')} ${b.codeSnippet || ''}`.toLowerCase();
          return hay.includes(q);
        });
        return { ...sec, blocks: filteredBlocks };
      })
      .filter(
        (sec) =>
          !q ||
          sec.blocks.length > 0 ||
          sec.title.toLowerCase().includes(q) ||
          (sec.id === 'firestore_dictionary' && coincideDiccionario)
      );
  }, [activeManualSectionId, techWikiSearch]);

  const handleExportTechnicalManualMarkdown = () => {
    const dictLines = [
      '',
      '### Tabla de Equivalencias (Español Natural <-> Firestore)',
      '',
      '| Módulo | Atributo en Código (Español) | Llave en Firestore | Tipo y Descripción |',
      '| --- | --- | --- | --- |',
      ...DICCIONARIO_EQUIVALENCIAS.map(
        (d) =>
          `| ${d.modulo} | \`${d.atributoEspanol}\` | \`${d.llaveFirestore}\` | ${d.tipoDato} — ${d.descripcion} |`
      ),
      '',
    ].join('\n');

    const md = `${generateTechnicalManualMarkdown()}\n${dictLines}`;
    downloadTextFile(
      md,
      `Manual_Tecnico_Integral_${new Date().toISOString().slice(0, 10)}.md`,
      'text/markdown;charset=utf-8'
    );
    addToast('Manual Técnico Integral descargado en Markdown (.md).', 'success');
  };

  const handlePrintTechnicalManualPDF = () => {
    const sectionsHtml = IT_MANUAL_SECTIONS.map(
      (sec) => `
      <section style="margin-bottom:22px;page-break-inside:avoid;">
        <h2>${escapeHtml(sec.code)}. ${escapeHtml(sec.title)}</h2>
        <p>${escapeHtml(sec.summary)}</p>
        ${sec.blocks
          .map(
            (b) => `
          <div>
            <h3>${escapeHtml(b.subtitle)}</h3>
            <ul>
              ${b.items.map((it) => `<li>${escapeHtml(it)}</li>`).join('')}
            </ul>
            ${b.codeSnippet ? `<pre>${escapeHtml(b.codeSnippet)}</pre>` : ''}
          </div>
        `
          )
          .join('')}
      </section>
    `
    ).join('');

    const ok = openExecutivePrintView(
      'Manual Técnico Integral de Arquitectura y Operación',
      'Análisis estático completo del código fuente, Firestore, motor de tiempos y RBAC',
      sectionsHtml
    );
    if (!ok) addToast('Permite ventanas emergentes para generar el PDF.', 'info');
  };

  // =========================================================================
  // 3. MANUALES DE USUARIO POR PERFIL (6 ROLES)
  // =========================================================================
  const [selectedRoleId, setSelectedRoleId] = useState<RoleUserManual['id']>('ti');
  const [roleWikiSearch, setRoleWikiSearch] = useState<string>('');
  const activeRoleManual =
    ROLE_USER_MANUALS.find((m) => m.id === selectedRoleId) || ROLE_USER_MANUALS[0];

  const filteredRoleSections = useMemo(() => {
    const q = roleWikiSearch.trim().toLowerCase();
    if (!q) return activeRoleManual.sections;
    return activeRoleManual.sections.filter((sec) => {
      const hay = `${sec.title} ${sec.steps.join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [activeRoleManual, roleWikiSearch]);

  const handleExportSingleRoleMarkdown = () => {
    const md = generateRoleManualMarkdown(activeRoleManual);
    downloadTextFile(
      md,
      `Manual_${activeRoleManual.id}_${new Date().toISOString().slice(0, 10)}.md`,
      'text/markdown;charset=utf-8'
    );
    addToast(`${activeRoleManual.roleName} descargado en Markdown (.md).`, 'success');
  };

  const handleExportAllRolesMarkdown = () => {
    const md = generateAllRolesManualsMarkdown();
    downloadTextFile(
      md,
      `Manuales_Operativos_6_Roles_${new Date().toISOString().slice(0, 10)}.md`,
      'text/markdown;charset=utf-8'
    );
    addToast('Compendio completo de los 6 manuales descargado en Markdown (.md).', 'success');
  };

  const renderRoleHtml = (manual: RoleUserManual) => `
    <section style="margin-bottom:24px;page-break-inside:avoid;">
      <h2>${escapeHtml(manual.roleName)} <span class="badge">${escapeHtml(manual.badge)}</span></h2>
      <p><strong>Alcance Operativo:</strong> ${escapeHtml(manual.accessScope)}</p>
      <p><strong>Pestañas Visibles:</strong> ${escapeHtml(manual.navigationTabs.join(' | '))}</p>
      ${manual.sections
        .map(
          (sec) => `
        <h3>${escapeHtml(sec.title)}</h3>
        <ol>
          ${sec.steps.map((st) => `<li>${escapeHtml(st)}</li>`).join('')}
        </ol>
      `
        )
        .join('')}
      <h3>Restricciones y Controles de Seguridad</h3>
      <ul>
        ${manual.restrictions.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}
      </ul>
    </section>
  `;

  const handlePrintSingleRolePDF = () => {
    const ok = openExecutivePrintView(
      activeRoleManual.roleName,
      `${activeRoleManual.badge} • Guía Operativa Paso a Paso`,
      renderRoleHtml(activeRoleManual)
    );
    if (!ok) addToast('Permite ventanas emergentes para generar el PDF.', 'info');
  };

  const handlePrintAllRolesPDF = () => {
    const ok = openExecutivePrintView(
      'Manuales Operativos por Perfil (6 Roles del Sistema)',
      'Compendio oficial de operación por perfil corporativo',
      ROLE_USER_MANUALS.map(renderRoleHtml).join('<hr style="border:none;border-top:1px solid #cbd5e1;margin:20px 0;" />')
    );
    if (!ok) addToast('Permite ventanas emergentes para generar el PDF.', 'info');
  };

  if (!isStrictTI) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2">
        <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-5 h-5" />
        </div>
        <h3 className="text-base font-bold text-slate-900">
          Acceso Restringido — Exclusivo Administrador TI (Root)
        </h3>
        <p className="text-xs text-slate-500">
          Este módulo de documentación y control de versiones solo está autorizado para el rol TI.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-[#F4F6FA] min-h-screen w-full px-4 sm:px-6 lg:px-8 py-5 max-w-none font-sans antialiased text-slate-900 space-y-5 animate-fade-in">
      {/* Cabecera Corporativa Limpia y Pestañas Planas sin Recortes */}
      <div className="space-y-4">
        <div>
          <span className="text-[11px] font-medium text-slate-400 block">
            Auditoría Técnica y Control de Versiones · Exclusivo TI Root
          </span>
          <h2 className="text-lg font-semibold text-slate-800 tracking-tight mt-0.5">
            Documentación del Sistema y Control de Versiones
          </h2>
        </div>

        {/* Pestañas planas limpias (sin overflow que recorte la primera pestaña) */}
        <div className="flex flex-wrap items-center gap-6 border-b border-slate-200">
          <button
            type="button"
            onClick={() => setMainTab('full_history')}
            className={`text-xs pb-2.5 transition-colors cursor-pointer ${
              mainTab === 'full_history'
                ? 'text-slate-800 font-semibold border-b-2 border-blue-500'
                : 'text-slate-500 hover:text-slate-800 font-medium'
            }`}
          >
            Historial de Commits
          </button>
          <button
            type="button"
            onClick={() => setMainTab('technical_manual')}
            className={`text-xs pb-2.5 transition-colors cursor-pointer ${
              mainTab === 'technical_manual'
                ? 'text-slate-800 font-semibold border-b-2 border-blue-500'
                : 'text-slate-500 hover:text-slate-800 font-medium'
            }`}
          >
            Manual Técnico
          </button>
          <button
            type="button"
            onClick={() => setMainTab('role_manuals')}
            className={`text-xs pb-2.5 transition-colors cursor-pointer ${
              mainTab === 'role_manuals'
                ? 'text-slate-800 font-semibold border-b-2 border-blue-500'
                : 'text-slate-500 hover:text-slate-800 font-medium'
            }`}
          >
            Manuales por Perfil (6 Roles)
          </button>
        </div>
      </div>

      {/* =================================================================== */}
      {/* VISTA 1: HISTORIAL COMPLETO (GIT + AGENTE IA) Y BITÁCORA AUDIT_LOGS */}
      {/* =================================================================== */}
      {mainTab === 'full_history' && (
        <div className="space-y-4">
          {/* Conmutador secundario entre Reconstrucción Completa y Bitácora Firestore */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-4 py-3">
            <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 border border-slate-200">
              <button
                type="button"
                onClick={() => setHistorySubMode('evolution')}
                className={`px-3 py-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                  historySubMode === 'evolution'
                    ? 'bg-white text-blue-800 font-semibold border border-blue-200 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 font-medium'
                }`}
              >
                Historial de Commits ({evolutionEntries.length})
              </button>
              <button
                type="button"
                onClick={() => setHistorySubMode('audit_logs')}
                className={`px-3 py-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                  historySubMode === 'audit_logs'
                    ? 'bg-white text-blue-800 font-semibold border border-blue-200 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 font-medium'
                }`}
              >
                Bitácora Operativa Firestore ({auditLogs.length})
              </button>
            </div>

            {historySubMode === 'evolution' && (
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 tabular-nums">
                <span>
                  <strong className="text-slate-900">{evolutionMeta.totalGitCommits}</strong> Commits
                </span>
                {evolutionMeta.firstEntryDate && (
                  <>
                    <span className="text-slate-300">|</span>
                    <span>
                      Inicio: <strong className="text-slate-900">{formatDateMexicoCity(evolutionMeta.firstEntryDate)}</strong>
                    </span>
                  </>
                )}
              </div>
            )}
          </div>

          {/* SUBMODO A: HISTORIAL OFICIAL DE COMMITS */}
          {historySubMode === 'evolution' && (
            <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs p-5 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Historial Oficial de Commits
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Repositorio: <span className="font-mono font-semibold text-blue-800">{repoLabel}</span> · Historial completo de versiones y cambios en código fuente.
                    {evolutionMeta.syncedWithGithubApi ? ' (Sincronizado con GitHub API en vivo)' : ''}
                    {evolutionMeta.warning ? ` · ${evolutionMeta.warning}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isLoadingHistory}
                    onClick={() => void loadFullEvolution(true, true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg shadow-2xs transition-colors cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoadingHistory ? 'animate-spin' : ''}`} />
                    <span>Sincronizar GitHub</span>
                  </button>

                  <button
                    type="button"
                    disabled={filteredEvolution.length === 0}
                    onClick={() => {
                      const md = exportEvolutionHistoryToMarkdown(filteredEvolution, repoLabel);
                      downloadTextFile(
                        md,
                        `Historial_Completo_Sistema_${new Date().toISOString().slice(0, 10)}.md`,
                        'text/markdown;charset=utf-8'
                      );
                      addToast('Historial completo exportado en Markdown (.md).', 'success');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-800 bg-white border border-blue-300 hover:bg-blue-50 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Descargar Markdown (.md)</span>
                  </button>

                  <button
                    type="button"
                    disabled={filteredEvolution.length === 0}
                    onClick={handlePrintEvolutionPDF}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Imprimir / Guardar PDF</span>
                  </button>

                  <button
                    type="button"
                    disabled={filteredEvolution.length === 0}
                    onClick={() => {
                      const csv = exportEvolutionHistoryToCSV(filteredEvolution);
                      downloadTextFile(
                        csv,
                        `Historial_Completo_Sistema_${new Date().toISOString().slice(0, 10)}.csv`,
                        'text/csv;charset=utf-8'
                      );
                      addToast('Historial completo exportado en CSV.', 'success');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>CSV</span>
                  </button>
                </div>
              </div>

              {/* Filtros */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                <div className="md:col-span-6">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Buscar por cambio, hash, archivo o autor
                  </label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={historySearch}
                      onChange={(e) => {
                        setHistorySearch(e.target.value);
                        setHistoryPage(1);
                      }}
                      placeholder="Ej. Initial commit, biometria, rbac, tsx..."
                      className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 outline-none focus:border-blue-700"
                    />
                  </div>
                </div>

                <div className="md:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Rama
                  </label>
                  <select
                    value={branchFilter}
                    onChange={(e) => {
                      setBranchFilter(e.target.value);
                      setHistoryPage(1);
                    }}
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-900 font-medium outline-none focus:border-blue-700 cursor-pointer"
                  >
                    <option value="ALL">Todas</option>
                    {availableBranches.map((br) => (
                      <option key={br} value={br}>
                        {br}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Desde / Hasta
                  </label>
                  <div className="flex gap-1">
                    <input
                      type="date"
                      value={historyDateFrom}
                      onChange={(e) => {
                        setHistoryDateFrom(e.target.value);
                        setHistoryPage(1);
                      }}
                      className="w-1/2 px-1.5 py-2 text-[11px] rounded-lg border border-slate-300 bg-white text-slate-900 outline-none focus:border-blue-700"
                    />
                    <input
                      type="date"
                      value={historyDateTo}
                      onChange={(e) => {
                        setHistoryDateTo(e.target.value);
                        setHistoryPage(1);
                      }}
                      className="w-1/2 px-1.5 py-2 text-[11px] rounded-lg border border-slate-300 bg-white text-slate-900 outline-none focus:border-blue-700"
                    />
                  </div>
                </div>

                <div className="md:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Orden Cronológico
                  </label>
                  <select
                    value={sortDirection}
                    onChange={(e) => {
                      setSortDirection(e.target.value as SortDirection);
                      setHistoryPage(1);
                    }}
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-900 font-medium outline-none focus:border-blue-700 cursor-pointer"
                  >
                    <option value="desc">Más recientes primero</option>
                    <option value="asc">Desde Día 1 (16 Jun 2026)</option>
                  </select>
                </div>
              </div>

              {/* Tabla Cronológica Completa */}
              <div className="w-full overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[760px] table-fixed text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      <th className="py-3 px-4 w-44">Fecha y Hora (MX)</th>
                      <th className="py-3 px-3 w-28">Hash</th>
                      <th className="py-3 px-3 w-28">Rama</th>
                      <th className="py-3 px-4 min-w-0">Cambio / Explicación y Archivos</th>
                      <th className="py-3 px-4 w-36">Autor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {isLoadingHistory && pagedEvolution.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-10 text-center text-slate-500">
                          Cargando historial de commits...
                        </td>
                      </tr>
                    ) : pagedEvolution.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-10 text-center text-slate-500">
                          No se encontraron commits con los filtros aplicados.
                        </td>
                      </tr>
                    ) : (
                      pagedEvolution.map((entry) => {
                        const isExpanded = expandedIds.has(entry.id);
                        const hasExtra = Boolean(entry.body || entry.filesChanged.length > 0);
                        return (
                          <tr key={entry.id} className="hover:bg-blue-50/30 transition-colors align-top">
                            <td className="py-3 px-4 whitespace-nowrap font-medium text-slate-800 tabular-nums">
                              {entry.dateFormattedMX || formatDateMexicoCity(entry.date)}
                            </td>

                            <td className="py-3 px-3 whitespace-nowrap">
                              {entry.url ? (
                                <a
                                  href={entry.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 font-mono text-xs font-semibold hover:bg-blue-100"
                                >
                                  <span>#{entry.hash}</span>
                                  <ExternalLink className="w-3 h-3 shrink-0" />
                                </a>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200 font-mono text-xs font-semibold">
                                  {entry.hash}
                                </span>
                              )}
                            </td>

                            <td className="py-3 px-3 whitespace-nowrap truncate text-[11px] font-mono text-slate-600" title={entry.branch}>
                              {entry.branch}
                            </td>

                            <td className="py-3 px-4 text-slate-900 min-w-0 break-words">
                              <div className="font-semibold leading-snug">{entry.message}</div>
                              {entry.statSummary && (
                                <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                                  {entry.statSummary}
                                </div>
                              )}
                              {hasExtra && (
                                <div className="mt-1">
                                  <button
                                    type="button"
                                    onClick={() => toggleExpandEntry(entry.id)}
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                                  >
                                    <span>
                                      {isExpanded
                                        ? 'Ocultar detalle'
                                        : entry.filesChanged.length > 0
                                        ? `Ver archivos modificados (${entry.filesChanged.length})`
                                        : 'Ver detalle completo'}
                                    </span>
                                    {isExpanded ? (
                                      <ChevronUp className="w-3 h-3" />
                                    ) : (
                                      <ChevronDown className="w-3 h-3" />
                                    )}
                                  </button>

                                  {isExpanded && (
                                    <div className="mt-2 space-y-2 min-w-0">
                                      {entry.body && (
                                        <pre className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-words font-sans leading-relaxed max-w-full">
                                          {entry.body}
                                        </pre>
                                      )}
                                      {entry.filesChanged.length > 0 && (
                                        <div className="bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-700 rounded-lg p-3.5 mt-2.5 text-xs text-slate-700 dark:text-slate-200 font-mono leading-relaxed overflow-x-auto max-w-full space-y-1">
                                          {entry.filesChanged.map((line, lineIdx) => {
                                            const pipeIdx = line.indexOf('|');
                                            if (pipeIdx === -1) {
                                              return (
                                                <div key={lineIdx} className="whitespace-pre-wrap break-all">
                                                  {line}
                                                </div>
                                              );
                                            }
                                            const filePart = line.slice(0, pipeIdx + 1);
                                            const statPart = line.slice(pipeIdx + 1);
                                            return (
                                              <div key={lineIdx} className="whitespace-pre-wrap break-all">
                                                <span className="text-slate-700 dark:text-slate-200">{filePart}</span>
                                                <span>
                                                  {statPart.split(/(\++|-+)/g).map((tok, tIdx) => {
                                                    if (/^\++$/.test(tok)) {
                                                      return (
                                                        <span key={tIdx} className="text-emerald-600 font-medium">
                                                          {tok}
                                                        </span>
                                                      );
                                                    }
                                                    if (/^-+$/.test(tok)) {
                                                      return (
                                                        <span key={tIdx} className="text-rose-600 font-medium">
                                                          {tok}
                                                        </span>
                                                      );
                                                    }
                                                    return <span key={tIdx}>{tok}</span>;
                                                  })}
                                                </span>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              )}
                            </td>

                            <td className="py-3 px-4 whitespace-nowrap truncate text-slate-700 font-medium" title={entry.author}>
                              {entry.author}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Paginación */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-500">
                <span className="tabular-nums">
                  Mostrando <strong className="text-slate-900">{pagedEvolution.length}</strong> de{' '}
                  <strong className="text-slate-900">{filteredEvolution.length}</strong> eventos • Página{' '}
                  {Math.min(historyPage, totalHistoryPages)} de {totalHistoryPages}
                </span>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={historyPage <= 1}
                    onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Anterior</span>
                  </button>
                  <button
                    type="button"
                    disabled={historyPage >= totalHistoryPages}
                    onClick={() => setHistoryPage((p) => Math.min(totalHistoryPages, p + 1))}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    <span>Siguiente</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* SUBMODO B: BITÁCORA OPERATIVA Y DE TIEMPOS (audit_logs) */}
          {historySubMode === 'audit_logs' && (
            <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs p-5 space-y-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Línea de Tiempo de Modificaciones Operativas y de Tiempos
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Consulta en tiempo real sobre <code className="font-mono text-blue-800">audit_logs</code> ordenada del evento más reciente al más antiguo.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={isLoadingAudit}
                  onClick={() => void handleRefreshAuditLogs()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg shadow-2xs transition-colors cursor-pointer self-start md:self-auto"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingAudit ? 'animate-spin' : ''}`} />
                  <span>Actualizar Bitácora</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-5">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Buscar en trazabilidad
                  </label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder="Usuario, módulo, proyecto o detalle..."
                      className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 outline-none focus:border-blue-700"
                    />
                  </div>
                </div>

                <div className="md:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Rango de fechas y horas
                  </label>
                  <select
                    value={auditDatePreset}
                    onChange={(e) => setAuditDatePreset(e.target.value as DateRangePreset)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-900 font-medium outline-none focus:border-blue-700 cursor-pointer"
                  >
                    <option value="today">Hoy</option>
                    <option value="last_7_days">Últimos 7 días</option>
                    <option value="this_month">Este Mes</option>
                    <option value="all">Todo el historial</option>
                    <option value="custom">Rango personalizado</option>
                  </select>
                </div>

                <div className="md:col-span-4">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Tipo de modificación
                  </label>
                  <select
                    value={auditCategory}
                    onChange={(e) => setAuditCategory(e.target.value as AuditCategoryFilter)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-900 font-medium outline-none focus:border-blue-700 cursor-pointer"
                  >
                    <option value="ALL">Todas las modificaciones</option>
                    <option value="MANUAL_TIME_EDIT">Ajustes Manuales de Tiempo (MANUAL_TIME_EDIT)</option>
                    <option value="SERVICE_SCOPE_UPDATED">Cambios de Alcance / Checklist (SERVICE_SCOPE_UPDATED)</option>
                    <option value="RBAC_AND_IT">Permisos RBAC y Altas TI (RBAC_UPDATE / PROVISIONED)</option>
                    <option value="HANDOVER_AND_REVIEWS">Traspasos y Revisiones (HANDOVER / REVIEW)</option>
                  </select>
                </div>
              </div>

              {auditDatePreset === 'custom' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Fecha y hora inicial
                    </label>
                    <input
                      type="datetime-local"
                      value={auditCustomFrom}
                      onChange={(e) => setAuditCustomFrom(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 bg-white text-slate-900 outline-none focus:border-blue-700"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Fecha y hora final
                    </label>
                    <input
                      type="datetime-local"
                      value={auditCustomTo}
                      onChange={(e) => setAuditCustomTo(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 bg-white text-slate-900 outline-none focus:border-blue-700"
                    />
                  </div>
                </div>
              )}

              {isLoadingAudit && filteredAuditTimeline.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  Cargando línea de tiempo desde Firestore (`audit_logs`)...
                </div>
              ) : filteredAuditTimeline.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                  No se encontraron eventos registrados para el rango y filtros seleccionados.
                </div>
              ) : (
                <div className="relative pl-6 space-y-4 before:content-[''] before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-blue-200">
                  {filteredAuditTimeline.map((entry) => (
                    <div
                      key={entry.id}
                      className="relative bg-white border border-slate-200 rounded-xl p-4 shadow-2xs hover:border-blue-300 transition-colors"
                    >
                      <span className="absolute -left-[20px] top-5 w-3 h-3 rounded-full bg-blue-700 border-2 border-white ring-2 ring-blue-200" />

                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 text-[11px] font-bold">
                            {getEventDisplayLabel(entry.eventType)}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200 text-[11px] font-semibold">
                            {entry.module}
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">
                            {entry.eventType}
                          </span>
                        </div>

                        <span className="text-[11px] font-semibold text-slate-600 tabular-nums">
                          {formatDateMexicoCity(entry.timestampMs)}
                        </span>
                      </div>

                      <div className="mt-2.5 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
                          <span>
                            <strong className="text-slate-900">Responsable:</strong> {entry.actorName}{' '}
                            <span className="text-blue-800 font-semibold">({entry.actorRole})</span>
                          </span>
                          <span>
                            <strong className="text-slate-900">Recurso:</strong> {entry.targetResource}
                          </span>
                        </div>

                        <p className="text-slate-800 leading-relaxed">{entry.details}</p>

                        {(entry.previousValue || entry.newValue) && (
                          <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px]">
                            <span className="font-bold uppercase tracking-wider text-slate-500 text-[10px]">
                              Antes vs. Después:
                            </span>
                            <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600 line-through">
                              {entry.previousValue || '—'}
                            </span>
                            <ArrowRight className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                            <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-900 font-semibold">
                              {entry.newValue || '—'}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* VISTA 2: MANUAL TÉCNICO INTEGRAL (ESTILO WIKI STUDIO BOARD)         */}
      {/* =================================================================== */}
      {mainTab === 'technical_manual' && (
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6 items-start">
          {/* Sidebar Izquierdo Fijo */}
          <aside className="lg:sticky lg:top-5 bg-white rounded-xl shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden">
            <div className="h-[3px] w-full bg-gradient-to-r from-blue-500 to-indigo-400" />
            <div className="p-4 space-y-4">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={techWikiSearch}
                  onChange={(e) => setTechWikiSearch(e.target.value)}
                  placeholder="Buscar en el manual..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-slate-50/80 border border-transparent focus:bg-white focus:border-blue-300 text-slate-700 placeholder:text-slate-400 outline-none transition"
                />
              </div>

              <nav className="space-y-1">
                <button
                  type="button"
                  onClick={() => setActiveManualSectionId('all')}
                  className={`w-full text-left px-3 py-2 text-xs rounded-lg transition-colors cursor-pointer ${
                    activeManualSectionId === 'all'
                      ? 'bg-blue-50 text-blue-700 font-semibold'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-medium'
                  }`}
                >
                  Manual Completo
                </button>
                {IT_MANUAL_SECTIONS.map((sec) => (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => setActiveManualSectionId(sec.id)}
                    className={`w-full text-left px-3 py-2 text-xs rounded-lg transition-colors cursor-pointer ${
                      activeManualSectionId === sec.id
                        ? 'bg-blue-50 text-blue-700 font-semibold'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-medium'
                    }`}
                  >
                    <span className="tabular-nums text-slate-400 mr-1.5">{sec.code}.</span>
                    {sec.title
                      .replace('Mapa de Arquitectura y Flujo de Datos', 'Arquitectura y Flujo')
                      .replace('Diccionario Completo de Base de Datos (Firestore)', 'Diccionario Firestore')
                      .replace('Motor de Tiempo, Asistencia y Gamificación', 'Motor de Tiempo y Gamificación')
                      .replace('Seguridad, Matriz RBAC, n8n y Despliegue', 'Seguridad, RBAC y Despliegue')}
                  </button>
                ))}
              </nav>
            </div>
          </aside>

          {/* Área de Contenido (Derecha) */}
          <div className="space-y-5 min-w-0">
            <div className="bg-white rounded-xl shadow-[0_2px_8px_rgba(15,23,42,0.04)] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-800">
                  Manual Técnico de Arquitectura y Operación
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Documentación de código fuente, reglas de Firestore, motores de tiempo y despliegues.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleExportTechnicalManualMarkdown}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-blue-300 rounded-lg transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar Markdown (.md)</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrintTechnicalManualPDF}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-500 hover:bg-blue-600 rounded-lg shadow-xs transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Imprimir / Guardar PDF</span>
                </button>
              </div>
            </div>

            {filteredTechSections.length === 0 ? (
              <div className="bg-white rounded-xl shadow-[0_2px_8px_rgba(15,23,42,0.04)] py-12 text-center text-xs text-slate-400">
                No se encontraron apartados con "{techWikiSearch}".
              </div>
            ) : (
              filteredTechSections.map((sec) => {
                const accent = getChapterAccent(sec.id);
                return (
                  <section
                    key={sec.id}
                    className="bg-white rounded-xl shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden mb-5"
                  >
                    <div className={`h-[3px] w-full bg-gradient-to-r ${accent}`} />
                    <div className="p-6 space-y-5">
                      <div className="border-b border-slate-100 pb-3">
                        <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
                          Capítulo {sec.code}
                        </span>
                        <h4 className="text-base font-semibold text-slate-800 mt-0.5">
                          {sec.title}
                        </h4>
                        <p className="text-xs text-slate-500 leading-relaxed mt-1">
                          <RichWikiText text={sec.summary} />
                        </p>
                      </div>

                      {/* Diagrama SVG nítido para Cap 01 (Arquitectura) y Cap 02 (Relaciones Firestore) */}
                      {sec.id === 'architecture' && !techWikiSearch.trim() && (
                        <ArchitectureFlowSvg />
                      )}
                      {sec.id === 'firestore_dictionary' && !techWikiSearch.trim() && (
                        <FirestoreRelationsSvg />
                      )}

                      <div className="space-y-4">
                        {sec.blocks.map((block) => (
                          <div key={block.subtitle} className="space-y-3">
                            <h5 className="text-xs font-semibold text-slate-700 border-b border-slate-100 pb-1.5">
                              {block.subtitle}
                            </h5>

                            {sec.id === 'firestore_dictionary' ? (
                              <div className="space-y-4">
                                <ul className="space-y-2 text-xs text-slate-600 leading-relaxed list-disc pl-4">
                                  {block.items.map((item, idx) => (
                                    <li key={idx}>
                                      <RichWikiText text={item} />
                                    </li>
                                  ))}
                                </ul>
                                <DiccionarioEquivalenciasWiki filtro={techWikiSearch} />
                              </div>
                            ) : (
                              <ul className="space-y-2 text-xs text-slate-600 leading-relaxed list-disc pl-4">
                                {block.items.map((item, idx) => (
                                  <li key={idx}>
                                    <RichWikiText text={item} />
                                  </li>
                                ))}
                              </ul>
                            )}

                            {/* Bloques de código claros */}
                            {block.codeSnippet && sec.id !== 'architecture' && (
                              <pre className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-slate-700 text-[11px] font-mono overflow-x-auto leading-relaxed">
                                {block.codeSnippet}
                              </pre>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </section>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* VISTA 3: MANUALES OPERATIVOS POR PERFIL (ESTILO WIKI STUDIO BOARD)  */}
      {/* =================================================================== */}
      {mainTab === 'role_manuals' && (
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6 items-start">
          {/* Sidebar Izquierdo Fijo con los 6 Roles */}
          <aside className="lg:sticky lg:top-5 bg-white rounded-xl shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden">
            <div className="h-[3px] w-full bg-gradient-to-r from-blue-500 to-indigo-400" />
            <div className="p-4 space-y-4">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={roleWikiSearch}
                  onChange={(e) => setRoleWikiSearch(e.target.value)}
                  placeholder="Buscar en el manual..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-slate-50/80 border border-transparent focus:bg-white focus:border-blue-300 text-slate-700 placeholder:text-slate-400 outline-none transition"
                />
              </div>

              <nav className="space-y-1">
                {ROLE_USER_MANUALS.map((manual) => {
                  const isSelected = manual.id === activeRoleManual.id;
                  const shortRoleName = manual.roleName
                    .replace('Manual del ', '')
                    .replace('Manual de ', '');
                  return (
                    <button
                      key={manual.id}
                      type="button"
                      onClick={() => setSelectedRoleId(manual.id)}
                      className={`w-full text-left px-3 py-2 text-xs rounded-lg transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        isSelected
                          ? 'bg-blue-50 text-blue-700 font-semibold'
                          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-medium'
                      }`}
                    >
                      <span className="truncate">{shortRoleName}</span>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        {manual.badge.split('•')[0].trim()}
                      </span>
                    </button>
                  );
                })}
              </nav>
            </div>
          </aside>

          {/* Área de Contenido (Derecha) */}
          <div className="space-y-5 min-w-0">
            {/* Cabecera y botones de exportación */}
            <div className="bg-white rounded-xl shadow-[0_2px_8px_rgba(15,23,42,0.04)] px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-800">
                  {activeRoleManual.roleName}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {activeRoleManual.badge}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleExportSingleRoleMarkdown}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-blue-300 rounded-lg transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Perfil (.md)</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrintSingleRolePDF}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-500 hover:bg-blue-600 rounded-lg shadow-xs transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Perfil (PDF)</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportAllRolesMarkdown}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Todos (.md)</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrintAllRolesPDF}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Todos (PDF)</span>
                </button>
              </div>
            </div>

            {/* Tarjeta 1: Permisos Principales y Alcance */}
            <div className="bg-white rounded-xl shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden">
              <div className="h-[3px] w-full bg-gradient-to-r from-blue-500 to-indigo-400" />
              <div className="p-5 space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Permisos Principales y Alcance
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  <RichWikiText text={activeRoleManual.accessScope} />
                </p>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {activeRoleManual.navigationTabs.map((tab) => (
                    <span
                      key={tab}
                      className="px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[11px] font-medium"
                    >
                      {tab}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Tarjetas 2: Flujo Diario Paso a Paso */}
            {filteredRoleSections.length === 0 ? (
              <div className="bg-white rounded-xl shadow-[0_2px_8px_rgba(15,23,42,0.04)] py-10 text-center text-xs text-slate-400">
                No se encontraron pasos con "{roleWikiSearch}".
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {filteredRoleSections.map((sec, idx) => (
                  <div
                    key={sec.title}
                    className="bg-white rounded-xl shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden"
                  >
                    <div
                      className={`h-[3px] w-full bg-gradient-to-r ${
                        idx % 2 === 0
                          ? 'from-emerald-400 to-teal-400'
                          : 'from-orange-400 to-amber-400'
                      }`}
                    />
                    <div className="p-5 space-y-3">
                      <h5 className="text-xs font-semibold text-slate-800 border-b border-slate-100 pb-2">
                        {sec.title}
                      </h5>
                      <ol className="space-y-2 text-xs text-slate-600 leading-relaxed list-decimal pl-4">
                        {sec.steps.map((step, i) => (
                          <li key={i}>
                            <RichWikiText text={step} />
                          </li>
                        ))}
                      </ol>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Tarjeta 3: Restricciones / Qué no puede ver */}
            <div className="bg-white rounded-xl shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden">
              <div className="h-[3px] w-full bg-gradient-to-r from-pink-500 to-rose-400" />
              <div className="p-5 space-y-3">
                <h5 className="text-xs font-semibold text-slate-800">
                  Restricciones y Qué No Puede Ver
                </h5>
                <ul className="space-y-1.5 text-xs text-slate-600 leading-relaxed list-disc pl-4">
                  {activeRoleManual.restrictions.map((r, i) => (
                    <li key={i}>
                      <RichWikiText text={r} />
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
