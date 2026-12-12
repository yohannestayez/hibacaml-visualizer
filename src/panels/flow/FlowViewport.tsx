import {
  Background,
  getViewportForBounds,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type FitViewOptions,
  type Viewport,
} from '@xyflow/react'
import { Minus, Plus, Scan } from 'lucide-react'
import { useReducedMotion } from 'motion/react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Button } from '@/components/ui/button'
import type { Phase } from '@/data/inference'
import { type FlowBox } from '@/layout/flow-layout'
import type { Graph } from '@/model/graph-schema'
import { useWorkspace } from '@/store/use-workspace'
import {
  FlowCard,
  FlowConnection,
  type DiagramEdge,
  type DiagramNode,
} from './FlowElements'
import { FlowPulses } from './FlowPulses'

const nodesByType = { architecture: FlowCard }
const edgesByType = { connection: FlowConnection }
const fitOptions: FitViewOptions = { padding: 0.055, maxZoom: 1.1 }
const viewportCache = new WeakMap<Graph, Map<string, Viewport>>()

function cachedViews(graph: Graph) {
  const saved = viewportCache.get(graph)
  if (saved) return saved
  const fresh = new Map<string, Viewport>()
  viewportCache.set(graph, fresh)
  return fresh
}

function Viewport({
  graph,
  viewKey,
  nodes,
  edges,
  focus,
  tourRevision,
  expansion,
  note,
  phase,
}: {
  graph: Graph
  viewKey: string
  nodes: DiagramNode[]
  edges: DiagramEdge[]
  focus?: FlowBox
  tourRevision?: number
  expansion?: { id: string; box: FlowBox }
  note?: ReactNode
  phase?: Phase
}) {
  const body = useRef<HTMLDivElement>(null)
  const [initial] = useState(() => cachedViews(graph).get(viewKey))
  const { fitView, zoomIn, zoomOut, getViewport, setCenter, setViewport } =
    useReactFlow<DiagramNode, DiagramEdge>()
  const reduced = useReducedMotion()
  const select = useWorkspace((state) => state.selectNode)
  const duration = reduced ? 0 : 160
  const save = useCallback(
    (viewport: Viewport) => cachedViews(graph).set(viewKey, viewport),
    [graph, viewKey],
  )
  const framed = useRef(initial ? expansion?.id : undefined)
  const beforeExpansion = useRef<Viewport>(undefined)
  const lastFocus = useRef(
    initial && tourRevision === undefined ? focus : undefined,
  )

  useEffect(() => {
    const canvas = body.current
    if (!canvas || framed.current === expansion?.id) return
    const frame = window.requestAnimationFrame(() => {
      if (expansion) {
        beforeExpansion.current ??= getViewport()
        const bounds = getViewportForBounds(
          expansion.box,
          canvas.clientWidth,
          canvas.clientHeight,
          0.18,
          1.3,
          0.14,
        )
        void setViewport(bounds, { duration })
      } else if (beforeExpansion.current) {
        void setViewport(beforeExpansion.current, { duration })
        beforeExpansion.current = undefined
      }
      framed.current = expansion?.id
    })
    return () => window.cancelAnimationFrame(frame)
  }, [expansion, duration, getViewport, setViewport])

  useEffect(() => {
    const canvas = body.current
    if (!focus) {
      lastFocus.current = undefined
      return
    }
    if (!canvas || lastFocus.current === focus) return
    if (framed.current !== expansion?.id) return
    lastFocus.current = focus
    const frame = window.requestAnimationFrame(() => {
      const { x, y, zoom } = getViewport()
      const cx = focus.x + focus.width / 2
      // For a frame, reveal the selectable heading instead of its interior.
      const cy = focus.y + Math.min(19, focus.height / 2)
      const sx = cx * zoom + x
      const sy = cy * zoom + y
      const margin = 16
      if (
        sx < margin ||
        sx > canvas.clientWidth - margin ||
        sy < margin ||
        sy > canvas.clientHeight - margin
      )
        void setCenter(cx, cy, { zoom, duration })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [focus, expansion, duration, getViewport, setCenter])

  const buttons = useMemo(
    () => [
      { label: 'Zoom graph in', icon: Plus, run: () => zoomIn({ duration }) },
      {
        label: 'Zoom graph out',
        icon: Minus,
        run: () => zoomOut({ duration }),
      },
      {
        label: 'Fit graph',
        icon: Scan,
        run: () => fitView({ ...fitOptions, duration }),
      },
    ],
    [zoomIn, zoomOut, fitView, duration],
  )

  return (
    <>
      <div className="flow-toolbar">
        <p>{note}</p>
        <div
          className="flow-tools"
          role="group"
          aria-label="Graph view controls"
        >
          {buttons.map(({ label, icon: Icon, run }) => (
            <Button
              key={label}
              type="button"
              size="icon-xs"
              variant="ghost"
              title={label}
              aria-label={label}
              onClick={() => void run()}
            >
              <Icon aria-hidden="true" />
            </Button>
          ))}
        </div>
      </div>
      <div
        className="flow-canvas"
        ref={body}
        aria-label="Architecture dependencies"
      >
        <ReactFlow<DiagramNode, DiagramEdge>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodesByType}
          edgeTypes={edgesByType}
          defaultViewport={initial}
          fitView={!initial}
          fitViewOptions={fitOptions}
          onViewportChange={save}
          onPaneClick={() => select(null)}
          colorMode="dark"
          minZoom={0.18}
          maxZoom={2.5}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          edgesReconnectable={false}
          elementsSelectable={false}
          elevateNodesOnSelect={false}
          elevateEdgesOnSelect={false}
          deleteKeyCode={null}
          zoomOnDoubleClick={false}
          preventScrolling
        >
          <Background gap={18} size={1} color="#222e3c" />
          {phase && !reduced && <FlowPulses phase={phase} edges={edges} />}
        </ReactFlow>
      </div>
    </>
  )
}

export function FlowViewport(props: Parameters<typeof Viewport>[0]) {
  return (
    <ReactFlowProvider>
      <Viewport {...props} />
    </ReactFlowProvider>
  )
}
