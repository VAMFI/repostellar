import { RepoRecord } from '@vamfi/repostellar-shared';

export type RepoHeat = 'hot' | 'warm' | 'cold' | 'dormant';
export type RepoRemoteState = 'connected' | 'lonely';
export type RepoPulse = 'live' | 'steady';

export interface RepoStatus {
  heat: RepoHeat;
  remote: RepoRemoteState;
  pulse: RepoPulse;
  daysSinceCommit: number;
}

export interface RepoHealthSummary {
  total: number;
  hot: number;
  warm: number;
  cold: number;
  dormant: number;
  live: number;
  lonely: number;
  dirty: number;
  connected: number;
}

export function daysSince(iso?: string): number {
  if (!iso) return Number.POSITIVE_INFINITY;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return Number.POSITIVE_INFINITY;
  return Math.max(0, Math.floor((Date.now() - ts) / 86400000));
}

export function getRepoStatus(repo: RepoRecord): RepoStatus {
  const age = daysSince(repo.lastCommitAt);
  const heat: RepoHeat = age <= 7 ? 'hot' : age <= 30 ? 'warm' : age <= 90 ? 'cold' : 'dormant';
  const remote: RepoRemoteState = repo.remotes.length > 0 ? 'connected' : 'lonely';
  const pulse: RepoPulse = repo.dirty || age <= 2 ? 'live' : 'steady';

  return {
    heat,
    remote,
    pulse,
    daysSinceCommit: age
  };
}

export function summarizeRepoHealth(repos: RepoRecord[]): RepoHealthSummary {
  const initial: RepoHealthSummary = {
    total: repos.length,
    hot: 0,
    warm: 0,
    cold: 0,
    dormant: 0,
    live: 0,
    lonely: 0,
    dirty: 0,
    connected: 0
  };

  return repos.reduce((acc, repo) => {
    const status = getRepoStatus(repo);
    acc[status.heat] += 1;
    if (status.remote === 'lonely') acc.lonely += 1;
    if (status.remote === 'connected') acc.connected += 1;
    if (status.pulse === 'live') acc.live += 1;
    if (repo.dirty) acc.dirty += 1;
    return acc;
  }, initial);
}

export function formatRepoFreshness(age: number): string {
  if (!Number.isFinite(age)) return 'No commits';
  if (age === 0) return 'Updated today';
  if (age === 1) return 'Updated yesterday';
  return `${age} days ago`;
}
