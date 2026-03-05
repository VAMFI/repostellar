import fs from 'node:fs';
import path from 'node:path';
import { RepoFileEntry } from '@vamfi/repostellar-shared';
import { isSubPath } from './utils';

export function listRepoFiles(repoRoot: string, relativePath: string): RepoFileEntry[] {
  const requested = relativePath && relativePath.trim() ? relativePath : '.';
  const target = path.resolve(repoRoot, requested);

  if (!isSubPath(repoRoot, target)) {
    throw new Error('Invalid path traversal detected.');
  }

  if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
    throw new Error('Requested path is not a directory.');
  }

  const entries = fs.readdirSync(target, { withFileTypes: true });
  const mapped: RepoFileEntry[] = entries
    .filter((entry) => entry.name !== '.git')
    .map((entry) => {
      const abs = path.join(target, entry.name);
      let size = 0;
      try {
        size = fs.statSync(abs).size;
      } catch {
        size = 0;
      }
      return {
        name: entry.name,
        relativePath: path.relative(repoRoot, abs) || '.',
        absolutePath: abs,
        type: entry.isDirectory() ? 'directory' : 'file',
        size
      };
    })
    .sort((a, b) => {
      if (a.type !== b.type) {
        return a.type === 'directory' ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });

  return mapped.slice(0, 600);
}
