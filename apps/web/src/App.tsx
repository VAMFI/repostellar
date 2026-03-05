import { useEffect, useMemo, useRef, useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { motion, useReducedMotion } from 'framer-motion';
import { RepoCommit, RepoFileEntry, RepoRecord } from '@vamfi/repostellar-shared';
import AtlasView from './components/AtlasView';
import GraphView from './components/GraphView';
import InsightsView from './components/InsightsView';
import RepoDrawer from './components/RepoDrawer';
import { cancelScan, createScanEventSource, getRepoCommits, getRepoFiles, getRepos, startScan } from './api';
import { summarizeRepoHealth } from './lib/repoStatus';

const defaultRoot = '/Users/amba';

export default function App() {
  const [rootsText, setRootsText] = useState(() => localStorage.getItem('repostellar-roots') || defaultRoot);
  const [maxDepth, setMaxDepth] = useState(16);
  const [includeHidden, setIncludeHidden] = useState(false);
  const [ignoreText, setIgnoreText] = useState('.cache,node_modules,.git,.next,.terraform');
  const [search, setSearch] = useState('');
  const [scanId, setScanId] = useState<string>();
  const [scanState, setScanState] = useState<'idle' | 'running' | 'done' | 'cancelled' | 'error'>('idle');
  const [scannedDirs, setScannedDirs] = useState(0);
  const [reposFound, setReposFound] = useState(0);
  const [statusText, setStatusText] = useState('Ready to scan your local system.');
  const [repos, setRepos] = useState<RepoRecord[]>([]);
  const [selectedRepo, setSelectedRepo] = useState<RepoRecord>();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('atlas');

  const [filePath, setFilePath] = useState('.');
  const [files, setFiles] = useState<RepoFileEntry[]>([]);
  const [commits, setCommits] = useState<RepoCommit[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [loadingCommits, setLoadingCommits] = useState(false);

  const sourceRef = useRef<EventSource | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const reducedMotion = useReducedMotion();

  const healthSummary = useMemo(() => summarizeRepoHealth(repos), [repos]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    localStorage.setItem('repostellar-roots', rootsText);
  }, [rootsText]);

  useEffect(() => {
    if (!selectedRepo) return;

    setLoadingFiles(true);
    getRepoFiles(selectedRepo.id, filePath)
      .then((payload) => setFiles(payload.entries))
      .catch((error: Error) => setStatusText(`File explorer error: ${error.message}`))
      .finally(() => setLoadingFiles(false));
  }, [selectedRepo, filePath]);

  useEffect(() => {
    if (!selectedRepo) return;

    setLoadingCommits(true);
    getRepoCommits(selectedRepo.id, selectedRepo.defaultBranch, 60)
      .then((payload) => setCommits(payload.commits))
      .catch((error: Error) => setStatusText(`Commit explorer error: ${error.message}`))
      .finally(() => setLoadingCommits(false));
  }, [selectedRepo]);

  useEffect(() => {
    if (!scanId) return;

    sourceRef.current?.close();
    const source = createScanEventSource(scanId);
    sourceRef.current = source;
    let expectedClose = false;

    source.addEventListener('connected', () => {
      setStatusText('Scan session connected.');
    });

    source.addEventListener('progress', (event) => {
      const payload = JSON.parse((event as MessageEvent).data);
      setScannedDirs(payload.scannedDirs || 0);
      setReposFound(payload.reposFound || 0);
      setStatusText(payload.currentPath ? `Scanning: ${payload.currentPath}` : 'Scanning filesystem...');
    });

    source.addEventListener('repoFound', (event) => {
      const payload = JSON.parse((event as MessageEvent).data);
      const repo = payload.repo as RepoRecord;
      setRepos((prev) => [...prev, repo]);
      setReposFound((current) => {
        const nextFromPayload = Number(payload.reposFound || 0);
        if (nextFromPayload > 0) {
          return nextFromPayload;
        }
        return current + 1;
      });
    });

    source.addEventListener('warning', (event) => {
      const payload = JSON.parse((event as MessageEvent).data);
      setStatusText(`Warning: ${payload.warning}`);
    });

    source.addEventListener('done', async () => {
      expectedClose = true;
      setScanState('done');
      setStatusText('Scan completed.');
      try {
        const payload = await getRepos(scanId, search);
        setRepos(payload.items);
        setScannedDirs(payload.scannedDirs || scannedDirs);
        setReposFound(payload.reposFound || payload.total);
      } catch {
        // list may already be hydrated via stream
      }
      source.close();
    });

    source.addEventListener('cancelled', () => {
      expectedClose = true;
      setScanState('cancelled');
      setStatusText('Scan cancelled.');
      source.close();
    });

    source.addEventListener('error', () => {
      if (expectedClose) {
        return;
      }
      setScanState('error');
      setStatusText('Scan stream disconnected.');
    });

    return () => {
      source.close();
    };
  }, [scanId]);

  async function loadReposNow(currentScanId: string) {
    const payload = await getRepos(currentScanId, search);
    setRepos(payload.items);
    setScannedDirs(payload.scannedDirs || 0);
    setReposFound(payload.reposFound || payload.total);
    setStatusText(`Loaded ${payload.total} repositories (${payload.state}).`);
  }

  async function handleStartScan() {
    try {
      const roots = rootsText
        .split(/\n|,/g)
        .map((root) => root.trim())
        .filter(Boolean);

      if (roots.length === 0) {
        setStatusText('Enter at least one root path.');
        return;
      }

      if (sourceRef.current) {
        sourceRef.current.close();
      }

      setRepos([]);
      setSelectedRepo(undefined);
      setFiles([]);
      setCommits([]);
      setFilePath('.');
      setScannedDirs(0);
      setReposFound(0);
      setScanState('running');

      const scan = await startScan({
        roots,
        maxDepth,
        includeHidden,
        ignore: ignoreText.split(',').map((item) => item.trim()).filter(Boolean)
      });

      setScanId(scan.scanId);
      setStatusText('Scan started...');
    } catch (error) {
      setScanState('error');
      setStatusText(error instanceof Error ? error.message : 'Failed to start scan');
    }
  }

  async function handleCancelScan() {
    if (!scanId) return;
    try {
      await cancelScan(scanId);
      setScanState('cancelled');
      setStatusText('Cancellation requested.');
    } catch (error) {
      setStatusText(error instanceof Error ? error.message : 'Unable to cancel scan');
    }
  }

  function handleSelectRepo(repo: RepoRecord) {
    setSelectedRepo(repo);
    setDrawerOpen(true);
    setFilePath('.');
  }

  async function handleRefreshCurrentList() {
    if (!scanId) return;
    try {
      await loadReposNow(scanId);
    } catch (error) {
      setStatusText(error instanceof Error ? error.message : 'Unable to refresh repository list');
    }
  }

  const filteredRepos = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return repos;
    return repos.filter((repo) =>
      `${repo.path} ${repo.summary.sentence} ${repo.summary.tags.join(' ')} ${repo.defaultBranch}`.toLowerCase().includes(q)
    );
  }, [repos, search]);

  return (
    <div className="app-shell">
      <div className="ambient-grid" aria-hidden="true" />
      <header className="hero">
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 18 }}
          animate={reducedMotion ? undefined : { opacity: 1, y: 0 }}
          className="hero-card"
        >
          <div>
            <h1>VAMFI RepoStellar</h1>
            <p className="muted">
              Local-first Git atlas for system-scale discovery, branch health, and relationship-aware repository exploration.
            </p>
          </div>
          <div className="hero-stats">
            <div><span>Scan State</span><strong>{scanState}</strong></div>
            <div><span>Scanned Dirs</span><strong>{scannedDirs}</strong></div>
            <div><span>Repos Found</span><strong>{reposFound}</strong></div>
            <div><span>Hot</span><strong>{healthSummary.hot}</strong></div>
            <div><span>Live</span><strong>{healthSummary.live}</strong></div>
            <div><span>Lonely</span><strong>{healthSummary.lonely}</strong></div>
            <div><span>Dirty</span><strong>{healthSummary.dirty}</strong></div>
          </div>
        </motion.div>
      </header>

      <section className="controls panel">
        <div className="control-grid">
          <label>
            Roots (comma or newline separated)
            <textarea value={rootsText} onChange={(event) => setRootsText(event.target.value)} rows={3} />
          </label>
          <label>
            Max depth
            <input type="number" min={2} max={30} value={maxDepth} onChange={(event) => setMaxDepth(Number(event.target.value || 16))} />
          </label>
          <label>
            Ignore list
            <input value={ignoreText} onChange={(event) => setIgnoreText(event.target.value)} />
          </label>
          <label className="toggle-inline">
            <input type="checkbox" checked={includeHidden} onChange={(event) => setIncludeHidden(event.target.checked)} />
            Include hidden directories
          </label>
        </div>

        <div className="control-actions">
          <button className="btn-primary" onClick={handleStartScan} disabled={scanState === 'running'}>Start Scan</button>
          <button className="btn-outline" onClick={handleCancelScan} disabled={!scanId || scanState !== 'running'}>Cancel</button>
          <button className="btn-outline" onClick={handleRefreshCurrentList} disabled={!scanId}>Refresh View</button>
          <input
            ref={searchRef}
            className="search"
            placeholder="Filter repos (Ctrl/Cmd + K)"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>

        <p className="muted status-line">{statusText}</p>
      </section>

      <Tabs.Root value={activeTab} onValueChange={setActiveTab} className="tabs-root">
        <Tabs.List className="tabs-list">
          <Tabs.Trigger value="atlas">Atlas</Tabs.Trigger>
          <Tabs.Trigger value="graph">Graph</Tabs.Trigger>
          <Tabs.Trigger value="insights">Insights</Tabs.Trigger>
        </Tabs.List>

        <Tabs.Content value="atlas">
          <AtlasView repos={filteredRepos} search={search} selectedRepoId={selectedRepo?.id} onSelectRepo={handleSelectRepo} />
        </Tabs.Content>

        <Tabs.Content value="graph">
          <GraphView scanId={scanId} />
        </Tabs.Content>

        <Tabs.Content value="insights">
          <InsightsView repos={filteredRepos} />
        </Tabs.Content>
      </Tabs.Root>

      <RepoDrawer
        repo={selectedRepo}
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        files={files}
        commits={commits}
        filePath={filePath}
        loadingFiles={loadingFiles}
        loadingCommits={loadingCommits}
        onNavigatePath={setFilePath}
      />
    </div>
  );
}
