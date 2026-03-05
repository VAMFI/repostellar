import { Worker } from 'node:worker_threads';
import { Response } from 'express';
import { nanoid } from 'nanoid';
import { RepoRecord, ScanStartInput } from '@vamfi/repostellar-shared';

export type ScanState = 'running' | 'done' | 'cancelled' | 'error';

export interface ScanJob {
  id: string;
  input: ScanStartInput;
  state: ScanState;
  worker?: Worker;
  createdAt: string;
  updatedAt: string;
  scannedDirs: number;
  reposFound: number;
  repos: RepoRecord[];
  warnings: string[];
  error?: string;
  clients: Set<Response>;
}

const jobs = new Map<string, ScanJob>();
const repoIndex = new Map<string, RepoRecord>();

function emit(client: Response, event: string, payload: Record<string, unknown>) {
  client.write(`event: ${event}\n`);
  client.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function broadcast(job: ScanJob, event: string, payload: Record<string, unknown>) {
  for (const client of job.clients) {
    emit(client, event, payload);
  }
}

export function startJob(input: ScanStartInput): ScanJob {
  const id = nanoid(12);
  const job: ScanJob = {
    id,
    input,
    state: 'running',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    scannedDirs: 0,
    reposFound: 0,
    repos: [],
    warnings: [],
    clients: new Set<Response>()
  };

  const worker = new Worker(new URL('./scanner.worker.mjs', import.meta.url), {
    workerData: { scanId: id, config: input }
  });

  job.worker = worker;
  jobs.set(id, job);

  worker.on('message', (message: Record<string, unknown>) => {
    job.updatedAt = new Date().toISOString();

    if (message.type === 'progress') {
      job.scannedDirs = Number(message.scannedDirs || job.scannedDirs);
      job.reposFound = Number(message.reposFound || job.reposFound);
      broadcast(job, 'progress', {
        scanId: job.id,
        state: job.state,
        scannedDirs: job.scannedDirs,
        reposFound: job.reposFound,
        currentPath: message.currentPath || null
      });
      return;
    }

    if (message.type === 'repoFound') {
      const repo = message.repo as RepoRecord;
      job.repos.push(repo);
      job.reposFound = Number(message.reposFound || job.repos.length);
      job.scannedDirs = Number(message.scannedDirs || job.scannedDirs);
      repoIndex.set(repo.id, repo);
      broadcast(job, 'repoFound', { scanId: job.id, repo, reposFound: job.reposFound, scannedDirs: job.scannedDirs });
      return;
    }

    if (message.type === 'warning') {
      const warning = String(message.message || 'Scan warning');
      job.warnings.push(warning);
      broadcast(job, 'warning', { scanId: job.id, warning });
      return;
    }

    if (message.type === 'done') {
      job.state = 'done';
      job.reposFound = Number(message.reposFound || job.reposFound);
      job.scannedDirs = Number(message.scannedDirs || job.scannedDirs);
      broadcast(job, 'done', {
        scanId: job.id,
        state: job.state,
        scannedDirs: job.scannedDirs,
        reposFound: job.reposFound,
        finishedAt: job.updatedAt
      });
      return;
    }

    if (message.type === 'cancelled') {
      job.state = 'cancelled';
      job.reposFound = Number(message.reposFound || job.reposFound);
      job.scannedDirs = Number(message.scannedDirs || job.scannedDirs);
      broadcast(job, 'cancelled', {
        scanId: job.id,
        state: job.state,
        scannedDirs: job.scannedDirs,
        reposFound: job.reposFound,
        finishedAt: job.updatedAt
      });
      return;
    }

    if (message.type === 'error') {
      job.state = 'error';
      job.error = String(message.message || 'Scan failed');
      broadcast(job, 'error', { scanId: job.id, state: job.state, message: job.error });
    }
  });

  worker.on('error', (error) => {
    console.error('[repostellar] scan worker error:', error);
    job.state = 'error';
    job.error = error.message;
    job.updatedAt = new Date().toISOString();
    broadcast(job, 'error', { scanId: job.id, state: 'error', message: error.message });
  });

  worker.on('exit', (code) => {
    if (job.state === 'running' && code !== 0) {
      console.error(`[repostellar] scan worker exited with code ${code}`);
      job.state = 'error';
      job.error = `Worker exited with code ${code}`;
      job.updatedAt = new Date().toISOString();
      broadcast(job, 'error', { scanId: job.id, state: 'error', message: job.error });
    }
  });

  return job;
}

export function attachClient(scanId: string, res: Response): ScanJob | undefined {
  const job = jobs.get(scanId);
  if (!job) {
    return undefined;
  }

  job.clients.add(res);
  emit(res, 'connected', {
    scanId: job.id,
    state: job.state,
    scannedDirs: job.scannedDirs,
    reposFound: job.reposFound,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt
  });

  res.on('close', () => {
    job.clients.delete(res);
  });

  return job;
}

export function cancelJob(scanId: string): ScanJob | undefined {
  const job = jobs.get(scanId);
  if (!job) {
    return undefined;
  }

  if (job.worker && job.state === 'running') {
    job.worker.postMessage({ type: 'cancel' });
  }

  return job;
}

export function getJob(scanId: string): ScanJob | undefined {
  return jobs.get(scanId);
}

export function getRepoById(repoId: string): RepoRecord | undefined {
  return repoIndex.get(repoId);
}
