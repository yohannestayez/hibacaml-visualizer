import { MarkerType } from '@xyflow/react'
import { NodePreview } from '@/components/math/NodePreview'
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
} from 'react'
import '@xyflow/react/dist/style.css'
import { Button } from '@/components/ui/button'
import { lateralBreakdown, toneColors } from '@/data/inference'
import { poolProjectionColor } from '@/data/pool-weights'
import {
  flowLayoutKey,
  layoutFlow,
  routeOverlay,
  type FlowLayout,
  type PositionedItem,
} from '@/layout/flow-layout'
import {
  incidentLateralBundles,
  modelKey,
  resolveFlowTarget,
} from '@/layout/flow-projection'
import {
  columnLateralRoutes,
  graphLateralRoutes,
  projectFlowCues,
  signalForWire,
} from '@/layout/playback-routes'
import type { Graph } from '@/model/graph-schema'
import { useWorkspace, workspaceStore } from '@/store/use-workspace'
import { usePlaybackVisuals } from '@/store/use-training'
import { useTourSurface } from '@/tour/use-tour-surface'
import type { DiagramEdge, DiagramNode } from './flow/FlowElements'
import { FlowViewport } from './flow/FlowViewport'
import { flowColors } from './flow/connection-style'
import './flow/graph.css'

const folds = new WeakMap<Graph, { bankOpen: boolean; teacherOpen: boolean }>()
const defaultFolds = { bankOpen: true, teacherOpen: false }
const legend = [
  ['data', 'Data'],
  ['control', 'Control'],
  ['lateral', 'Lateral'],
  ['skip', 'Skip'],
  ['state', 'State'],
] as const

type LoadState = { graph: Graph; key: string; viewKey: string } & (
  { layout: FlowLayout } | { error: string }
)

function Diagram({
  graph,
  highlightedInputId,
}: {
  graph: Graph
  highlightedInputId?: string
}) {
  const view = useWorkspace((state) => state.view)
  const tourRevision = useWorkspace((state) => state.tour?.revision)
  const training = useWorkspace(
    (state) => state.mode === 'training' && state.view.kind === 'network',
  )
  const selected = useWorkspace((state) => state.selectedNodeId)
  const hovered = useWorkspace((state) => state.hoveredTarget)
  const shell = useWorkspace((state) =>
    state.selectedNodeId === state.microcolumn?.nodeId
      ? state.microcolumn?.shell
      : undefined,
  )
  const microcolumnId = useWorkspace(
    (state) => state.microcolumn?.nodeId ?? null,
  )
  const [expanded, setExpanded] = useState(
    () => folds.get(graph) ?? defaultFolds,
  )
  const [tourFold, setTourFold] = useState<{
    revision: number
    open: boolean
  }>()
  const [result, setResult] = useState<LoadState>()
  const [trainingTeacherOpen, setTrainingTeacherOpen] = useState<boolean>()
  const [retry, retryLayout] = useState(0)
  const {
    inference,
    phase,
    complete,
    pendingSupport,
    support,
    preview,
    training: playback,
  } = usePlaybackVisuals(graph)
  const focusColumn =
    view.kind === 'column'
      ? view.columnId
      : selected
        ? inference?.columnByNode.get(selected)?.id
        : undefined
  const bankOpen =
    view.kind === 'network' &&
    (tourRevision === undefined
      ? expanded.bankOpen
      : tourFold?.revision === tourRevision
        ? tourFold.open
        : true)
  const teacherOpen =
    training &&
    ((tourRevision !== undefined && !!selected?.startsWith('teacher/')) ||
      (trainingTeacherOpen ??
        (playback.main?.event.chapter === 'teacher' || expanded.teacherOpen)))
  const routerOpen =
    training &&
    (playback.main?.event.chapter === 'acquire' ||
      playback.main?.event.chapter === 'routing')
  const options = useMemo(
    () => ({ bankOpen, teacherOpen, routerOpen, microcolumnId, training }),
    [bankOpen, teacherOpen, routerOpen, microcolumnId, training],
  )
  const key = flowLayoutKey(view, options)
  const viewKey = view.kind === 'network' ? 'network' : view.columnId

  useEffect(() => {
    let current = true
    layoutFlow(graph, view, options).then(
      (layout) => {
        if (current) setResult({ graph, key, viewKey, layout })
      },
      (error: unknown) => {
        if (current)
          setResult({
            graph,
            key,
            viewKey,
            error:
              error instanceof Error
                ? error.message
                : 'Graph positions could not be calculated.',
          })
      },
    )
    return () => {
      current = false
    }
  }, [graph, view, viewKey, options, key, retry])

  useEffect(
    () => () => {
      const state = workspaceStore.getState()
      if (state.hoveredTarget?.owner === 'flow')
        state.clearPreview(state.hoveredTarget)
    },
    [],
  )

  const ready =
    result?.key === key && result.graph === graph ? result : undefined
  useTourSurface(
    'graph',
    ready ? ('layout' in ready ? 'ready' : 'fallback') : 'loading',
  )
  const layout =
    result?.graph === graph &&
    result.viewKey === viewKey &&
    'layout' in result &&
    (tourRevision === undefined || ready)
      ? result.layout
      : undefined
  const selectedKey = resolveFlowTarget(layout?.projection, selected, shell)
  const hoveredKey = resolveFlowTarget(
    layout?.projection,
    hovered?.nodeId,
    hovered?.shell,
  )
  const hoverNode =
    hoveredKey && hovered?.owner === 'flow'
      ? graph.nodes.find(({ id }) => id === hovered.nodeId)
      : undefined
  const focusKey =
    hovered?.source === 'keyboard' && hovered.owner === 'flow'
      ? hoveredKey
      : selectedKey
  const expansion = useMemo(() => {
    if (!layout) return undefined
    const id = layout.projection.openMicrocolumn
      ? modelKey(layout.projection.openMicrocolumn)
      : layout.nodes.find(
          (node) => node.disclosure === 'teacher' && node.expanded,
        )?.id
    const box = id && layout.absolute.get(id)
    return id && box ? { id, box } : undefined
  }, [layout])

  const disclose = useCallback(
    (item: PositionedItem) => {
      const state = workspaceStore.getState()
      if (item.address && item.disclosure === 'microcolumn')
        state.toggleMicrocolumn(item.address.nodeId)
      if (item.address && item.disclosure === 'column')
        state.openColumn(item.address.nodeId)
      if (item.disclosure !== 'bank' && item.disclosure !== 'teacher') return
      if (item.disclosure === 'teacher' && training) {
        setTrainingTeacherOpen(!teacherOpen)
        return
      }
      const field = item.disclosure === 'bank' ? 'bankOpen' : 'teacherOpen'
      const next = {
        ...expanded,
        [field]: field === 'bankOpen' ? !bankOpen : !expanded.teacherOpen,
      }
      if (field === 'bankOpen' && tourRevision !== undefined)
        setTourFold({ revision: tourRevision, open: next.bankOpen })
      folds.set(graph, next)
      setExpanded(next)
    },
    [bankOpen, expanded, graph, tourRevision, training, teacherOpen],
  )

  // Highlighting and support changes decorate an existing layout.
  const cues = useMemo(
    () => projectFlowCues(phase, layout?.projection, complete),
    [phase, layout, complete],
  )
  const lateral = useMemo(
    () =>
      layout
        ? phase?.id === 'lateral' && inference
          ? graphLateralRoutes(inference, layout, focusColumn)
          : incidentLateralBundles(graph, layout.projection, selected).map(
              (wire) => routeOverlay(wire, layout),
            )
        : [],
    [graph, layout, selected, phase, inference, focusColumn],
  )
  const nodes = useMemo<DiagramNode[]>(
    () =>
      layout?.nodes.map((item) => ({
        id: item.id,
        type: 'architecture',
        parentId: item.parent,
        position: { x: item.x, y: item.y },
        width: item.width,
        height: item.height,
        zIndex: item.expanded ? 0 : 3,
        selected: selectedKey === item.id,
        data: {
          item,
          disclose,
          hovered: hoveredKey === item.id,
          cue:
            cues.get(item.id) ??
            (phase?.id === 'lateral' && item.id === 'terminal:other-k2'
              ? 'data'
              : undefined),
          active:
            item.kind === 'column' && item.address && !pendingSupport
              ? support.has(item.address.nodeId)
              : undefined,
          preview:
            item.kind === 'column' &&
            !!item.address &&
            !!preview?.has(item.address.nodeId),
        },
      })) ?? [],
    [
      layout,
      selectedKey,
      hoveredKey,
      disclose,
      cues,
      phase,
      pendingSupport,
      support,
      preview,
    ],
  )
  const edges = useMemo<DiagramEdge[]>(
    () =>
      layout
        ? [...columnLateralRoutes(phase, layout.wires), ...lateral].map(
            (wire) => {
              const signal = complete ? undefined : signalForWire(phase, wire)
              const projection =
                highlightedInputId !== undefined &&
                wire.origins.some(({ id }) => id === highlightedInputId)
              return {
                id: wire.id,
                type: 'connection',
                source: wire.from,
                target: wire.to,
                targetHandle: wire.targetHandle,
                zIndex: 2,
                markerEnd: {
                  type: MarkerType.ArrowClosed,
                  width: 10,
                  height: 10,
                  color: projection
                    ? poolProjectionColor
                    : signal
                      ? toneColors[signal.tone]
                      : flowColors[wire.kind],
                },
                data: {
                  wire,
                  signal,
                  projection,
                  emphasized: [wire.from, wire.to].some(
                    (id) => id === selectedKey || id === hoveredKey,
                  ),
                },
              }
            },
          )
        : [],
    [
      layout,
      phase,
      lateral,
      complete,
      selectedKey,
      hoveredKey,
      highlightedInputId,
    ],
  )
  const note =
    view.kind === 'network' && graph.columnBank
      ? pendingSupport
        ? 'Support pending'
        : `${support.size}/${graph.columnBank.columns.length} columns active`
      : view.kind === 'column'
        ? layout?.nodes.find(({ id }) => id === modelKey(view.columnId))?.label
        : 'Network'

  return (
    <div className="flow-dock" aria-busy={!ready}>
      {layout ? (
        <FlowViewport
          key={viewKey}
          graph={graph}
          viewKey={viewKey}
          nodes={nodes}
          edges={edges}
          focus={focusKey ? layout.absolute.get(focusKey) : undefined}
          tourRevision={tourRevision}
          expansion={expansion}
          phase={phase}
          note={
            phase?.id === 'lateral' && inference
              ? lateralBreakdown(inference, focusColumn)
              : note
          }
        />
      ) : ready && 'error' in ready ? (
        <div className="flow-message" role="alert">
          <strong>Graph layout unavailable</strong>
          <p>{ready.error}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setResult(undefined)
              retryLayout((n) => n + 1)
            }}
          >
            Retry layout
          </Button>
        </div>
      ) : (
        <p className="flow-message" role="status">
          Laying out the computational graph…
        </p>
      )}
      <ul className="flow-legend" aria-label="Connection types">
        {legend.map(([kind, label]) => (
          <li
            key={kind}
            data-kind={kind}
            style={{ '--wire-color': flowColors[kind] } as CSSProperties}
          >
            <span aria-hidden="true" />
            {label}
          </li>
        ))}
      </ul>
      {hoverNode && (
        <NodePreview
          className="flow-hover"
          node={hoverNode}
          shellId={hovered?.shell}
          channel={hovered?.channel}
        />
      )}
    </div>
  )
}

export default function GraphPanel({
  highlightedInputId,
}: {
  highlightedInputId?: string
}) {
  const graph = useWorkspace((state) => state.graph)
  return (
    graph && (
      <Diagram
        key={graph.id}
        graph={graph}
        highlightedInputId={highlightedInputId}
      />
    )
  )
}
