import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Background, Controls, Edge, MiniMap, Node, ReactFlow } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { GraphEdge, GraphNode } from '@vamfi/repostellar-shared';
import { getGraph } from '../api';

interface GraphViewProps {
  scanId?: string;
}

function toReactFlow(graphNodes: GraphNode[], graphEdges: GraphEdge[]): { nodes: Node[]; edges: Edge[] } {
  const radius = 260;
  const nodeCount = Math.max(graphNodes.length, 1);

  const nodes: Node[] = graphNodes.map((node, index) => {
    const angle = (index / nodeCount) * Math.PI * 2;
    const ring = node.type === 'group' ? radius * 0.52 : radius;
    return {
      id: node.id,
      data: { label: node.label },
      position: {
        x: Math.cos(angle) * ring,
        y: Math.sin(angle) * ring
      },
      className: node.type === 'group' ? 'rf-group-node' : 'rf-repo-node'
    };
  });

  const edges: Edge[] = graphEdges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    animated: edge.kind !== 'same-parent',
    className: `edge-${edge.kind}`
  }));

  return { nodes, edges };
}

export default function GraphView({ scanId }: GraphViewProps) {
  const [mode, setMode] = useState<'path' | 'remote' | 'activity'>('path');
  const [use3d, setUse3d] = useState(false);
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
    nodes: nodes.map((node) => ({
      id: node.id,
      name: node.label,
      val: node.type === 'group' ? 11 : 5,
      color: node.type === 'group' ? '#0cd7b6' : '#f4f6ff'
    })),
    links: edges.map((edge) => ({ source: edge.source, target: edge.target }))
  }), [nodes, edges]);

  const flowGraph = useMemo(() => toReactFlow(nodes, edges), [nodes, edges]);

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
            <input type="checkbox" checked={use3d} onChange={(event) => setUse3d(event.target.checked)} />
            3D
          </label>
        </div>
      </div>

      {loading ? <p className="muted">Building graph...</p> : null}
      {error ? <p className="error-text">{error}</p> : null}

      {!use3d ? (
        <div className="react-flow-wrap">
          <ReactFlow nodes={flowGraph.nodes} edges={flowGraph.edges} fitView>
            <MiniMap />
            <Controls />
            <Background />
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
              linkWidth={1.4}
              nodeAutoColorBy="name"
            />
          ) : (
            <p className="muted">3D engine loading...</p>
          )}
        </div>
      )}
    </motion.section>
  );
}
