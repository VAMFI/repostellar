import { RepoRecord } from '@vamfi/repostellar-shared';
import { motion } from 'framer-motion';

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

export default function InsightsView({ repos }: { repos: RepoRecord[] }) {
  const stale = repos.filter((repo) => daysSince(repo.lastCommitAt) > 90);
  const dirty = repos.filter((repo) => repo.dirty);
  const noRemote = repos.filter((repo) => repo.remotes.length === 0);

  return (
    <div className="insights-grid">
      <motion.section className="panel" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <h3>Stale Repos (&gt; 90 days)</h3>
        <p className="metric-big">{stale.length}</p>
        <ul className="mini-list">
          {stale.slice(0, 12).map((repo) => (
            <li key={repo.id}>{repo.shortPath}</li>
          ))}
        </ul>
      </motion.section>

      <motion.section className="panel" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }}>
        <h3>Dirty Working Trees</h3>
        <p className="metric-big">{dirty.length}</p>
        <ul className="mini-list">
          {dirty.slice(0, 12).map((repo) => (
            <li key={repo.id}>{repo.shortPath}</li>
          ))}
        </ul>
      </motion.section>

      <motion.section className="panel" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
        <h3>No Remote Configured</h3>
        <p className="metric-big">{noRemote.length}</p>
        <ul className="mini-list">
          {noRemote.slice(0, 12).map((repo) => (
            <li key={repo.id}>{repo.shortPath}</li>
          ))}
        </ul>
      </motion.section>
    </div>
  );
}
