import { useMemo } from 'react';
import { RepoRecord } from '@vamfi/repostellar-shared';
import { motion } from 'framer-motion';
import { formatRepoFreshness, getRepoStatus, summarizeRepoHealth } from '../lib/repoStatus';

type Bucket = {
  title: string;
  metric: number;
  emptyText: string;
  items: RepoRecord[];
  className: string;
};

export default function InsightsView({ repos }: { repos: RepoRecord[] }) {
  const health = useMemo(() => summarizeRepoHealth(repos), [repos]);
  const statusRows = useMemo(() => repos.map((repo) => ({ repo, status: getRepoStatus(repo) })), [repos]);

  const buckets = useMemo<Bucket[]>(() => {
    const hot = statusRows.filter((entry) => entry.status.heat === 'hot').map((entry) => entry.repo);
    const live = statusRows.filter((entry) => entry.status.pulse === 'live').map((entry) => entry.repo);
    const lonely = statusRows.filter((entry) => entry.status.remote === 'lonely').map((entry) => entry.repo);
    const dormant = statusRows.filter((entry) => entry.status.heat === 'dormant').map((entry) => entry.repo);

    return [
      {
        title: 'Hot Repos (<= 7 days)',
        metric: hot.length,
        emptyText: 'No hot repos yet.',
        items: hot,
        className: 'insight-hot'
      },
      {
        title: 'Live Pulse (dirty or <= 2 days)',
        metric: live.length,
        emptyText: 'No live repos right now.',
        items: live,
        className: 'insight-live'
      },
      {
        title: 'Lonely Repos (no remote)',
        metric: lonely.length,
        emptyText: 'All repos have remotes configured.',
        items: lonely,
        className: 'insight-lonely'
      },
      {
        title: 'Dormant Repos (> 90 days)',
        metric: dormant.length,
        emptyText: 'No dormant repos detected.',
        items: dormant,
        className: 'insight-dormant'
      }
    ];
  }, [statusRows]);

  return (
    <div className="insights-grid">
      <motion.section className="panel insights-summary" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <h3>System Health Summary</h3>
        <div className="insight-summary-grid">
          <div>
            <span>Total</span>
            <strong>{health.total}</strong>
          </div>
          <div>
            <span>Connected</span>
            <strong>{health.connected}</strong>
          </div>
          <div>
            <span>Dirty</span>
            <strong>{health.dirty}</strong>
          </div>
          <div>
            <span>Warm + Cold</span>
            <strong>{health.warm + health.cold}</strong>
          </div>
        </div>
      </motion.section>
      {buckets.map((bucket, index) => (
        <motion.section
          key={bucket.title}
          className={`panel ${bucket.className}`}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.04 * (index + 1) }}
        >
          <h3>{bucket.title}</h3>
          <p className="metric-big">{bucket.metric}</p>
          {bucket.items.length === 0 ? (
            <p className="muted">{bucket.emptyText}</p>
          ) : (
            <ul className="mini-list">
              {bucket.items.slice(0, 12).map((repo) => (
                <li key={repo.id}>
                  <span>{repo.shortPath}</span>
                  <small className="muted">{formatRepoFreshness(getRepoStatus(repo).daysSinceCommit)}</small>
                </li>
              ))}
            </ul>
          )}
        </motion.section>
      ))}
    </div>
  );
}
