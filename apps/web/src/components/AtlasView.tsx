import { useMemo, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { motion } from 'framer-motion';
import { RepoRecord } from '@vamfi/repostellar-shared';

interface AtlasViewProps {
  repos: RepoRecord[];
  search: string;
  selectedRepoId?: string;
  onSelectRepo: (repo: RepoRecord) => void;
}

type TreeNode = {
  name: string;
  children: Map<string, TreeNode>;
  repo?: RepoRecord;
};

function splitPath(value: string): string[] {
  return value.split(/[\\/]+/g).filter(Boolean);
}

function buildTree(repos: RepoRecord[]): TreeNode {
  const root: TreeNode = { name: 'root', children: new Map<string, TreeNode>() };

  for (const repo of repos) {
    const parts = splitPath(repo.shortPath === '.' ? repo.name : repo.shortPath);
    let cursor = root;

    parts.forEach((part, index) => {
      if (!cursor.children.has(part)) {
        cursor.children.set(part, { name: part, children: new Map<string, TreeNode>() });
      }

      cursor = cursor.children.get(part) as TreeNode;
      if (index === parts.length - 1) {
        cursor.repo = repo;
      }
    });
  }

  return root;
}

function TreeBranch({ node, depth, onSelectRepo, selectedRepoId }: { node: TreeNode; depth: number; onSelectRepo: (repo: RepoRecord) => void; selectedRepoId?: string }) {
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
              <span className="tree-icon">{isRepo ? '⛭' : '▸'}</span>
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

export default function AtlasView({ repos, search, selectedRepoId, onSelectRepo }: AtlasViewProps) {
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return repos;

    return repos.filter((repo) => {
      const hay = `${repo.path} ${repo.name} ${repo.summary.sentence} ${repo.summary.tags.join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [repos, search]);

  const tree = useMemo(() => buildTree(filtered), [filtered]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 54,
    overscan: 8
  });

  return (
    <div className="atlas-grid">
      <motion.section initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="panel">
        <h3>System Tree</h3>
        <p className="muted">Hierarchical map of repository paths.</p>
        <div className="tree-shell">
          <TreeBranch node={tree} depth={0} onSelectRepo={onSelectRepo} selectedRepoId={selectedRepoId} />
        </div>
      </motion.section>

      <motion.section initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.06 }} className="panel">
        <h3>Repository Stream</h3>
        <p className="muted">Virtualized list for fast navigation at large scale.</p>
        <div className="virtual-list" ref={scrollRef}>
          <div style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: 'relative' }}>
            {rowVirtualizer.getVirtualItems().map((item) => {
              const repo = filtered[item.index];
              return (
                <button
                  key={repo.id}
                  className={`repo-row ${repo.id === selectedRepoId ? 'active' : ''}`}
                  style={{ transform: `translateY(${item.start}px)` }}
                  onClick={() => onSelectRepo(repo)}
                >
                  <div className="repo-row-title">{repo.name}</div>
                  <div className="repo-row-sub">{repo.shortPath}</div>
                </button>
              );
            })}
          </div>
        </div>
      </motion.section>
    </div>
  );
}
