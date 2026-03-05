import crypto from 'node:crypto';
import path from 'node:path';
import { URL } from 'node:url';

export function repoIdFromPath(repoPath: string): string {
  return crypto.createHash('sha1').update(repoPath).digest('hex').slice(0, 16);
}

export function normalizePathParts(inputPath: string): string[] {
  return inputPath.split(/[\\/]+/g).filter(Boolean);
}

export function isSubPath(root: string, candidate: string): boolean {
  const normalizedRoot = path.resolve(root);
  const normalizedCandidate = path.resolve(candidate);
  return normalizedCandidate === normalizedRoot || normalizedCandidate.startsWith(`${normalizedRoot}${path.sep}`);
}

export function remoteHostFromUrl(remoteUrl: string): string {
  if (!remoteUrl) {
    return 'local';
  }

  if (remoteUrl.startsWith('git@')) {
    const host = remoteUrl.split('@')[1]?.split(':')[0];
    return host || 'ssh';
  }

  try {
    const parsed = new URL(remoteUrl);
    return parsed.host || 'remote';
  } catch {
    return 'remote';
  }
}

export function safeJsonParse<T>(input: string): T | null {
  try {
    return JSON.parse(input) as T;
  } catch {
    return null;
  }
}

export function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}
