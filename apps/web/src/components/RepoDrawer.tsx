import * as Dialog from '@radix-ui/react-dialog';
import { motion } from 'framer-motion';
import { RepoCommit, RepoFileEntry, RepoRecord } from '@vamfi/repostellar-shared';
import { formatRepoFreshness, getRepoStatus } from '../lib/repoStatus';

interface RepoDrawerProps {
  repo?: RepoRecord;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  files: RepoFileEntry[];
  commits: RepoCommit[];
  filePath: string;
  loadingFiles: boolean;
  loadingCommits: boolean;
  onNavigatePath: (next: string) => void;
}

export default function RepoDrawer(props: RepoDrawerProps) {
  const {
    repo,
    open,
    onOpenChange,
    files,
    commits,
    filePath,
    loadingFiles,
    loadingCommits,
    onNavigatePath
  } = props;
  const status = repo ? getRepoStatus(repo) : null;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="drawer-overlay" />
        <Dialog.Content className="drawer-content">
          {!repo ? (
            <p className="muted">Select a repository to inspect details.</p>
          ) : (
            <motion.div initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }}>
              <Dialog.Title className="drawer-title">{repo.name}</Dialog.Title>
              <Dialog.Description className="muted">{repo.path}</Dialog.Description>

              <p className="summary-text">{repo.summary.sentence}</p>
              <div className="chip-wrap drawer-chip-wrap">
                {repo.summary.tags.map((tag) => (
                  <span className="chip" key={tag}>{tag}</span>
                ))}
                <span className="chip alt">{repo.defaultBranch}</span>
                <span className="chip alt">{repo.dirty ? 'dirty' : 'clean'}</span>
                {status ? <span className={`chip status-chip heat-${status.heat}`}>{status.heat}</span> : null}
                {status ? <span className={`chip status-chip pulse-${status.pulse}`}>{status.pulse}</span> : null}
                {status ? <span className={`chip status-chip remote-${status.remote}`}>{status.remote}</span> : null}
              </div>
              <div className="drawer-metrics">
                <div>
                  <span>Freshness</span>
                  <strong>{status ? formatRepoFreshness(status.daysSinceCommit) : 'Unknown'}</strong>
                </div>
                <div>
                  <span>Remote</span>
                  <strong>{repo.remoteHosts[0] || (repo.remotes.length > 0 ? 'configured' : 'none')}</strong>
                </div>
                <div>
                  <span>Git Type</span>
                  <strong>{repo.gitType === 'file' ? 'worktree' : 'repository'}</strong>
                </div>
              </div>

              <section className="drawer-section">
                <h4>File Explorer</h4>
                <div className="path-row">
                  <button onClick={() => onNavigatePath('.')}>root</button>
                  <span className="mono">{filePath}</span>
                </div>
                {loadingFiles ? <p className="muted">Loading files...</p> : null}
                <div className="drawer-list">
                  {files.map((entry) => (
                    <button
                      key={entry.relativePath}
                      className="drawer-list-item"
                      onClick={() => {
                        if (entry.type === 'directory') onNavigatePath(entry.relativePath);
                      }}
                    >
                      <span>{entry.type === 'directory' ? 'DIR' : 'FILE'} {entry.name}</span>
                      <span className="muted mono">{entry.type}</span>
                    </button>
                  ))}
                </div>
              </section>

              <section className="drawer-section">
                <h4>Recent Commits</h4>
                {loadingCommits ? <p className="muted">Loading commits...</p> : null}
                <div className="drawer-list">
                  {commits.map((commit) => (
                    <div key={commit.hash} className="drawer-list-item static">
                      <div>
                        <strong className="mono">{commit.shortHash}</strong>
                        <div>{commit.subject}</div>
                      </div>
                      <div className="muted mono">{new Date(commit.authoredAt).toLocaleDateString()}</div>
                    </div>
                  ))}
                </div>
              </section>
            </motion.div>
          )}
          <Dialog.Close className="drawer-close">Close</Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
