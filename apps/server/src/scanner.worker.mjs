import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parentPort, workerData } from 'node:worker_threads';
import crypto from 'node:crypto';

const DEFAULT_IGNORE = new Set([
  '.git',
  'node_modules',
  '.cache',
  '.npm',
  '.yarn',
  '.pnpm-store',
  '.cargo',
  '.rustup',
  '.next',
  '.nuxt',
  '.terraform',
  '.venv',
  'dist',
  'build',
  'coverage',
  '.idea',
  '.vscode'
]);

const input = workerData;
let cancelled = false;

parentPort?.on('message', (message) => {
  if (message?.type === 'cancel') {
    cancelled = true;
  }
});

function emit(type, payload) {
  parentPort?.postMessage({ type, ...payload });
}

function runGit(repoPath, args, timeoutMs = 2500) {
  try {
    return execFileSync('git', ['-C', repoPath, ...args], {
      encoding: 'utf8',
      timeout: timeoutMs,
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
  } catch {
    return '';
  }
}

function repoIdFromPath(repoPath) {
  return crypto.createHash('sha1').update(repoPath).digest('hex').slice(0, 16);
}

function remoteHostFromUrl(remoteUrl) {
  if (!remoteUrl) return 'local';
  if (remoteUrl.startsWith('git@')) {
    const host = remoteUrl.split('@')[1]?.split(':')[0];
    return host || 'ssh';
  }
  try {
    return new URL(remoteUrl).host || 'remote';
  } catch {
    return 'remote';
  }
}

function parseGitFilePointer(gitFile) {
  try {
    const value = fs.readFileSync(gitFile, 'utf8').trim();
    const match = /^gitdir:\s*(.+)$/i.exec(value);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function getRemotes(repoPath) {
  const out = runGit(repoPath, ['remote', '-v']);
  if (!out) return [];
  const urls = new Set();
  for (const line of out.split('\n')) {
    const parts = line.trim().split(/\s+/g);
    if (parts.length >= 2 && line.includes('(fetch)')) urls.add(parts[1]);
  }
  return [...urls];
}

function getDefaultBranch(repoPath) {
  return runGit(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD']) || 'unknown';
}

function isDirty(repoPath) {
  return runGit(repoPath, ['status', '--porcelain', '--untracked-files=no']).length > 0;
}

function getLastCommit(repoPath) {
  const out = runGit(repoPath, ['log', '-1', '--pretty=format:%ct%x1f%s']);
  if (!out) return {};
  const [epoch, subject] = out.split('\x1f');
  const sec = Number(epoch);
  return {
    at: Number.isFinite(sec) ? new Date(sec * 1000).toISOString() : undefined,
    message: subject || ''
  };
}

function readRepoSummary(repoPath, lastCommitMessage) {
  const signals = [];
  const tags = new Set();
  let confidence = 'low';
  let sentence = 'Local repository. Summary inferred from manifests and structure.';

  const readmeCandidates = ['README.md', 'README', 'readme.md'];
  for (const fileName of readmeCandidates) {
    const full = path.join(repoPath, fileName);
    if (!fs.existsSync(full)) continue;
    try {
      const useful = fs
        .readFileSync(full, 'utf8')
        .split('\n')
        .slice(0, 24)
        .map((line) => line.replace(/^#+\s*/, '').trim())
        .find((line) => line && !line.startsWith('!['));

      if (useful) {
        sentence = useful.length > 180 ? `${useful.slice(0, 177)}...` : useful;
        signals.push('readme');
        confidence = 'high';
      }
    } catch {
      // ignore
    }
    break;
  }

  const packageJson = path.join(repoPath, 'package.json');
  if (fs.existsSync(packageJson)) {
    signals.push('package.json');
    tags.add('node');
    try {
      const parsed = JSON.parse(fs.readFileSync(packageJson, 'utf8'));
      if (parsed?.description && confidence !== 'high') {
        sentence = String(parsed.description).slice(0, 180);
        confidence = 'medium';
      }
    } catch {
      // ignore
    }
  }

  if (fs.existsSync(path.join(repoPath, 'pyproject.toml')) || fs.existsSync(path.join(repoPath, 'requirements.txt'))) {
    signals.push('python');
    tags.add('python');
  }
  if (fs.existsSync(path.join(repoPath, 'go.mod'))) {
    signals.push('go.mod');
    tags.add('go');
  }
  if (fs.existsSync(path.join(repoPath, 'Cargo.toml'))) {
    signals.push('cargo');
    tags.add('rust');
  }

  try {
    const top = fs
      .readdirSync(repoPath, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);

    if (top.includes('apps')) tags.add('app');
    if (top.includes('services')) tags.add('service');
    if (top.includes('infra')) tags.add('infra');
    if (top.includes('docs')) tags.add('docs');
  } catch {
    // ignore
  }

  if (lastCommitMessage && confidence === 'low') {
    sentence = `Recent focus: ${String(lastCommitMessage).slice(0, 140)}`;
    signals.push('last-commit');
    confidence = 'medium';
  }

  return {
    sentence,
    tags: [...tags],
    confidence,
    signals
  };
}

function shouldSkipDir(name, includeHidden, ignoreSet) {
  if (name === '.git') return true;
  if (ignoreSet.has(name)) return true;
  if (!includeHidden && name.startsWith('.')) return true;
  return false;
}

function buildRepoRecord(repoPath, root, gitType, gitMetaPath) {
  const remotes = getRemotes(repoPath);
  const remoteHosts = [...new Set(remotes.map(remoteHostFromUrl))];
  const last = getLastCommit(repoPath);

  return {
    id: repoIdFromPath(repoPath),
    path: repoPath,
    name: path.basename(repoPath),
    root,
    shortPath: path.relative(root, repoPath) || '.',
    gitType,
    gitMetaPath,
    gitDirPointer: gitType === 'file' ? parseGitFilePointer(gitMetaPath) : null,
    remotes,
    remoteHosts,
    defaultBranch: getDefaultBranch(repoPath),
    dirty: isDirty(repoPath),
    lastCommitAt: last.at,
    lastCommitMessage: last.message,
    summary: readRepoSummary(repoPath, last.message)
  };
}

function runScan(config) {
  const roots = (config.roots || [])
    .map((root) => path.resolve(root))
    .filter((root) => root.length > 0 && fs.existsSync(root) && fs.statSync(root).isDirectory());

  if (roots.length === 0) {
    emit('error', { message: 'No valid roots provided.' });
    return;
  }

  const ignoreSet = new Set([...DEFAULT_IGNORE, ...((config.ignore || []).filter(Boolean))]);
  const maxDepth = Math.max(2, Math.min(30, Number(config.maxDepth || 16)));
  const seen = new Set();
  const repoSeen = new Set();
  let scannedDirs = 0;
  let reposFound = 0;

  for (const root of roots) {
    if (cancelled) {
      emit('cancelled', { scannedDirs, reposFound });
      return;
    }

    const stack = [{ dir: root, depth: 0 }];

    while (stack.length > 0) {
      if (cancelled) {
        emit('cancelled', { scannedDirs, reposFound });
        return;
      }

      const { dir, depth } = stack.pop();

      let realPath;
      try {
        realPath = fs.realpathSync(dir);
      } catch {
        emit('warning', { message: `Unreadable path: ${dir}` });
        continue;
      }

      if (seen.has(realPath)) continue;
      seen.add(realPath);

      let entries;
      try {
        entries = fs.readdirSync(realPath, { withFileTypes: true });
      } catch {
        emit('warning', { message: `Unable to list: ${realPath}` });
        continue;
      }

      scannedDirs += 1;
      if (scannedDirs % 50 === 0) {
        emit('progress', { scannedDirs, reposFound, currentPath: realPath });
      }

      const gitDirEntry = entries.find((entry) => entry.isDirectory() && entry.name === '.git');
      const gitFileEntry = entries.find((entry) => entry.isFile() && entry.name === '.git');

      if (gitDirEntry || gitFileEntry) {
        const gitMetaPath = path.join(realPath, '.git');
        const repo = buildRepoRecord(realPath, root, gitDirEntry ? 'directory' : 'file', gitMetaPath);

        if (!repoSeen.has(repo.id)) {
          repoSeen.add(repo.id);
          reposFound += 1;
          emit('repoFound', { repo, scannedDirs, reposFound });
        }
      }

      if (depth >= maxDepth) continue;

      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        if (shouldSkipDir(entry.name, Boolean(config.includeHidden), ignoreSet)) continue;

        const child = path.join(realPath, entry.name);
        try {
          if (fs.lstatSync(child).isSymbolicLink()) continue;
        } catch {
          continue;
        }

        stack.push({ dir: child, depth: depth + 1 });
      }
    }
  }

  emit('done', { scannedDirs, reposFound });
}

try {
  runScan(input.config || {});
} catch (error) {
  emit('error', { message: error instanceof Error ? error.message : 'Scan failed' });
}
