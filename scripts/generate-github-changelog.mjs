import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const publicDir = path.join(projectRoot, 'public');
const outputPath = path.join(publicDir, 'github-changelog.json');

const RECORD_SEP = '<<<__GIT_REC__>>>';
const FIELD_SEP = '<<<__GIT_FLD__>>>';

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
    // Fallback al repositorio corporativo conocido
  }
  return { owner: 'bytewisemx', repo: 'checkin-rb' };
}

function generateChangelog() {
  if (!existsSync(publicDir)) {
    mkdirSync(publicDir, { recursive: true });
  }

  const { owner, repo } = resolveGithubRepoFromRemote();
  const format = `%h${FIELD_SEP}%H${FIELD_SEP}%an${FIELD_SEP}%ae${FIELD_SEP}%aI${FIELD_SEP}%s${FIELD_SEP}%b${RECORD_SEP}`;

  try {
    const rawLog = execSync(`git log -n 200 --pretty=format:"${format}"`, {
      cwd: projectRoot,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
    });

    const commits = rawLog
      .split(RECORD_SEP)
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map((entry) => {
        const [hash = '', fullHash = '', author = '', authorEmail = '', date = '', message = '', body = ''] =
          entry.split(FIELD_SEP);
        return {
          hash: hash.trim(),
          fullHash: fullHash.trim(),
          author: author.trim() || 'Desarrollador',
          authorEmail: authorEmail.trim(),
          date: date.trim(),
          message: message.trim(),
          body: body.trim(),
          url: `https://github.com/${owner}/${repo}/commit/${fullHash.trim()}`,
        };
      })
      .filter((c) => c.hash && c.message);

    const payload = {
      generatedAt: new Date().toISOString(),
      owner,
      repo,
      total: commits.length,
      commits,
    };

    writeFileSync(outputPath, JSON.stringify(payload, null, 2), 'utf8');
    console.log(`[prebuild] github-changelog.json generado (${commits.length} commits).`);
  } catch (err) {
    console.warn('[prebuild] No se pudo ejecutar git log; conservando respaldo si existe.', err?.message || err);
    if (!existsSync(outputPath)) {
      writeFileSync(
        outputPath,
        JSON.stringify({ generatedAt: new Date().toISOString(), owner, repo, total: 0, commits: [] }, null, 2),
        'utf8'
      );
    }
  }
}

generateChangelog();
