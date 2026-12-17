import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const publicDir = path.join(projectRoot, 'public');
const fullHistoryOutputPath = path.join(publicDir, 'system-evolution-history.json');
const githubChangelogOutputPath = path.join(publicDir, 'github-changelog.json');
const agentMilestonesSnapshotPath = path.join(__dirname, 'agent-session-milestones.json');

const LOCAL_TRANSCRIPT_CANDIDATES = [
  'C:/Users/52449/.gemini/antigravity/brain/961c2cc1-c57e-46d0-a30f-4634ca0cc99d/.system_generated/logs/transcript.jsonl',
  path.join(projectRoot, '.gemini', 'transcript.jsonl'),
  path.join(projectRoot, '.antigravity', 'transcript.jsonl'),
];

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
        const author = (parts[2] || '').trim() || 'Desarrollador';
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

        // Extraer nombre de rama legible combinando mainHashes y %D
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

function cleanUserPromptText(rawContent) {
  let txt = String(rawContent || '');
  const reqMatch = txt.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/);
  if (reqMatch) {
    txt = reqMatch[1];
  }
  txt = txt
    .replace(/<[^>]+>/g, ' ')
    .replace(/\r\n/g, '\n')
    .trim();

  const lines = txt
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return { title: '', detail: '' };

  const rawFirst = lines[0].replace(/^#+\s*/, '').replace(/\*\*/g, '').trim();
  const title = rawFirst.length > 130 ? `${rawFirst.slice(0, 127)}...` : rawFirst;
  const detail = lines.join('\n').slice(0, 1600);
  return { title, detail };
}

function isTrivialLocalRunPrompt(title) {
  const t = title.toLowerCase().trim();
  if (!t || t.length < 3) return true;
  if (t === 'continua' || t === 'continuea' || t === 't') return true;
  if (/^(puedes |hola puedes )?ejecut(a|ar)/.test(t) && /loc(al|la)/.test(t)) return true;
  return false;
}

function extractAgentMilestonesFromTranscript() {
  for (const candidate of LOCAL_TRANSCRIPT_CANDIDATES) {
    if (!existsSync(candidate)) continue;
    try {
      const lines = readFileSync(candidate, 'utf8').split('\n').filter(Boolean);
      const milestones = [];

      for (const line of lines) {
        let entry;
        try {
          entry = JSON.parse(line);
        } catch {
          continue;
        }
        if (entry?.type !== 'USER_INPUT' || entry?.source !== 'USER_EXPLICIT') continue;
        const { title, detail } = cleanUserPromptText(entry.content);
        if (isTrivialLocalRunPrompt(title)) continue;

        const isoDate = entry.created_at || new Date().toISOString();
        milestones.push({
          id: `agent-step-${entry.step_index}`,
          origin: 'Historial Agente IA',
          stepIndex: entry.step_index,
          hash: `IA-${String(entry.step_index).padStart(4, '0')}`,
          fullHash: `agent-session-step-${entry.step_index}`,
          author: 'Sesión Agente IA (Antigravity)',
          branch: 'workspace-local',
          date: isoDate,
          dateFormattedMX: formatMexicoDateTime(isoDate),
          message: title,
          body: detail !== title ? detail : '',
          filesChanged: [],
          statSummary: 'Hito de arquitectura e implementación asistida por IA',
          url: '',
        });
      }

      if (milestones.length > 0) {
        writeFileSync(agentMilestonesSnapshotPath, JSON.stringify(milestones, null, 2), 'utf8');
        return milestones;
      }
    } catch (err) {
      console.warn('[prebuild] Error leyendo transcript local del agente:', err?.message || err);
    }
  }

  // Fallback si no estamos en la máquina donde vive transcript.jsonl: leer snapshot versionado
  if (existsSync(agentMilestonesSnapshotPath)) {
    try {
      const parsed = JSON.parse(readFileSync(agentMilestonesSnapshotPath, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  return [];
}

function generateFullHistory() {
  if (!existsSync(publicDir)) {
    mkdirSync(publicDir, { recursive: true });
  }

  const { owner, repo } = resolveGithubRepoFromRemote();
  const gitCommits = parseGitCommitsFullHistory(owner, repo);
  const agentMilestones = extractAgentMilestonesFromTranscript();

  // 1. Mantener public/github-changelog.json (más recientes primero, compatible con fetchGithubCommits)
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

  // 2. Fusionar ambos orígenes en public/system-evolution-history.json ordenado cronológicamente desde Día 1
  const combinedChronological = [...gitCommits, ...agentMilestones].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  const firstEntryDate = combinedChronological[0]?.date || null;
  const latestEntryDate =
    combinedChronological[combinedChronological.length - 1]?.date || null;

  writeFileSync(
    fullHistoryOutputPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        owner,
        repo,
        totalGitCommits: gitCommits.length,
        totalAgentMilestones: agentMilestones.length,
        totalEntries: combinedChronological.length,
        firstEntryDate,
        latestEntryDate,
        entries: combinedChronological,
      },
      null,
      2
    ),
    'utf8'
  );

  console.log(
    `[prebuild] Historial completo generado: ${gitCommits.length} commits Git + ${agentMilestones.length} hitos Agente IA = ${combinedChronological.length} eventos totales.`
  );
}

generateFullHistory();
