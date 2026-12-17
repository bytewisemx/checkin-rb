export interface GithubCommitRecord {
  hash: string;
  fullHash: string;
  author: string;
  authorEmail?: string;
  avatarUrl?: string;
  date: string; // ISO 8601
  message: string;
  body: string;
  url: string;
}

export interface FetchGithubCommitsParams {
  page?: number;
  perPage?: number;
  sinceIso?: string;
  untilIso?: string;
  searchQuery?: string;
}

export interface FetchGithubCommitsResult {
  commits: GithubCommitRecord[];
  source: 'github_api' | 'local_build_changelog';
  repoOwner: string;
  repoName: string;
  hasNextPage: boolean;
  generatedAt?: string;
  apiWarning?: string;
}

const DEFAULT_OWNER = 'bytewisemx';
const DEFAULT_REPO = 'checkin-rb';

export function getGithubRepoConfig() {
  const owner = (import.meta.env.VITE_GITHUB_OWNER || DEFAULT_OWNER).trim();
  const repo = (import.meta.env.VITE_GITHUB_REPO || DEFAULT_REPO).trim();
  const token = (import.meta.env.VITE_GITHUB_TOKEN || '').trim();
  return { owner, repo, token };
}

/**
 * Formatea una fecha ISO a la zona horaria oficial de México (America/Mexico_City)
 * Ej. "11 Dic 2026 • 10:42 AM"
 */
export function formatDateMexicoCity(dateValue: string | number | Date): string {
  const d = dateValue instanceof Date ? dateValue : new Date(dateValue);
  if (Number.isNaN(d.getTime())) return 'Fecha no disponible';

  const datePart = new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
    .format(d)
    .replace('.', '');

  const capitalizedDate = datePart.replace(
    /\b([a-záéíóúñ]+)/gi,
    (word) => word.charAt(0).toUpperCase() + word.slice(1)
  );

  const timePart = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Mexico_City',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);

  return `${capitalizedDate} • ${timePart}`;
}

function splitCommitTitleAndBody(fullMessage: string): { message: string; body: string } {
  const normalized = (fullMessage || '').replace(/\r\n/g, '\n');
  const firstBreak = normalized.indexOf('\n');
  if (firstBreak === -1) {
    return { message: normalized.trim(), body: '' };
  }
  return {
    message: normalized.slice(0, firstBreak).trim(),
    body: normalized.slice(firstBreak + 1).trim(),
  };
}

function filterCommitsLocal(
  commits: GithubCommitRecord[],
  params: FetchGithubCommitsParams
): GithubCommitRecord[] {
  const q = (params.searchQuery || '').trim().toLowerCase();
  const sinceMs = params.sinceIso ? new Date(params.sinceIso).getTime() : null;
  const untilMs = params.untilIso ? new Date(params.untilIso).getTime() : null;

  return commits.filter((c) => {
    const cTime = new Date(c.date).getTime();
    if (sinceMs && !Number.isNaN(sinceMs) && cTime < sinceMs) return false;
    if (untilMs && !Number.isNaN(untilMs) && cTime > untilMs) return false;

    if (q) {
      const hay = `${c.hash} ${c.fullHash} ${c.author} ${c.message} ${c.body}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

async function fetchFallbackBuildChangelog(): Promise<{
  commits: GithubCommitRecord[];
  generatedAt?: string;
}> {
  const baseUrl = import.meta.env.BASE_URL || '/';
  const candidates = [
    `${baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`}github-changelog.json`,
    '/github-changelog.json',
  ];

  for (const url of Array.from(new Set(candidates))) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) continue;
      const json = await res.json();
      const rawCommits = Array.isArray(json?.commits) ? json.commits : [];
      const parsed: GithubCommitRecord[] = rawCommits.map((item: any) => ({
        hash: String(item.hash || '').slice(0, 7),
        fullHash: String(item.fullHash || item.hash || ''),
        author: String(item.author || 'Desarrollador'),
        authorEmail: item.authorEmail ? String(item.authorEmail) : undefined,
        date: String(item.date || ''),
        message: String(item.message || ''),
        body: String(item.body || ''),
        url:
          String(item.url || '') ||
          `https://github.com/${DEFAULT_OWNER}/${DEFAULT_REPO}/commit/${String(item.fullHash || item.hash || '')}`,
      }));
      return {
        commits: parsed,
        generatedAt: json?.generatedAt ? String(json.generatedAt) : undefined,
      };
    } catch {
      // Probar siguiente candidato
    }
  }

  return { commits: [] };
}

/**
 * Extrae el historial de commits del repositorio:
 * - Fuente primaria: GitHub REST API con soporte para paginación, filtros y Bearer Token opcional.
 * - Fallback automático: `/github-changelog.json` generado en `prebuild` desde `git log`.
 */
export async function fetchGithubCommits(
  params: FetchGithubCommitsParams = {}
): Promise<FetchGithubCommitsResult> {
  const { owner, repo, token } = getGithubRepoConfig();
  const page = Math.max(1, params.page || 1);
  const perPage = Math.min(100, Math.max(10, params.perPage || 100));

  const queryParams = new URLSearchParams({
    per_page: String(perPage),
    page: String(page),
  });
  if (params.sinceIso) queryParams.set('since', params.sinceIso);
  if (params.untilIso) queryParams.set('until', params.untilIso);

  const endpoint = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
    repo
  )}/commits?${queryParams.toString()}`;

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const response = await fetch(endpoint, { headers, cache: 'no-store' });
    if (!response.ok) {
      throw new Error(`GitHub API HTTP ${response.status}`);
    }

    const data = await response.json();
    if (!Array.isArray(data)) {
      throw new Error('Respuesta inesperada de GitHub REST API.');
    }

    const mapped: GithubCommitRecord[] = data.map((item: any) => {
      const fullHash = String(item?.sha || '');
      const rawMessage = String(item?.commit?.message || '');
      const { message, body } = splitCommitTitleAndBody(rawMessage);
      return {
        hash: fullHash.slice(0, 7),
        fullHash,
        author: String(
          item?.commit?.author?.name || item?.author?.login || 'Desarrollador'
        ),
        authorEmail: item?.commit?.author?.email
          ? String(item.commit.author.email)
          : undefined,
        avatarUrl: item?.author?.avatar_url ? String(item.author.avatar_url) : undefined,
        date: String(
          item?.commit?.author?.date ||
            item?.commit?.committer?.date ||
            new Date().toISOString()
        ),
        message,
        body,
        url: String(
          item?.html_url || `https://github.com/${owner}/${repo}/commit/${fullHash}`
        ),
      };
    });

    const filtered = filterCommitsLocal(mapped, { searchQuery: params.searchQuery });
    const linkHeader = response.headers.get('link') || '';
    const hasNextPage = linkHeader.includes('rel="next"') || data.length === perPage;

    return {
      commits: filtered,
      source: 'github_api',
      repoOwner: owner,
      repoName: repo,
      hasNextPage,
    };
  } catch (apiErr: any) {
    // Fallback automático al archivo estático generado en build
    const fallback = await fetchFallbackBuildChangelog();
    const filteredAll = filterCommitsLocal(fallback.commits, params);
    const startIdx = (page - 1) * perPage;
    const paged = filteredAll.slice(startIdx, startIdx + perPage);

    return {
      commits: paged,
      source: 'local_build_changelog',
      repoOwner: owner,
      repoName: repo,
      hasNextPage: startIdx + perPage < filteredAll.length,
      generatedAt: fallback.generatedAt,
      apiWarning: apiErr?.message
        ? `Usando respaldo local de compilación (${apiErr.message}).`
        : 'Usando respaldo local de compilación.',
    };
  }
}

export function exportCommitsToMarkdown(
  commits: GithubCommitRecord[],
  repoLabel: string
): string {
  const lines = [
    `# Changelog del Sistema — ${repoLabel}`,
    ``,
    `Generado: ${formatDateMexicoCity(new Date())} (America/Mexico_City)`,
    `Total de versiones incluidas: ${commits.length}`,
    ``,
    `| Fecha y Hora (MX) | Hash | Autor | Descripción del Cambio |`,
    `| --- | --- | --- | --- |`,
    ...commits.map((c) => {
      const safeMsg = (c.message || '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
      return `| ${formatDateMexicoCity(c.date)} | [\`#${c.hash}\`](${c.url}) | ${c.author} | ${safeMsg} |`;
    }),
  ];

  const withBody = commits.filter((c) => c.body);
  if (withBody.length > 0) {
    lines.push('', '## Detalle Extendido de Commits', '');
    withBody.forEach((c) => {
      lines.push(`### \`#${c.hash}\` — ${c.message}`, `- **Fecha:** ${formatDateMexicoCity(c.date)}`, `- **Autor:** ${c.author}`, '', c.body, '');
    });
  }

  return lines.join('\n');
}

export function exportCommitsToCSV(commits: GithubCommitRecord[]): string {
  const headers = ['Fecha y Hora (MX)', 'Hash', 'Hash Completo', 'Autor', 'Mensaje', 'Detalle', 'URL GitHub'];
  const rows = commits.map((c) => [
    `"${formatDateMexicoCity(c.date)}"`,
    `"#${c.hash}"`,
    `"${c.fullHash}"`,
    `"${(c.author || '').replace(/"/g, '""')}"`,
    `"${(c.message || '').replace(/"/g, '""')}"`,
    `"${(c.body || '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`,
    `"${c.url}"`,
  ]);
  return '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

export type EvolutionOrigin = 'GitHub Commit' | 'Historial Agente IA';

export interface SystemEvolutionEntry {
  id: string;
  origin: EvolutionOrigin;
  hash: string;
  fullHash: string;
  author: string;
  authorEmail?: string;
  branch: string;
  date: string;
  dateFormattedMX?: string;
  message: string;
  body: string;
  filesChanged: string[];
  statSummary: string;
  url: string;
}

export interface FetchEvolutionHistoryResult {
  entries: SystemEvolutionEntry[];
  totalGitCommits: number;
  totalAgentMilestones: number;
  firstEntryDate: string | null;
  latestEntryDate: string | null;
  repoOwner: string;
  repoName: string;
  syncedWithGithubApi: boolean;
  warning?: string;
}

async function fetchStaticSystemEvolutionJson(): Promise<{
  entries: SystemEvolutionEntry[];
  owner: string;
  repo: string;
  firstEntryDate: string | null;
  latestEntryDate: string | null;
}> {
  const baseUrl = import.meta.env.BASE_URL || '/';
  const candidates = [
    `${baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`}system-evolution-history.json`,
    '/system-evolution-history.json',
  ];

  for (const url of Array.from(new Set(candidates))) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) continue;
      const json = await res.json();
      const raw = Array.isArray(json?.entries) ? json.entries : [];
      const entries: SystemEvolutionEntry[] = raw.map((e: any) => ({
        id: String(e.id || `${e.origin}-${e.fullHash || e.hash}`),
        origin: e.origin === 'Historial Agente IA' ? 'Historial Agente IA' : 'GitHub Commit',
        hash: String(e.hash || ''),
        fullHash: String(e.fullHash || e.hash || ''),
        author: String(e.author || 'Desarrollador'),
        authorEmail: e.authorEmail ? String(e.authorEmail) : undefined,
        branch: String(e.branch || 'main'),
        date: String(e.date || ''),
        dateFormattedMX: e.dateFormattedMX ? String(e.dateFormattedMX) : undefined,
        message: String(e.message || ''),
        body: String(e.body || ''),
        filesChanged: Array.isArray(e.filesChanged) ? e.filesChanged.map(String) : [],
        statSummary: String(e.statSummary || ''),
        url: String(e.url || ''),
      }));
      return {
        entries,
        owner: String(json?.owner || DEFAULT_OWNER),
        repo: String(json?.repo || DEFAULT_REPO),
        firstEntryDate: json?.firstEntryDate || null,
        latestEntryDate: json?.latestEntryDate || null,
      };
    } catch {
      // Probar siguiente ruta
    }
  }

  return {
    entries: [],
    owner: DEFAULT_OWNER,
    repo: DEFAULT_REPO,
    firstEntryDate: null,
    latestEntryDate: null,
  };
}

/**
 * Carga la reconstrucción histórica completa (`public/system-evolution-history.json`)
 * y opcionalmente sincroniza commits nuevos desde GitHub REST API sin duplicar hashes.
 */
export async function fetchSystemEvolutionHistory(
  syncWithRemoteApi = false
): Promise<FetchEvolutionHistoryResult> {
  const { owner, repo } = getGithubRepoConfig();
  const baseData = await fetchStaticSystemEvolutionJson();
  const mergedMap = new Map<string, SystemEvolutionEntry>();

  baseData.entries.forEach((entry) => {
    const key =
      entry.origin === 'GitHub Commit' && entry.fullHash
        ? `git-${entry.fullHash}`
        : entry.id;
    mergedMap.set(key, entry);
  });

  let syncedWithGithubApi = false;
  let warning: string | undefined;

  if (syncWithRemoteApi) {
    try {
      const remoteRes = await fetchGithubCommits({ page: 1, perPage: 100 });
      if (remoteRes.source === 'github_api') {
        syncedWithGithubApi = true;
        remoteRes.commits.forEach((c) => {
          const key = `git-${c.fullHash || c.hash}`;
          if (!mergedMap.has(key)) {
            mergedMap.set(key, {
              id: key,
              origin: 'GitHub Commit',
              hash: c.hash,
              fullHash: c.fullHash,
              author: c.author,
              authorEmail: c.authorEmail,
              branch: 'main (GitHub Live)',
              date: c.date,
              dateFormattedMX: formatDateMexicoCity(c.date),
              message: c.message,
              body: c.body,
              filesChanged: [],
              statSummary: 'Sincronizado en vivo desde GitHub REST API',
              url: c.url,
            });
          }
        });
      } else if (remoteRes.apiWarning) {
        warning = remoteRes.apiWarning;
      }
    } catch (err: any) {
      warning = err?.message || 'No se pudo consultar GitHub REST API.';
    }
  }

  const allSorted = Array.from(mergedMap.values()).sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  const totalGitCommits = allSorted.filter((e) => e.origin === 'GitHub Commit').length;
  const totalAgentMilestones = allSorted.filter((e) => e.origin === 'Historial Agente IA').length;

  return {
    entries: allSorted,
    totalGitCommits,
    totalAgentMilestones,
    firstEntryDate: allSorted[0]?.date || baseData.firstEntryDate,
    latestEntryDate: allSorted[allSorted.length - 1]?.date || baseData.latestEntryDate,
    repoOwner: owner || baseData.owner,
    repoName: repo || baseData.repo,
    syncedWithGithubApi,
    warning,
  };
}

export function exportEvolutionHistoryToMarkdown(
  entries: SystemEvolutionEntry[],
  repoLabel: string
): string {
  const lines: string[] = [
    `# Reconstrucción Histórica Completa del Sistema — ${repoLabel}`,
    '',
    `Generado: ${formatDateMexicoCity(new Date())} (America/Mexico_City)`,
    `Eventos totales incluidos: ${entries.length}`,
    '',
    '| Fecha y Hora (MX) | Origen | Hash / ID | Rama | Autor | Hito / Cambio |',
    '| --- | --- | --- | --- | --- | --- |',
  ];

  entries.forEach((e) => {
    const safeMsg = (e.message || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
    const hashCell = e.url ? `[\`#${e.hash}\`](${e.url})` : `\`${e.hash}\``;
    lines.push(
      `| ${e.dateFormattedMX || formatDateMexicoCity(e.date)} | ${e.origin} | ${hashCell} | ${e.branch} | ${e.author} | ${safeMsg} |`
    );
  });

  const detailed = entries.filter((e) => e.body || e.filesChanged.length > 0);
  if (detailed.length > 0) {
    lines.push('', '## Detalle Técnico y Archivos Modificados', '');
    detailed.forEach((e) => {
      lines.push(
        `### ${e.hash} — ${e.message}`,
        `- **Origen:** ${e.origin} (${e.branch})`,
        `- **Fecha (MX):** ${e.dateFormattedMX || formatDateMexicoCity(e.date)}`,
        `- **Autor:** ${e.author}`,
        e.statSummary ? `- **Resumen:** ${e.statSummary}` : '',
        ''
      );
      if (e.body) {
        lines.push(e.body, '');
      }
      if (e.filesChanged.length > 0) {
        lines.push('```text', ...e.filesChanged, '```', '');
      }
    });
  }

  return lines.filter((l) => l !== undefined).join('\n');
}

export function exportEvolutionHistoryToCSV(entries: SystemEvolutionEntry[]): string {
  const headers = [
    'Fecha y Hora (MX)',
    'Origen',
    'Hash / ID',
    'Rama',
    'Autor',
    'Titulo',
    'Resumen Archivos',
    'Detalle',
    'URL GitHub',
  ];
  const rows = entries.map((e) => [
    `"${e.dateFormattedMX || formatDateMexicoCity(e.date)}"`,
    `"${e.origin}"`,
    `"${e.hash}"`,
    `"${e.branch}"`,
    `"${(e.author || '').replace(/"/g, '""')}"`,
    `"${(e.message || '').replace(/"/g, '""')}"`,
    `"${(e.statSummary || '').replace(/"/g, '""')}"`,
    `"${(e.body || '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`,
    `"${e.url || ''}"`,
  ]);
  return '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}
