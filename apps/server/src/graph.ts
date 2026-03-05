import path from 'node:path';
import { GraphEdge, GraphNode, RepoRecord } from '@vamfi/repostellar-shared';

function daysSince(iso?: string): number {
  if (!iso) {
    return Number.POSITIVE_INFINITY;
  }
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) {
    return Number.POSITIVE_INFINITY;
  }
  return Math.floor((Date.now() - ts) / 86400000);
}

export function buildGraph(repos: RepoRecord[], mode: 'path' | 'remote' | 'activity'): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodes: GraphNode[] = repos.map((repo) => ({
    id: repo.id,
    type: 'repo',
    label: repo.name,
    repoId: repo.id,
    group: mode,
    meta: {
      path: repo.path,
      branch: repo.defaultBranch,
      dirty: repo.dirty,
      lastCommitAt: repo.lastCommitAt || null,
      hasRemote: repo.remotes.length > 0,
      remoteHost: repo.remoteHosts[0] || null
    }
  }));

  const edges: GraphEdge[] = [];

  if (mode === 'path') {
    const groups = new Map<string, RepoRecord[]>();
    for (const repo of repos) {
      const parent = path.dirname(repo.path);
      if (!groups.has(parent)) groups.set(parent, []);
      groups.get(parent)?.push(repo);
    }

    for (const siblings of groups.values()) {
      for (let i = 0; i < siblings.length; i += 1) {
        for (let j = i + 1; j < siblings.length; j += 1) {
          edges.push({
            id: `path-${siblings[i].id}-${siblings[j].id}`,
            source: siblings[i].id,
            target: siblings[j].id,
            kind: 'same-parent',
            weight: 1
          });
        }
      }
    }

    for (let i = 0; i < repos.length; i += 1) {
      for (let j = i + 1; j < repos.length; j += 1) {
        const a = repos[i];
        const b = repos[j];
        const nested = b.path.startsWith(`${a.path}${path.sep}`) || a.path.startsWith(`${b.path}${path.sep}`);
        if (nested) {
          edges.push({
            id: `nested-${a.id}-${b.id}`,
            source: a.id,
            target: b.id,
            kind: 'nested',
            weight: 2
          });
        }
      }
    }
  }

  if (mode === 'remote') {
    const hostGroups = new Map<string, RepoRecord[]>();
    for (const repo of repos) {
      const host = repo.remoteHosts[0] || 'no-remote';
      if (!hostGroups.has(host)) hostGroups.set(host, []);
      hostGroups.get(host)?.push(repo);
    }

    for (const [host, members] of hostGroups.entries()) {
      const groupId = `group-remote-${host}`;
      nodes.push({ id: groupId, type: 'group', label: host, group: 'remote' });
      for (const repo of members) {
        edges.push({
          id: `remote-${groupId}-${repo.id}`,
          source: groupId,
          target: repo.id,
          kind: 'same-remote',
          weight: 1
        });
      }
    }
  }

  if (mode === 'activity') {
    const buckets = {
      active: repos.filter((repo) => daysSince(repo.lastCommitAt) <= 7),
      warm: repos.filter((repo) => {
        const d = daysSince(repo.lastCommitAt);
        return d > 7 && d <= 30;
      }),
      stale: repos.filter((repo) => daysSince(repo.lastCommitAt) > 30)
    };

    for (const [bucket, members] of Object.entries(buckets)) {
      const groupId = `group-activity-${bucket}`;
      nodes.push({ id: groupId, type: 'group', label: bucket.toUpperCase(), group: 'activity' });
      for (const repo of members) {
        edges.push({
          id: `activity-${groupId}-${repo.id}`,
          source: groupId,
          target: repo.id,
          kind: 'activity-group',
          weight: 1
        });
      }
    }
  }

  return { nodes, edges };
}
