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
  fetchGithubCommits,
  formatDateMexicoCity,
  exportCommitsToMarkdown,
  exportCommitsToCSV,
  type GithubCommitRecord,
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

type SubViewTab = 'github' | 'audit_timeline' | 'manual';
type DateRangePreset = 'today' | 'last_7_days' | 'this_month' | 'all' | 'custom';
type AuditCategoryFilter =
  | 'ALL'
  | 'MANUAL_TIME_EDIT'
  | 'SERVICE_SCOPE_UPDATED'
  | 'RBAC_AND_IT'
  | 'HANDOVER_AND_REVIEWS';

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

function getAuditCategory(eventType: string): AuditCategoryFilter {
  const t = (eventType || '').toUpperCase();
  if (t.includes('MANUAL_TIME') || t.includes('TIME_EDIT')) {
    return 'MANUAL_TIME_EDIT';
  }
  if (t.includes('SERVICE_SCOPE') || t.includes('PROJECT_BUDGET')) {
    return 'SERVICE_SCOPE_UPDATED';
  }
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
  if (
    t.includes('HANDOVER') ||
    t.includes('TASK_REVIEW') ||
    t.includes('STATUS_CHANGED')
  ) {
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

  // Validación estricta de seguridad: exclusivo para perfil TI Root
  const isStrictTI =
    normalizeRole(user?.role) === 'TI' ||
    String(user?.role || '').trim().toLowerCase() === 'ti';

  const [activeSubView, setActiveSubView] = useState<SubViewTab>('github');

  // =========================================================================
  // SUB-VISTA A: HISTORIAL DE GITHUB
  // =========================================================================
  const [commits, setCommits] = useState<GithubCommitRecord[]>([]);
  const [commitSource, setCommitSource] = useState<'github_api' | 'local_build_changelog'>('local_build_changelog');
  const [repoLabel, setRepoLabel] = useState('bytewisemx/checkin-rb');
  const [githubWarning, setGithubWarning] = useState<string | null>(null);
  const [isLoadingCommits, setIsLoadingCommits] = useState(false);
  const [githubPage, setGithubPage] = useState(1);
  const [githubHasNext, setGithubHasNext] = useState(false);
  const [githubSearch, setGithubSearch] = useState('');
  const [githubDateFrom, setGithubDateFrom] = useState('');
  const [githubDateTo, setGithubDateTo] = useState('');
  const [expandedCommitHashes, setExpandedCommitHashes] = useState<Set<string>>(new Set());

  const loadGithubCommits = useCallback(
    async (targetPage = 1, notifyUser = false) => {
      setIsLoadingCommits(true);
      try {
        const sinceIso = githubDateFrom ? `${githubDateFrom}T00:00:00` : undefined;
        const untilIso = githubDateTo ? `${githubDateTo}T23:59:59` : undefined;

        const res = await fetchGithubCommits({
          page: targetPage,
          perPage: 100,
          sinceIso,
          untilIso,
          searchQuery: githubSearch,
        });

        setCommits(res.commits);
        setCommitSource(res.source);
        setRepoLabel(`${res.repoOwner}/${res.repoName}`);
        setGithubHasNext(res.hasNextPage);
        setGithubWarning(res.apiWarning || null);
        setGithubPage(targetPage);

        if (notifyUser) {
          addToast(
            res.source === 'github_api'
              ? `Sincronizado con GitHub REST API (${res.commits.length} commits).`
              : `Historial cargado desde respaldo local de compilación (${res.commits.length} commits).`,
            'success'
          );
        }
      } finally {
        setIsLoadingCommits(false);
      }
    },
    [githubDateFrom, githubDateTo, githubSearch, addToast]
  );

  useEffect(() => {
    if (!isStrictTI) return;
    void loadGithubCommits(1, false);
  }, [isStrictTI, loadGithubCommits]);

  const filteredCommits = useMemo(() => {
    const q = githubSearch.trim().toLowerCase();
    const fromMs = githubDateFrom ? new Date(`${githubDateFrom}T00:00:00`).getTime() : null;
    const toMs = githubDateTo ? new Date(`${githubDateTo}T23:59:59`).getTime() : null;

    return commits.filter((c) => {
      const cMs = new Date(c.date).getTime();
      if (fromMs && !Number.isNaN(fromMs) && cMs < fromMs) return false;
      if (toMs && !Number.isNaN(toMs) && cMs > toMs) return false;
      if (q) {
        const hay = `${c.hash} ${c.author} ${c.message} ${c.body}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [commits, githubSearch, githubDateFrom, githubDateTo]);

  const toggleCommitBody = (fullHash: string) => {
    setExpandedCommitHashes((prev) => {
      const next = new Set(prev);
      if (next.has(fullHash)) next.delete(fullHash);
      else next.add(fullHash);
      return next;
    });
  };

  // =========================================================================
  // SUB-VISTA B: LÍNEA DE TIEMPO OPERATIVA Y DE TIEMPOS (audit_logs)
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

      if (auditCategory !== 'ALL' && getAuditCategory(entry.eventType) !== auditCategory) {
        return false;
      }

      if (q) {
        const hay = `${entry.actorName} ${entry.actorRole} ${entry.module} ${entry.eventType} ${entry.targetResource} ${entry.details} ${entry.previousValue || ''} ${entry.newValue || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [auditLogs, auditDatePreset, auditCustomFrom, auditCustomTo, auditCategory, auditSearch]);

  // =========================================================================
  // SUB-VISTA C: MANUAL TÉCNICO TI (MARKDOWN / PDF)
  // =========================================================================
  const [activeManualSectionId, setActiveManualSectionId] = useState<string>('all');

  const handleExportManualMarkdown = () => {
    const md = generateTechnicalManualMarkdown();
    downloadTextFile(
      md,
      `Manual_Tecnico_TI_${new Date().toISOString().slice(0, 10)}.md`,
      'text/markdown;charset=utf-8'
    );
    addToast('Manual técnico descargado en formato Markdown (.md).', 'success');
  };

  const handleExportManualPDF = () => {
    const printWin = window.open('', '_blank', 'width=960,height=780');
    if (!printWin) {
      addToast('Permite las ventanas emergentes para generar la vista PDF.', 'info');
      return;
    }

    const htmlSections = IT_MANUAL_SECTIONS.map(
      (sec) => `
      <section style="margin-bottom:24px;page-break-inside:avoid;">
        <h2 style="font-size:15px;color:#1d4ed8;border-bottom:1px solid #cbd5e1;padding-bottom:6px;margin-bottom:8px;">
          ${sec.code}. ${sec.title}
        </h2>
        <p style="font-size:12px;color:#334155;margin-bottom:10px;">${sec.summary}</p>
        ${sec.blocks
          .map(
            (b) => `
          <div style="margin-bottom:10px;">
            <h3 style="font-size:13px;color:#0f172a;margin-bottom:4px;">${b.subtitle}</h3>
            <ul style="margin:0;padding-left:18px;font-size:12px;color:#1e293b;line-height:1.5;">
              ${b.items.map((it) => `<li>${it}</li>`).join('')}
            </ul>
          </div>
        `
          )
          .join('')}
      </section>
    `
    ).join('');

    printWin.document.write(`
      <!doctype html>
      <html lang="es">
      <head>
        <meta charset="utf-8" />
        <title>Manual Técnico y Arquitectura del Sistema — TI Root</title>
        <style>
          body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; padding: 32px; color: #0f172a; }
          code { background: #f1f5f9; padding: 1px 4px; border-radius: 4px; font-size: 11px; }
        </style>
      </head>
      <body>
        <header style="border-bottom:2px solid #1d4ed8;padding-bottom:12px;margin-bottom:24px;">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#1d4ed8;">
            Documentación Técnica Exclusiva — Administrador TI (Root)
          </div>
          <h1 style="font-size:20px;margin:4px 0 6px 0;color:#0f172a;">
            Arquitectura, Modelo de Datos y Protocolos de Mantenimiento
          </h1>
          <div style="font-size:11px;color:#475569;">
            Generado: ${formatDateMexicoCity(new Date())} (America/Mexico_City)
          </div>
        </header>
        ${htmlSections}
      </body>
      </html>
    `);
    printWin.document.close();
    printWin.focus();
    setTimeout(() => {
      printWin.print();
    }, 250);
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
          Este módulo de documentación técnica y control de versiones solo está autorizado para el rol TI.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Cabecera Corporativa Limpia (Sin iconos decorativos en títulos) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700 block">
            Ajustes y Documentación Técnica • Exclusivo TI Root
          </span>
          <h2 className="text-lg font-bold text-slate-900 tracking-tight">
            Documentación del Sistema y Control de Versiones
          </h2>
          <p className="text-xs text-slate-500">
            Historial cronológico de GitHub, trazabilidad operativa en tiempo real (`audit_logs`) y arquitectura técnica del sistema.
          </p>
        </div>

        {/* Selector de las 3 Sub-vistas */}
        <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200 overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setActiveSubView('github')}
            className={`px-3.5 py-1.5 rounded-lg text-xs whitespace-nowrap transition-all cursor-pointer ${
              activeSubView === 'github'
                ? 'bg-blue-700 text-white font-semibold shadow-2xs'
                : 'text-slate-700 hover:text-slate-900 font-medium'
            }`}
          >
            Historial GitHub
          </button>
          <button
            type="button"
            onClick={() => setActiveSubView('audit_timeline')}
            className={`px-3.5 py-1.5 rounded-lg text-xs whitespace-nowrap transition-all cursor-pointer ${
              activeSubView === 'audit_timeline'
                ? 'bg-blue-700 text-white font-semibold shadow-2xs'
                : 'text-slate-700 hover:text-slate-900 font-medium'
            }`}
          >
            Bitácora Cronológica
          </button>
          <button
            type="button"
            onClick={() => setActiveSubView('manual')}
            className={`px-3.5 py-1.5 rounded-lg text-xs whitespace-nowrap transition-all cursor-pointer ${
              activeSubView === 'manual'
                ? 'bg-blue-700 text-white font-semibold shadow-2xs'
                : 'text-slate-700 hover:text-slate-900 font-medium'
            }`}
          >
            Manual Técnico TI
          </button>
        </div>
      </div>

      {/* =================================================================== */}
      {/* SUB-VISTA A: HISTORIAL DE MODIFICACIONES DE GITHUB                  */}
      {/* =================================================================== */}
      {activeSubView === 'github' && (
        <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden space-y-4 p-5">
          {/* Encabezado y Acciones */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Historial de Modificaciones de GitHub (Commits y Despliegues)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Repositorio: <span className="font-mono font-semibold text-blue-800">{repoLabel}</span> •{' '}
                Fuente:{' '}
                <span className="font-semibold text-slate-700">
                  {commitSource === 'github_api'
                    ? 'GitHub REST API en vivo'
                    : 'Respaldo local de compilación (/github-changelog.json)'}
                </span>
                {githubWarning ? ` • ${githubWarning}` : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isLoadingCommits}
                onClick={() => void loadGithubCommits(1, true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg shadow-2xs transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingCommits ? 'animate-spin' : ''}`} />
                <span>Sincronizar GitHub</span>
              </button>

              <button
                type="button"
                disabled={filteredCommits.length === 0}
                onClick={() => {
                  const md = exportCommitsToMarkdown(filteredCommits, repoLabel);
                  downloadTextFile(
                    md,
                    `Changelog_${repoLabel.replace('/', '_')}_${new Date().toISOString().slice(0, 10)}.md`,
                    'text/markdown;charset=utf-8'
                  );
                  addToast('Changelog exportado en Markdown (.md).', 'success');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-800 bg-white border border-blue-300 hover:bg-blue-50 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exportar .md</span>
              </button>

              <button
                type="button"
                disabled={filteredCommits.length === 0}
                onClick={() => {
                  const csv = exportCommitsToCSV(filteredCommits);
                  downloadTextFile(
                    csv,
                    `Changelog_${repoLabel.replace('/', '_')}_${new Date().toISOString().slice(0, 10)}.csv`,
                    'text/csv;charset=utf-8'
                  );
                  addToast('Changelog exportado en CSV (.csv).', 'success');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exportar .csv</span>
              </button>
            </div>
          </div>

          {/* Filtros de Búsqueda y Fechas */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-6 relative">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Palabra clave, hash o desarrollador
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={githubSearch}
                  onChange={(e) => setGithubSearch(e.target.value)}
                  placeholder="Ej. checklist, relevo, a4f91c2..."
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 outline-none focus:border-blue-700"
                />
              </div>
            </div>

            <div className="md:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Desde
              </label>
              <input
                type="date"
                value={githubDateFrom}
                onChange={(e) => setGithubDateFrom(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-900 outline-none focus:border-blue-700"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Hasta
              </label>
              <input
                type="date"
                value={githubDateTo}
                onChange={(e) => setGithubDateTo(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-900 outline-none focus:border-blue-700"
              />
            </div>
          </div>

          {/* Tabla Cronológica de Commits */}
          <div className="w-full overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[780px] text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  <th className="py-3 px-4 w-52">Fecha y Hora (MX)</th>
                  <th className="py-3 px-4 w-36">Versión / Hash</th>
                  <th className="py-3 px-4">Comentario / Descripción del Cambio</th>
                  <th className="py-3 px-4 w-44">Autor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {isLoadingCommits && filteredCommits.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-slate-500">
                      Consultando historial de commits...
                    </td>
                  </tr>
                ) : filteredCommits.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-slate-500">
                      No se encontraron commits con los criterios seleccionados.
                    </td>
                  </tr>
                ) : (
                  filteredCommits.map((commit) => {
                    const isExpanded = expandedCommitHashes.has(commit.fullHash);
                    return (
                      <tr key={commit.fullHash || commit.hash} className="hover:bg-blue-50/30 transition-colors align-top">
                        <td className="py-3 px-4 whitespace-nowrap font-medium text-slate-800 tabular-nums">
                          {formatDateMexicoCity(commit.date)}
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap">
                          <a
                            href={commit.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200 font-mono text-xs font-semibold hover:bg-blue-100 transition-colors"
                            title="Abrir commit en GitHub"
                          >
                            <span>#{commit.hash}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        </td>

                        <td className="py-3 px-4 text-slate-900">
                          <div className="font-semibold leading-snug">{commit.message}</div>
                          {commit.body && (
                            <div className="mt-1">
                              <button
                                type="button"
                                onClick={() => toggleCommitBody(commit.fullHash)}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                              >
                                <span>{isExpanded ? 'Ocultar detalle' : 'Ver detalle del commit'}</span>
                                {isExpanded ? (
                                  <ChevronUp className="w-3 h-3" />
                                ) : (
                                  <ChevronDown className="w-3 h-3" />
                                )}
                              </button>
                              {isExpanded && (
                                <pre className="mt-1.5 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-700 whitespace-pre-wrap font-sans leading-relaxed">
                                  {commit.body}
                                </pre>
                              )}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap text-slate-700 font-medium">
                          {commit.author}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pie de Paginación */}
          <div className="flex items-center justify-between pt-1 text-xs text-slate-500">
            <span className="tabular-nums">
              Mostrando <strong className="text-slate-900">{filteredCommits.length}</strong> registros (Página {githubPage})
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={githubPage <= 1 || isLoadingCommits}
                onClick={() => void loadGithubCommits(githubPage - 1, false)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Anterior</span>
              </button>
              <button
                type="button"
                disabled={!githubHasNext || isLoadingCommits}
                onClick={() => void loadGithubCommits(githubPage + 1, false)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                <span>Siguiente</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-VISTA B: LÍNEA DE TIEMPO OPERATIVA Y DE TIEMPOS (`audit_logs`)  */}
      {/* =================================================================== */}
      {activeSubView === 'audit_timeline' && (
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

          {/* Barra de Filtros Cronológicos */}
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

          {/* Rango Personalizado de Fechas y Horas */}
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

          {/* Timeline Vertical Cronológico */}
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
                  {/* Nodo de la línea de tiempo */}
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

      {/* =================================================================== */}
      {/* SUB-VISTA C: MANUAL TÉCNICO TI Y ARQUITECTURA                       */}
      {/* =================================================================== */}
      {activeSubView === 'manual' && (
        <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs p-5 space-y-5">
          {/* Cabecera con descargas Markdown / PDF */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Documentación Técnica y Arquitectura del Sistema (Manual TI)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Referencia oficial de infraestructura, colecciones Firestore, reglas RBAC y protocolos de soporte TI.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportManualMarkdown}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-800 bg-white border border-blue-300 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Descargar Markdown (.md)</span>
              </button>
              <button
                type="button"
                onClick={handleExportManualPDF}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg shadow-2xs transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Exportar / Imprimir PDF</span>
              </button>
            </div>
          </div>

          {/* Índice rápido de secciones */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveManualSectionId('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                activeManualSectionId === 'all'
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              Manual Completo (4 Secciones)
            </button>
            {IT_MANUAL_SECTIONS.map((sec) => (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveManualSectionId(sec.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  activeManualSectionId === sec.id
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {sec.code}. {sec.title}
              </button>
            ))}
          </div>

          {/* Secciones Documentadas */}
          <div className="space-y-5">
            {IT_MANUAL_SECTIONS.filter(
              (sec) => activeManualSectionId === 'all' || sec.id === activeManualSectionId
            ).map((sec) => (
              <section
                key={sec.id}
                className="border border-slate-200 rounded-xl overflow-hidden bg-white"
              >
                <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 block">
                      Sección {sec.code}
                    </span>
                    <h4 className="text-sm font-bold text-slate-900 mt-0.5">
                      {sec.title}
                    </h4>
                  </div>
                </div>

                <div className="p-5 space-y-4">
                  <p className="text-xs text-slate-600 leading-relaxed">{sec.summary}</p>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {sec.blocks.map((block) => (
                      <div
                        key={block.subtitle}
                        className="p-4 rounded-xl bg-slate-50/70 border border-slate-200 space-y-2"
                      >
                        <h5 className="text-xs font-bold text-blue-900 border-b border-slate-200 pb-1.5">
                          {block.subtitle}
                        </h5>
                        <ul className="space-y-1.5 text-xs text-slate-700 leading-relaxed list-disc pl-4">
                          {block.items.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
