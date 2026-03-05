import { execFileSync } from 'node:child_process';
import { RepoCommit } from '@vamfi/repostellar-shared';

function runGit(repoPath: string, args: string[], timeoutMs = 2500): string {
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

export function getRemotes(repoPath: string): string[] {
  const out = runGit(repoPath, ['remote', '-v']);
  if (!out) {
    return [];
  }

  const urls = new Set<string>();
  for (const line of out.split('\n')) {
    const parts = line.trim().split(/\s+/g);
    if (parts.length >= 2 && line.includes('(fetch)')) {
      urls.add(parts[1]);
    }
  }

  return [...urls];
}

export function getDefaultBranch(repoPath: string): string {
  const out = runGit(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD']);
  return out || 'unknown';
}

export function isDirty(repoPath: string): boolean {
  const out = runGit(repoPath, ['status', '--porcelain', '--untracked-files=no']);
  return out.length > 0;
}

export function getLastCommit(repoPath: string): { at?: string; message?: string } {
  const out = runGit(repoPath, ['log', '-1', '--pretty=format:%ct%x1f%s']);
  if (!out) {
    return {};
  }

  const [epoch, subject] = out.split('\x1f');
  const num = Number(epoch);
  if (!Number.isFinite(num)) {
    return { message: subject || '' };
  }

  return {
    at: new Date(num * 1000).toISOString(),
    message: subject || ''
  };
}

export function getRecentCommits(repoPath: string, branch: string | undefined, limit: number): RepoCommit[] {
  const args = ['log', '--date=iso', `--max-count=${limit}`, '--pretty=format:%H%x1f%h%x1f%an%x1f%ae%x1f%ad%x1f%s%x1e'];
  if (branch && branch.trim()) {
    args.push(branch.trim());
  }

  const out = runGit(repoPath, args, 4000);
  if (!out) {
    return [];
  }

  const commits: RepoCommit[] = [];
  for (const row of out.split('\x1e')) {
    const trimmed = row.trim();
    if (!trimmed) {
      continue;
    }

    const [hash, shortHash, authorName, authorEmail, authoredAt, subject] = trimmed.split('\x1f');
    if (!hash) {
      continue;
    }

    commits.push({
      hash,
      shortHash: shortHash || hash.slice(0, 7),
      authorName: authorName || 'unknown',
      authorEmail: authorEmail || 'unknown',
      authoredAt: authoredAt || '',
      subject: subject || ''
    });
  }

  return commits;
}
