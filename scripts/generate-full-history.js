import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const publicDir = path.join(projectRoot, 'public');
const fullHistoryOutputPath = path.join(publicDir, 'system-evolution-history.json');
const githubChangelogOutputPath = path.join(publicDir, 'github-changelog.json');

const RECORD_SEP = '<<<__GIT_REC_FULL__>>>';
const FIELD_SEP = '<<<__GIT_FLD_FULL__>>>';

function formatMexicoDateTime(isoString) {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return 'Fecha no disponible';
  const datePart = new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
    .format(d)
    .replace('.', '')
    .replace(/\b([a-záéíóúñ]+)/gi, (w) => w.charAt(0).toUpperCase() + w.slice(1));

  const timePart = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Mexico_City',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);

  return `${datePart} • ${timePart}`;
}

function resolveGithubRepoFromRemote() {
  try {
    const remoteUrl = execSync('git config --get remote.origin.url', {
      cwd: projectRoot,
      encoding: 'utf8',
    }).trim();
    const match = remoteUrl.match(/github\.com[:/]([^/]+)\/([^/.]+)(?:\.git)?$/i);
    if (match) {
      return { owner: match[1], repo: match[2] };
    }
  } catch {
    // Fallback al repositorio oficial
  }
  return { owner: 'bytewisemx', repo: 'checkin-rb' };
}

function getMainBranchHashSet() {
  try {
    const out = execSync('git rev-list main', {
      cwd: projectRoot,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
    });
    return new Set(out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
  } catch {
    return new Set();
  }
}

function parseGitCommitsFullHistory(owner, repo) {
  const mainHashes = getMainBranchHashSet();
  const format = `%h${FIELD_SEP}%H${FIELD_SEP}%an${FIELD_SEP}%ae${FIELD_SEP}%aI${FIELD_SEP}%D${FIELD_SEP}%s${FIELD_SEP}%b${FIELD_SEP}`;
  try {
    const raw = execSync(
      `git log --all --full-history --reverse --stat --pretty=format:"${RECORD_SEP}${format}"`,
      {
        cwd: projectRoot,
        encoding: 'utf8',
        maxBuffer: 25 * 1024 * 1024,
      }
    );

    const commits = raw
      .split(RECORD_SEP)
      .map((chunk) => chunk.trim())
      .filter(Boolean)
      .map((chunk) => {
        const parts = chunk.split(FIELD_SEP);
        const hash = (parts[0] || '').trim();
        const fullHash = (parts[1] || '').trim();
        const author = (parts[2] || '').trim() || 'OscarThomason';
        const authorEmail = (parts[3] || '').trim();
        const date = (parts[4] || '').trim();
        const refsRaw = (parts[5] || '').trim();
        const message = (parts[6] || '').trim();
        const body = (parts[7] || '').trim();
        const statRaw = (parts.slice(8).join(FIELD_SEP) || '').trim();

        const statLines = statRaw
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);

        let statSummary = '';
        const filesChanged = [];
        statLines.forEach((line) => {
          if (line.includes('file changed') || line.includes('files changed')) {
            statSummary = line;
          } else if (line.includes('|')) {
            filesChanged.push(line);
          }
        });

        let branch = mainHashes.has(fullHash) ? 'main' : 'origin/gh-pages';
        if (refsRaw) {
          const cleanRefs = refsRaw
            .split(',')
            .map((r) => r.trim().replace(/^HEAD ->\s*/i, ''))
            .filter(Boolean);
          if (cleanRefs.length > 0 && !mainHashes.has(fullHash)) {
            branch = cleanRefs.join(', ');
          }
        }

        return {
          id: `git-${fullHash || hash}`,
          origin: 'GitHub Commit',
          hash,
          fullHash,
          author,
          authorEmail,
          branch,
          date,
          dateFormattedMX: formatMexicoDateTime(date),
          message,
          body,
          filesChanged,
          statSummary,
          url: `https://github.com/${owner}/${repo}/commit/${fullHash || hash}`,
        };
      })
      .filter((c) => c.hash && c.message);

    return commits;
  } catch (err) {
    console.warn('[prebuild] No se pudo leer git log completo:', err?.message || err);
    return [];
  }
}

function generateFullHistory() {
  if (!existsSync(publicDir)) {
    mkdirSync(publicDir, { recursive: true });
  }

  const { owner, repo } = resolveGithubRepoFromRemote();
  const gitCommits = parseGitCommitsFullHistory(owner, repo);

  // 1. Mantener public/github-changelog.json (más recientes primero)
  const commitsDesc = [...gitCommits].reverse().map((c) => ({
    hash: c.hash,
    fullHash: c.fullHash,
    author: c.author,
    authorEmail: c.authorEmail,
    branch: c.branch,
    date: c.date,
    message: c.message,
    body: c.body,
    filesChanged: c.filesChanged,
    statSummary: c.statSummary,
    url: c.url,
  }));

  writeFileSync(
    githubChangelogOutputPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        owner,
        repo,
        total: commitsDesc.length,
        commits: commitsDesc,
      },
      null,
      2
    ),
    'utf8'
  );

  // 2. Guardar únicamente commits reales de Git ordenados cronológicamente en public/system-evolution-history.json
  const chronologicalCommits = [...gitCommits].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  const firstEntryDate = chronologicalCommits[0]?.date || null;
  const latestEntryDate =
    chronologicalCommits[chronologicalCommits.length - 1]?.date || null;

  writeFileSync(
    fullHistoryOutputPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        owner,
        repo,
        totalGitCommits: chronologicalCommits.length,
        totalEntries: chronologicalCommits.length,
        firstEntryDate,
        latestEntryDate,
        entries: chronologicalCommits,
      },
      null,
      2
    ),
    'utf8'
  );

  console.log(
    `[prebuild] Historial de commits generado: ${chronologicalCommits.length} commits en total.`
  );
}

generateFullHistory();
