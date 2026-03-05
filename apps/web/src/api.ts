import { GraphEdge, GraphNode, RepoCommit, RepoFileEntry, RepoRecord, ScanStartInput, ScanStartOutput } from '@vamfi/repostellar-shared';

const API_BASE = import.meta.env.VITE_API_URL || '';

async function handleJson<T>(response: Response): Promise<T> {
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || 'Request failed');
  }
  return payload as T;
}

export async function startScan(input: ScanStartInput): Promise<ScanStartOutput> {
  const response = await fetch(`${API_BASE}/api/scan/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input)
  });
  return handleJson<ScanStartOutput>(response);
}

export async function cancelScan(scanId: string): Promise<{ ok: boolean }> {
  const response = await fetch(`${API_BASE}/api/scan/${scanId}/cancel`, { method: 'POST' });
  return handleJson<{ ok: boolean }>(response);
}

export async function getRepos(scanId: string, q = ''): Promise<{ items: RepoRecord[]; total: number; state: string; scannedDirs: number; reposFound: number; warnings: string[] }> {
  const params = new URLSearchParams({ scanId });
  if (q.trim()) params.set('q', q.trim());
  const response = await fetch(`${API_BASE}/api/repos?${params.toString()}`);
  return handleJson(response);
}

export async function getGraph(scanId: string, mode: 'path' | 'remote' | 'activity'): Promise<{ nodes: GraphNode[]; edges: GraphEdge[] }> {
  const params = new URLSearchParams({ scanId, mode });
  const response = await fetch(`${API_BASE}/api/graph?${params.toString()}`);
  return handleJson(response);
}

export async function getRepoFiles(repoId: string, pathValue = '.'): Promise<{ entries: RepoFileEntry[]; path: string }> {
  const params = new URLSearchParams({ path: pathValue });
  const response = await fetch(`${API_BASE}/api/repo/${repoId}/files?${params.toString()}`);
  return handleJson(response);
}

export async function getRepoCommits(repoId: string, branch = '', limit = 50): Promise<{ commits: RepoCommit[]; branch: string }> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (branch.trim()) params.set('branch', branch);
  const response = await fetch(`${API_BASE}/api/repo/${repoId}/commits?${params.toString()}`);
  return handleJson(response);
}

export function createScanEventSource(scanId: string): EventSource {
  const endpoint = `${API_BASE}/api/scan/${scanId}/events`;
  return new EventSource(endpoint);
}
