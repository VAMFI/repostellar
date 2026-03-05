export type Confidence = 'high' | 'medium' | 'low';

export interface RepoSummary {
  sentence: string;
  tags: string[];
  confidence: Confidence;
  signals: string[];
}

export interface RepoRecord {
  id: string;
  path: string;
  name: string;
  root: string;
  shortPath: string;
  gitType: 'directory' | 'file';
  gitMetaPath: string;
  gitDirPointer?: string | null;
  remotes: string[];
  remoteHosts: string[];
  defaultBranch: string;
  dirty: boolean;
  lastCommitAt?: string;
  lastCommitMessage?: string;
  summary: RepoSummary;
}

export interface ScanProgressEvent {
  scanId: string;
  state: 'running' | 'done' | 'cancelled' | 'error';
  scannedDirs: number;
  reposFound: number;
  currentPath?: string;
  warning?: string;
  message?: string;
}

export interface ScanStartInput {
  roots: string[];
  maxDepth: number;
  includeHidden: boolean;
  ignore: string[];
}

export interface ScanStartOutput {
  scanId: string;
}

export interface RepoFileEntry {
  name: string;
  relativePath: string;
  absolutePath: string;
  type: 'file' | 'directory';
  size: number;
}

export interface RepoCommit {
  hash: string;
  shortHash: string;
  authorName: string;
  authorEmail: string;
  authoredAt: string;
  subject: string;
}

export interface GraphNode {
  id: string;
  type: 'repo' | 'group';
  label: string;
  group?: string;
  repoId?: string;
  meta?: Record<string, string | number | boolean | null>;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: 'same-parent' | 'nested' | 'same-remote' | 'activity-group';
  weight: number;
}
