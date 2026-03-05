import { memo, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Background,
  Controls,
  Edge,
  Handle,
  MarkerType,
  MiniMap,
  Node,
  NodeProps,
  Position,
  ReactFlow
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { GraphEdge, GraphNode } from '@vamfi/repostellar-shared';
import { getGraph } from '../api';

interface GraphViewProps {
  scanId?: string;
}

type NodeHeat = 'hot' | 'warm' | 'cold' | 'dormant';

type RepoNodeData = {
  label: string;
  subtitle: string;
  heat: NodeHeat;
  dirty: boolean;
  lonely: boolean;
};

type GroupNodeData = {
  label: string;
  subtitle: string;
};

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

function daysSince(iso?: string | null): number {
  if (!iso) return Number.POSITIVE_INFINITY;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return Number.POSITIVE_INFINITY;
  return Math.floor((Date.now() - ts) / 86400000);
}

function getHeat(days: number): NodeHeat {
  if (days <= 7) return 'hot';
  if (days <= 30) return 'warm';
  if (days <= 90) return 'cold';
  return 'dormant';
}

function getRepoNodeSignals(node: GraphNode): { heat: NodeHeat; dirty: boolean; lonely: boolean; hasRemote: boolean } {
  const meta = node.meta || {};
  const dirty = Boolean(meta.dirty);
  const hasRemote = Boolean(meta.hasRemote);
  const lonely = !hasRemote;
  const heat = getHeat(daysSince(typeof meta.lastCommitAt === 'string' ? meta.lastCommitAt : null));
  return { heat, dirty, lonely, hasRemote };
}

function edgeColor(kind: GraphEdge['kind']): string {
  if (kind === 'nested') return '#8fdfc0';
  if (kind === 'same-remote') return '#6dbfe4';
  if (kind === 'activity-group') return '#f4bd67';
  return '#5a8479';
}

function phyllotaxisPosition(index: number, spacing = 44): { x: number; y: number } {
  const angle = index * GOLDEN_ANGLE;
  const radius = spacing * Math.sqrt(index + 1);
  return {
    x: Math.cos(angle) * radius,
    y: Math.sin(angle) * radius
  };
}

const RepoNode = memo(function RepoNode({ data, selected }: NodeProps<RepoNodeData>) {
  return (
    <div
      className={[
        'graph-node',
        'graph-node-repo',
        `heat-${data.heat}`,
        data.dirty ? 'is-dirty' : '',
        data.lonely ? 'is-lonely' : '',
        selected ? 'selected' : ''
      ].join(' ')}
    >
      <Handle type="target" position={Position.Left} className="graph-handle" />
      <Handle type="source" position={Position.Right} className="graph-handle" />
      <div className="graph-node-title">{data.label}</div>
      <div className="graph-node-sub">{data.subtitle}</div>
      <div className="graph-node-badges">
        <span className={`graph-badge heat ${data.heat}`}>{data.heat}</span>
        <span className={`graph-badge ${data.dirty ? 'dirty' : 'clean'}`}>{data.dirty ? 'dirty' : 'clean'}</span>
        <span className={`graph-badge remote ${data.lonely ? 'lonely' : 'connected'}`}>
          {data.lonely ? 'lonely' : 'linked'}
        </span>
      </div>
    </div>
  );
});

const GroupNode = memo(function GroupNode({ data, selected }: NodeProps<GroupNodeData>) {
  return (
    <div className={['graph-node', 'graph-node-group', selected ? 'selected' : ''].join(' ')}>
      <Handle type="target" position={Position.Left} className="graph-handle" />
      <Handle type="source" position={Position.Right} className="graph-handle" />
      <div className="graph-node-title">{data.label}</div>
      <div className="graph-node-sub">{data.subtitle}</div>
    </div>
  );
});

function toReactFlow(graphNodes: GraphNode[], graphEdges: GraphEdge[]): { nodes: Node[]; edges: Edge[] } {
  const groupNodes = graphNodes.filter((node) => node.type === 'group');
  const repoNodes = graphNodes.filter((node) => node.type === 'repo');
  const groupIds = new Set(groupNodes.map((node) => node.id));
  const repoIds = new Set(repoNodes.map((node) => node.id));

  const reposByGroup = new Map<string, string[]>();
  for (const group of groupNodes) {
    reposByGroup.set(group.id, []);
  }

  for (const edge of graphEdges) {
    if (groupIds.has(edge.source) && repoIds.has(edge.target)) {
      reposByGroup.get(edge.source)?.push(edge.target);
      continue;
    }

    if (groupIds.has(edge.target) && repoIds.has(edge.source)) {
      reposByGroup.get(edge.target)?.push(edge.source);
    }
  }

  const positions = new Map<string, { x: number; y: number }>();
  const assignedRepos = new Set<string>();

  if (groupNodes.length > 0) {
    const groupRadius = Math.max(210, Math.min(420, 150 + groupNodes.length * 30));

    groupNodes.forEach((group, index) => {
      const angle = (index / groupNodes.length) * Math.PI * 2 - Math.PI / 2;
      positions.set(group.id, {
        x: Math.cos(angle) * groupRadius,
        y: Math.sin(angle) * groupRadius
      });
    });

    groupNodes.forEach((group, groupIndex) => {
      const center = positions.get(group.id);
      if (!center) return;

      const members = reposByGroup.get(group.id) || [];
      const localRadius = Math.max(120, Math.min(260, 92 + members.length * 8));
      const step = (Math.PI * 2) / Math.max(members.length, 1);

      members.forEach((repoId, memberIndex) => {
        const angle = groupIndex * 0.42 + memberIndex * step;
        positions.set(repoId, {
          x: center.x + Math.cos(angle) * localRadius,
          y: center.y + Math.sin(angle) * localRadius
        });
        assignedRepos.add(repoId);
      });
    });
  }

  const unassignedRepos = repoNodes.filter((node) => !assignedRepos.has(node.id));
  unassignedRepos.forEach((node, index) => {
    positions.set(node.id, phyllotaxisPosition(index, 58));
  });

  const nodes: Node[] = graphNodes.map((node) => {
    const fallbackPosition = phyllotaxisPosition(Math.max(0, repoNodes.findIndex((entry) => entry.id === node.id)), 52);
    const position = positions.get(node.id) || fallbackPosition;

    if (node.type === 'group') {
      return {
        id: node.id,
        type: 'groupNode',
        data: {
          label: node.label,
          subtitle: `${(reposByGroup.get(node.id) || []).length} linked repos`
        } satisfies GroupNodeData,
        position,
        draggable: false,
        className: 'rf-group-node'
      };
    }

    const signals = getRepoNodeSignals(node);
    const subtitle = signals.lonely ? 'No remote configured' : signals.dirty ? 'Uncommitted changes' : 'Remote-linked';

    return {
      id: node.id,
      type: 'repoNode',
      data: {
        label: node.label,
        subtitle,
        heat: signals.heat,
        dirty: signals.dirty,
        lonely: signals.lonely
      } satisfies RepoNodeData,
      position,
      draggable: false,
      className: ['rf-repo-node', `status-${signals.heat}`, signals.dirty ? 'is-dirty' : '', signals.lonely ? 'is-lonely' : ''].join(' ')
    };
  });

  const edges: Edge[] = graphEdges.map((edge) => {
    const color = edgeColor(edge.kind);
    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      type: 'smoothstep',
      animated: edge.kind !== 'same-parent',
      className: `edge-${edge.kind}`,
      style: {
        stroke: color,
        strokeOpacity: 0.7,
        strokeWidth: edge.kind === 'nested' ? 1.9 : 1.35
      },
      markerEnd:
        edge.kind === 'same-remote' || edge.kind === 'activity-group'
          ? {
              type: MarkerType.ArrowClosed,
              color,
              width: 14,
              height: 14
            }
          : undefined
    };
  });

  return { nodes, edges };
}

export default function GraphView({ scanId }: GraphViewProps) {
  const [mode, setMode] = useState<'path' | 'remote' | 'activity'>('path');
  const [use3d, setUse3d] = useState(false);
  const [showMiniMap, setShowMiniMap] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nodes, setNodes] = useState<GraphNode[]>([]);
  const [edges, setEdges] = useState<GraphEdge[]>([]);
  const [ForceGraph, setForceGraph] = useState<any>(null);

  useEffect(() => {
    if (!scanId) return;
    setLoading(true);
    setError(null);

    getGraph(scanId, mode)
      .then((data) => {
        setNodes(data.nodes);
        setEdges(data.edges);
      })
      .catch((err: Error) => {
        setError(err.message);
      })
      .finally(() => setLoading(false));
  }, [scanId, mode]);

  useEffect(() => {
    if (!use3d || ForceGraph) return;

    import('react-force-graph-3d')
      .then((mod) => setForceGraph(() => mod.default))
      .catch(() => setForceGraph(null));
  }, [use3d, ForceGraph]);

  const graphData = useMemo(() => ({
    nodes: nodes.map((node) => {
      if (node.type === 'group') {
        return {
          id: node.id,
          name: node.label,
          val: 13,
          color: '#1ad6b2'
        };
      }
      const signals = getRepoNodeSignals(node);
      const color = signals.dirty
        ? '#ff8f7b'
        : signals.lonely
          ? '#f5bf64'
          : signals.heat === 'hot'
            ? '#34e2b8'
            : signals.heat === 'warm'
              ? '#74dcae'
              : signals.heat === 'cold'
                ? '#7cb8d6'
                : '#6f8290';
      return {
        id: node.id,
        name: node.label,
        val: signals.heat === 'hot' ? 8.4 : 6,
        color
      };
    }),
    links: edges.map((edge) => ({
      source: edge.source,
      target: edge.target,
      kind: edge.kind
    }))
  }), [nodes, edges]);

  const flowGraph = useMemo(() => toReactFlow(nodes, edges), [nodes, edges]);
  const repoNodes = useMemo(() => nodes.filter((node) => node.type === 'repo'), [nodes]);
  const repoStats = useMemo(() => {
    let hot = 0;
    let warm = 0;
    let cold = 0;
    let dormant = 0;
    let dirty = 0;
    let lonely = 0;
    for (const node of repoNodes) {
      const s = getRepoNodeSignals(node);
      if (s.heat === 'hot') hot += 1;
      if (s.heat === 'warm') warm += 1;
      if (s.heat === 'cold') cold += 1;
      if (s.heat === 'dormant') dormant += 1;
      if (s.dirty) dirty += 1;
      if (s.lonely) lonely += 1;
    }
    return { hot, warm, cold, dormant, dirty, lonely };
  }, [repoNodes]);

  const nodeTypes = useMemo(() => ({ repoNode: RepoNode, groupNode: GroupNode }), []);

  return (
    <motion.section className="panel graph-panel" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
      <div className="panel-topline">
        <h3>Graph View</h3>
        <div className="controls-inline">
          <select value={mode} onChange={(event) => setMode(event.target.value as 'path' | 'remote' | 'activity')}>
            <option value="path">Path Clusters</option>
            <option value="remote">Remote Host Clusters</option>
            <option value="activity">Activity Buckets</option>
          </select>
          <label className="toggle-inline">
            <input type="checkbox" checked={showMiniMap} onChange={(event) => setShowMiniMap(event.target.checked)} />
            Mini map
          </label>
          <label className="toggle-inline">
            <input type="checkbox" checked={use3d} onChange={(event) => setUse3d(event.target.checked)} />
            3D
          </label>
        </div>
      </div>
      <div className="graph-legend">
        <span><i className="legend-dot hot" />hot {repoStats.hot}</span>
        <span><i className="legend-dot warm" />warm {repoStats.warm}</span>
        <span><i className="legend-dot cold" />cold {repoStats.cold}</span>
        <span><i className="legend-dot dormant" />dormant {repoStats.dormant}</span>
        <span><i className="legend-dot remote lonely" />lonely {repoStats.lonely}</span>
        <span><i className="legend-dot remote dirty" />dirty {repoStats.dirty}</span>
      </div>

      {loading ? <p className="muted">Building graph...</p> : null}
      {error ? <p className="error-text">{error}</p> : null}

      {!use3d ? (
        <div className="react-flow-wrap">
          <ReactFlow
            nodes={flowGraph.nodes}
            edges={flowGraph.edges}
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ padding: 0.22 }}
            minZoom={0.18}
            maxZoom={1.8}
            proOptions={{ hideAttribution: true }}
          >
            {showMiniMap ? (
              <MiniMap
                pannable
                zoomable
                nodeColor={(node) => {
                  if ((node.className || '').includes('is-dirty')) return '#ff8f7b';
                  if ((node.className || '').includes('is-lonely')) return '#f5bf64';
                  if ((node.className || '').includes('status-hot')) return '#34e2b8';
                  if ((node.className || '').includes('status-warm')) return '#74dcae';
                  if ((node.className || '').includes('status-cold')) return '#7cb8d6';
                  if ((node.className || '').includes('rf-group-node')) return '#19d6b2';
                  return '#6f8290';
                }}
              />
            ) : null}
            <Controls />
            <Background gap={26} size={1} color="rgba(141,236,210,0.16)" />
          </ReactFlow>
        </div>
      ) : (
        <div className="force-wrap">
          {ForceGraph ? (
            <ForceGraph
              graphData={graphData}
              nodeLabel="name"
              backgroundColor="rgba(0,0,0,0)"
              linkOpacity={0.35}
              linkWidth={1.5}
              showNavInfo={false}
              enableNodeDrag={false}
              cooldownTicks={110}
              linkDirectionalParticles={1}
              linkDirectionalParticleWidth={1.6}
              linkDirectionalParticleSpeed={0.0028}
              linkColor={(link: any) => edgeColor(link.kind as GraphEdge['kind'])}
            />
          ) : (
            <p className="muted">3D engine loading...</p>
          )}
        </div>
      )}
    </motion.section>
  );
}
