import { useMemo, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { motion, useReducedMotion } from 'framer-motion';
import { RepoRecord } from '@vamfi/repostellar-shared';
import { formatRepoFreshness, getRepoStatus } from '../lib/repoStatus';

interface AtlasViewProps {
  repos: RepoRecord[];
  search: string;
  selectedRepoId?: string;
  onSelectRepo: (repo: RepoRecord) => void;
}

type ClassicTreeNode = {
  name: string;
  children: Map<string, ClassicTreeNode>;
  repo?: RepoRecord;
};

type PathTreeKind = 'root' | 'folder' | 'repo' | 'worktree';

type PathTreeNode = {
  id: string;
  name: string;
  fullPath: string;
  kind: PathTreeKind;
  children: Map<string, PathTreeNode>;
  repo?: RepoRecord;
  parentId?: string;
};

type LayoutNode = {
  id: string;
  depth: number;
  x: number;
  y: number;
  kind: PathTreeKind;
  name: string;
  fullPath: string;
  repo?: RepoRecord;
  parentId?: string;
};

type LayoutEdge = {
  id: string;
  source: string;
  target: string;
  kind: PathTreeKind;
  pathD: string;
};

const H_GAP = 140;
const V_GAP = 50;
const PADDING_X = 42;
const PADDING_Y = 28;
const MAX_NATURE_NODES = 2400;

function splitPath(value: string): string[] {
  return value.split(/[\\/]+/g).filter(Boolean);
}

function normalizePath(value: string): string {
  if (!value) return '/';
  const withForwardSlash = value.replace(/\\/g, '/');
  return withForwardSlash.startsWith('/') ? withForwardSlash : `/${withForwardSlash}`;
}

function kindRank(kind: PathTreeKind): number {
  if (kind === 'root') return 0;
  if (kind === 'folder') return 1;
  if (kind === 'worktree') return 2;
  return 3;
}

function stableHash(input: string): number {
  let value = 0;
  for (let i = 0; i < input.length; i += 1) {
    value = (value * 31 + input.charCodeAt(i)) % 9973;
  }
  return value;
}

function buildClassicTree(repos: RepoRecord[]): ClassicTreeNode {
  const root: ClassicTreeNode = { name: 'root', children: new Map<string, ClassicTreeNode>() };

  for (const repo of repos) {
    const parts = splitPath(repo.shortPath === '.' ? repo.name : repo.shortPath);
    let cursor = root;

    parts.forEach((part, index) => {
      if (!cursor.children.has(part)) {
        cursor.children.set(part, { name: part, children: new Map<string, ClassicTreeNode>() });
      }

      cursor = cursor.children.get(part) as ClassicTreeNode;
      if (index === parts.length - 1) {
        cursor.repo = repo;
      }
    });
  }

  return root;
}

function splitAbsoluteForTree(value: string): string[] {
  const normalized = normalizePath(value);
  const driveMatch = normalized.match(/^\/([A-Za-z]:)(\/.*)?$/);
  if (!driveMatch) {
    return normalized.split('/').filter(Boolean);
  }

  const drive = driveMatch[1];
  const remainder = (driveMatch[2] || '').split('/').filter(Boolean);
  return [drive, ...remainder];
}

function buildPathTree(repos: RepoRecord[]): PathTreeNode {
  const root: PathTreeNode = {
    id: '/',
    name: '/',
    fullPath: '/',
    kind: 'root',
    children: new Map<string, PathTreeNode>()
  };

  for (const repo of repos) {
    const parts = splitAbsoluteForTree(repo.path);
    let cursor = root;

    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      const nextPath = cursor.fullPath === '/' ? `/${part}` : `${cursor.fullPath}/${part}`;

      if (!cursor.children.has(part)) {
        cursor.children.set(part, {
          id: nextPath,
          name: part,
          fullPath: nextPath,
          kind: 'folder',
          children: new Map<string, PathTreeNode>(),
          parentId: cursor.id
        });
      }

      const child = cursor.children.get(part) as PathTreeNode;
      if (i === parts.length - 1) {
        child.repo = repo;
        child.kind = repo.gitType === 'file' ? 'worktree' : 'repo';
      }

      cursor = child;
    }
  }

  return root;
}

function countNodes(root: PathTreeNode): number {
  let total = 0;

  function walk(node: PathTreeNode) {
    total += 1;
    node.children.forEach((child) => walk(child));
  }

  walk(root);
  return total;
}

function layoutPathTree(root: PathTreeNode): { nodes: LayoutNode[]; edges: LayoutEdge[]; width: number; height: number } {
  const nodes: LayoutNode[] = [];
  const nodeById = new Map<string, LayoutNode>();
  let cursorY = PADDING_Y;
  let maxDepth = 0;

  function walk(node: PathTreeNode, depth: number): number {
    maxDepth = Math.max(maxDepth, depth);
    const sortedChildren = [...node.children.values()].sort((a, b) => {
      const byType = kindRank(a.kind) - kindRank(b.kind);
      if (byType !== 0) return byType;
      return a.name.localeCompare(b.name);
    });

    let y: number;
    if (sortedChildren.length === 0) {
      y = cursorY;
      cursorY += V_GAP;
    } else {
      const childYs = sortedChildren.map((child) => walk(child, depth + 1));
      y = (childYs[0] + childYs[childYs.length - 1]) / 2;
    }

    const laidOut: LayoutNode = {
      id: node.id,
      depth,
      x: PADDING_X + depth * H_GAP,
      y,
      kind: node.kind,
      name: node.name,
      fullPath: node.fullPath,
      repo: node.repo,
      parentId: node.parentId
    };

    nodes.push(laidOut);
    nodeById.set(node.id, laidOut);
    return y;
  }

  walk(root, 0);

  const edges: LayoutEdge[] = [];
  for (const laidOut of nodes) {
    if (!laidOut.parentId) continue;
    const parent = nodeById.get(laidOut.parentId);
    if (!parent) continue;

    const c1x = parent.x + H_GAP * 0.46;
    const c2x = laidOut.x - H_GAP * 0.35;
    const pathD = `M ${parent.x} ${parent.y} C ${c1x} ${parent.y}, ${c2x} ${laidOut.y}, ${laidOut.x} ${laidOut.y}`;

    edges.push({
      id: `${parent.id}__${laidOut.id}`,
      source: parent.id,
      target: laidOut.id,
      kind: laidOut.kind,
      pathD
    });
  }

  const width = PADDING_X * 2 + (maxDepth + 1) * H_GAP + 180;
  const height = Math.max(240, cursorY + PADDING_Y);
  return { nodes, edges, width, height };
}

function TreeBranch({
  node,
  depth,
  onSelectRepo,
  selectedRepoId
}: {
  node: ClassicTreeNode;
  depth: number;
  onSelectRepo: (repo: RepoRecord) => void;
  selectedRepoId?: string;
}) {
  const children = [...node.children.values()].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <ul className="tree-level">
      {children.map((child) => {
        const isRepo = Boolean(child.repo);
        return (
          <li key={`${depth}-${child.name}`}>
            <div
              className={`tree-item ${isRepo ? 'repo' : 'folder'} ${child.repo?.id === selectedRepoId ? 'active' : ''}`}
              style={{ paddingLeft: `${depth * 12}px` }}
              onClick={() => {
                if (child.repo) onSelectRepo(child.repo);
              }}
            >
              <span className="tree-icon">{isRepo ? 'o' : '>'}</span>
              <span>{child.name}</span>
            </div>
            {child.children.size > 0 ? (
              <TreeBranch node={child} depth={depth + 1} onSelectRepo={onSelectRepo} selectedRepoId={selectedRepoId} />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function NatureTree({
  tree,
  selectedRepoId,
  onSelectRepo
}: {
  tree: PathTreeNode;
  selectedRepoId?: string;
  onSelectRepo: (repo: RepoRecord) => void;
}) {
  const reducedMotion = useReducedMotion();
  const layout = useMemo(() => layoutPathTree(tree), [tree]);
  const edgeAnimationCap = Math.min(layout.edges.length, 220);

  return (
    <div className="nature-tree-shell">
      <svg
        className="nature-tree-canvas"
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        width={layout.width}
        preserveAspectRatio="xMinYMin meet"
        role="img"
        aria-label="Animated repository tree with root, folders, repositories, and worktrees."
      >
        <defs>
          <linearGradient id="branchGradient" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#2d5b46" />
            <stop offset="100%" stopColor="#79e5bd" />
          </linearGradient>
        </defs>

        {layout.edges.map((edge, index) => (
          <motion.path
            key={edge.id}
            d={edge.pathD}
            className={`tree-branch tree-branch-${edge.kind}`}
            initial={reducedMotion || index >= edgeAnimationCap ? false : { pathLength: 0, opacity: 0.35 }}
            animate={reducedMotion || index >= edgeAnimationCap ? undefined : { pathLength: 1, opacity: 1 }}
            transition={
              reducedMotion || index >= edgeAnimationCap
                ? undefined
                : { duration: 0.45, delay: (index % 10) * 0.02, ease: 'easeOut' }
            }
          />
        ))}

        {layout.nodes.map((item) => {
          const isSelectable = Boolean(item.repo);
          const isActive = item.repo?.id === selectedRepoId;
          const status = item.repo ? getRepoStatus(item.repo) : null;
          const delay = (stableHash(item.id) % 15) * 0.08;
          return (
            <g
              key={item.id}
              transform={`translate(${item.x}, ${item.y})`}
              className={[
                'tree-node',
                `tree-node-${item.kind}`,
                status ? `tree-node-heat-${status.heat}` : '',
                status ? `tree-node-remote-${status.remote}` : '',
                status ? `tree-node-pulse-${status.pulse}` : '',
                isSelectable ? 'clickable' : '',
                isActive ? 'active' : ''
              ].join(' ')}
              onClick={() => {
                if (item.repo) onSelectRepo(item.repo);
              }}
            >
              {item.kind === 'root' ? <circle className="tree-dot root-dot" r={10} /> : null}
              {item.kind === 'folder' ? <circle className="tree-dot folder-dot" r={6.4} /> : null}
              {item.kind === 'repo' ? (
                <motion.ellipse
                  className="tree-leaf repo-leaf"
                  rx={10}
                  ry={7}
                  initial={false}
                  animate={reducedMotion ? undefined : { rotate: [0, 2.5, -2, 0] }}
                  transition={reducedMotion ? undefined : { duration: 4.6, repeat: Infinity, delay }}
                />
              ) : null}
              {item.kind === 'worktree' ? (
                <motion.ellipse
                  className="tree-leaf worktree-leaf"
                  rx={11}
                  ry={7.8}
                  initial={false}
                  animate={reducedMotion ? undefined : { rotate: [0, 3, -2.4, 0] }}
                  transition={reducedMotion ? undefined : { duration: 5.2, repeat: Infinity, delay }}
                />
              ) : null}
              <text className="tree-node-label" x={item.kind === 'root' ? 16 : 14} y={4}>
                {item.name}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function AtlasView({ repos, search, selectedRepoId, onSelectRepo }: AtlasViewProps) {
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return repos;

    return repos.filter((repo) => {
      const hay = `${repo.path} ${repo.name} ${repo.summary.sentence} ${repo.summary.tags.join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [repos, search]);

  const pathTree = useMemo(() => buildPathTree(filtered), [filtered]);
  const totalPathTreeNodes = useMemo(() => countNodes(pathTree), [pathTree]);
  const useNatureTree = totalPathTreeNodes <= MAX_NATURE_NODES;

  const classicTree = useMemo(() => buildClassicTree(filtered), [filtered]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 78,
    overscan: 8
  });

  return (
    <div className="atlas-grid">
      <motion.section initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="panel">
        <h3>Living Tree Atlas</h3>
        <p className="muted">
          Root-first animated topology: branches are folders, leaves are repositories, and ring-leaves are worktrees.
        </p>

        {useNatureTree ? (
          <>
            <div className="tree-legend">
              <span><i className="legend-dot root" />root</span>
              <span><i className="legend-dot folder" />folder</span>
              <span><i className="legend-dot repo" />repo leaf</span>
              <span><i className="legend-dot worktree" />worktree leaf</span>
              <span><i className="legend-dot hot" />hot</span>
              <span><i className="legend-dot warm" />warm</span>
              <span><i className="legend-dot cold" />cold</span>
              <span><i className="legend-dot lonely" />lonely</span>
            </div>
            <NatureTree tree={pathTree} selectedRepoId={selectedRepoId} onSelectRepo={onSelectRepo} />
          </>
        ) : (
          <>
            <p className="muted">
              Tree has {totalPathTreeNodes.toLocaleString()} nodes. Switched to compact mode to keep navigation fast.
            </p>
            <div className="tree-shell">
              <TreeBranch node={classicTree} depth={0} onSelectRepo={onSelectRepo} selectedRepoId={selectedRepoId} />
            </div>
          </>
        )}
      </motion.section>

      <motion.section initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.06 }} className="panel">
        <h3>Repository Stream</h3>
        <p className="muted">Virtualized list for fast navigation at large scale.</p>
        <div className="virtual-list" ref={scrollRef}>
          <div style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: 'relative' }}>
            {rowVirtualizer.getVirtualItems().map((item) => {
              const repo = filtered[item.index];
              const status = getRepoStatus(repo);
              return (
                <button
                  key={repo.id}
                  className={`repo-row ${repo.id === selectedRepoId ? 'active' : ''} heat-${status.heat} remote-${status.remote}`}
                  style={{ transform: `translateY(${item.start}px)` }}
                  onClick={() => onSelectRepo(repo)}
                >
                  <div className="repo-row-top">
                    <div className="repo-row-title">{repo.name}</div>
                    <div className="repo-chip-wrap">
                      <span className={`repo-chip heat ${status.heat}`}>{status.heat}</span>
                      <span className={`repo-chip pulse ${status.pulse}`}>{status.pulse}</span>
                      <span className={`repo-chip remote ${status.remote}`}>{status.remote}</span>
                    </div>
                  </div>
                  <div className="repo-row-sub">{repo.shortPath}</div>
                  <div className="repo-row-meta">
                    <span>{formatRepoFreshness(status.daysSinceCommit)}</span>
                    <span>{repo.remotes.length > 0 ? repo.remoteHosts[0] || 'remote-linked' : 'no-remote'}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </motion.section>
    </div>
  );
}
