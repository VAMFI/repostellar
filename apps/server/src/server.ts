import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import { clamp } from './utils';
import { getRecentCommits } from './git';
import { listRepoFiles } from './fileExplorer';
import { attachClient, cancelJob, getJob, getRepoById, startJob } from './jobs';
import { buildGraph } from './graph';
import { ScanStartInput } from '@vamfi/repostellar-shared';

const app = express();
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 4177);

app.use(cors({ origin: true }));
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'repostellar-server', host: HOST, port: PORT });
});

app.post('/api/scan/start', (req, res) => {
  const body = (req.body || {}) as Partial<ScanStartInput>;
  const roots = Array.isArray(body.roots) ? body.roots : [];

  const config: ScanStartInput = {
    roots: roots.filter((root) => typeof root === 'string' && root.trim().length > 0),
    maxDepth: clamp(Number(body.maxDepth ?? 16), 2, 30),
    includeHidden: Boolean(body.includeHidden ?? false),
    ignore: Array.isArray(body.ignore) ? body.ignore.filter((x) => typeof x === 'string') : []
  };

  if (config.roots.length === 0) {
    res.status(400).json({ error: 'At least one valid root path is required.' });
    return;
  }

  const invalid = config.roots.find((root) => {
    try {
      return !fs.existsSync(root) || !fs.statSync(root).isDirectory();
    } catch {
      return true;
    }
  });

  if (invalid) {
    res.status(400).json({ error: `Invalid root path: ${invalid}` });
    return;
  }

  const job = startJob(config);
  res.json({ scanId: job.id });
});

app.get('/api/scan/:scanId/events', (req, res) => {
  const scanId = String(req.params.scanId);

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const job = attachClient(scanId, res);
  if (!job) {
    res.write(`event: error\ndata: ${JSON.stringify({ message: 'Scan job not found' })}\n\n`);
    res.end();
    return;
  }

  const heartbeat = setInterval(() => {
    res.write(': keepalive\n\n');
  }, 15000);

  res.on('close', () => {
    clearInterval(heartbeat);
  });
});

app.post('/api/scan/:scanId/cancel', (req, res) => {
  const scanId = String(req.params.scanId);
  const job = cancelJob(scanId);
  if (!job) {
    res.status(404).json({ error: 'Scan job not found' });
    return;
  }

  res.json({ ok: true, scanId, state: job.state });
});

app.get('/api/repos', (req, res) => {
  const scanId = String(req.query.scanId || '');
  const q = String(req.query.q || '').toLowerCase();
  const sort = String(req.query.sort || 'path');
  const cursor = Number(req.query.cursor || 0);
  const limit = clamp(Number(req.query.limit || 200), 1, 500);

  const job = getJob(scanId);
  if (!job) {
    res.status(404).json({ error: 'Scan job not found' });
    return;
  }

  let rows = [...job.repos];
  if (q) {
    rows = rows.filter((repo) => {
      const hay = `${repo.path} ${repo.name} ${repo.summary.sentence} ${repo.summary.tags.join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }

  if (sort === 'lastCommitAt') {
    rows.sort((a, b) => (b.lastCommitAt || '').localeCompare(a.lastCommitAt || ''));
  } else if (sort === 'name') {
    rows.sort((a, b) => a.name.localeCompare(b.name));
  } else {
    rows.sort((a, b) => a.path.localeCompare(b.path));
  }

  const start = clamp(cursor, 0, rows.length);
  const slice = rows.slice(start, start + limit);
  const nextCursor = start + slice.length < rows.length ? start + slice.length : null;

  res.json({
    scanId,
    state: job.state,
    total: rows.length,
    cursor: start,
    nextCursor,
    items: slice,
    scannedDirs: job.scannedDirs,
    reposFound: job.reposFound,
    warnings: job.warnings.slice(-50)
  });
});

app.get('/api/repo/:repoId/files', (req, res) => {
  const repoId = String(req.params.repoId);
  const relativePath = String(req.query.path || '.');

  const repo = getRepoById(repoId);
  if (!repo) {
    res.status(404).json({ error: 'Repository not found for this server session.' });
    return;
  }

  try {
    const entries = listRepoFiles(repo.path, relativePath);
    res.json({ repoId, repoPath: repo.path, path: relativePath, entries });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Unable to list files' });
  }
});

app.get('/api/repo/:repoId/commits', (req, res) => {
  const repoId = String(req.params.repoId);
  const branch = req.query.branch ? String(req.query.branch) : undefined;
  const limit = clamp(Number(req.query.limit || 50), 1, 200);

  const repo = getRepoById(repoId);
  if (!repo) {
    res.status(404).json({ error: 'Repository not found for this server session.' });
    return;
  }

  const commits = getRecentCommits(repo.path, branch, limit);
  res.json({ repoId, branch: branch || repo.defaultBranch, commits });
});

app.get('/api/graph', (req, res) => {
  const scanId = String(req.query.scanId || '');
  const mode = (String(req.query.mode || 'path') as 'path' | 'remote' | 'activity');

  const job = getJob(scanId);
  if (!job) {
    res.status(404).json({ error: 'Scan job not found' });
    return;
  }

  const graph = buildGraph(job.repos, mode);
  res.json({ scanId, mode, ...graph });
});

const distDir = path.resolve(process.cwd(), 'apps/web/dist');
if (fs.existsSync(distDir)) {
  app.use('/', express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, HOST, () => {
  console.log(`RepoStellar server running on http://${HOST}:${PORT}`);
});
