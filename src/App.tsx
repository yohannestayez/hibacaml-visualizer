import {
  AlertCircle,
  Box,
  Boxes,
  GitFork,
  Grid3X3,
  Layers3,
  PanelLeft,
  PanelRight,
  Scan,
  X,
} from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { activeColumns, physicalColumns } from '@/model/column-bank'
import type { GraphIssue } from '@/model/load-graph'
import { microcolumnShells } from '@/model/microcolumn'
import { Inspector } from '@/panels/Inspector'
import { Timeline } from '@/panels/Timeline'
import { useWorkspace, workspaceStore } from '@/store/use-workspace'
import { useInference } from '@/store/use-inference'
import { useTraining } from '@/store/use-training'
import { supportLabel } from '@/data/training/teacher'
import { poolProjections } from '@/data/pool-weights'
import { TourLaunch, TourStrip } from '@/tour/TourControls'

type Side = 'left' | 'right'
const ArchitectureScene = lazy(() => import('@/scene/ArchitectureScene'))
const GraphPanel = lazy(() => import('@/panels/GraphPanel'))
const WeightPanel = lazy(() => import('@/panels/weights/WeightPanel'))
const PoolWeightPanel = lazy(() => import('@/panels/weights/PoolWeightPanel'))

function closePanel(side: Side) {
  workspaceStore
    .getState()
    .setPanelOpen(side === 'left' ? 'leftOpen' : 'rightOpen', false)
  document.getElementById(`toggle-${side}-panel`)?.focus()
}

function SidePanel({
  side,
  open,
  title,
  children,
}: {
  side: Side
  open: boolean
  title: string
  children: ReactNode
}) {
  const reducedMotion = useReducedMotion()
  const Icon = side === 'left' ? GitFork : Box
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.aside
          id={`${side}-panel`}
          className={`side-panel side-panel-${side}`}
          aria-label={title}
          initial={{
            opacity: 0,
            x: reducedMotion ? 0 : side === 'left' ? -14 : 14,
          }}
          animate={{ opacity: 1, x: 0 }}
          exit={{
            opacity: 0,
            x: reducedMotion ? 0 : side === 'left' ? -14 : 14,
          }}
          transition={{ duration: reducedMotion ? 0 : 0.16 }}
        >
          <div className="panel-heading">
            <Icon size={15} strokeWidth={1.6} aria-hidden="true" />
            <h2>{title}</h2>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={`Close ${title.toLowerCase()}`}
              onClick={() => closePanel(side)}
            >
              <X />
            </Button>
          </div>
          {children}
        </motion.aside>
      )}
    </AnimatePresence>
  )
}

function GraphError({ issues }: { issues: GraphIssue[] }) {
  return (
    <main className="graph-error">
      <Alert variant="destructive" className="graph-error-box">
        <AlertCircle />
        <AlertTitle>Graph could not load</AlertTitle>
        <AlertDescription>
          <p>Correct the bundled graph file and reload the workspace.</p>
          <ul>
            {issues.map(({ nodeId, path, message }, index) => (
              <li key={`${path}-${index}`}>
                <code>{nodeId ? `${nodeId} · ${path}` : path}</code>
                {message}
              </li>
            ))}
          </ul>
        </AlertDescription>
      </Alert>
    </main>
  )
}

function SupportChooser() {
  const { pendingSupport } = useInference()
  const { main, at } = useTraining()
  const graph = useWorkspace((state) => state.graph)
  const supportId = useWorkspace((state) => state.supportId)
  const selectSupport = useWorkspace((state) => state.selectSupport)
  const bank = graph?.columnBank
  if (!graph || !bank) return null
  if (main)
    return (
      <div className="support-control">
        <span>Training support</span>
        <p aria-live="polite">
          <strong>
            {main.state.committed ? 'Committed' : 'Task B pending'}
          </strong>
          <span>
            {main.state.committed
              ? supportLabel(main.state.committed)
              : 'Task A checkpoint'}
          </span>
        </p>
        {at?.event.preview && (
          <p>
            <strong>
              {at.event.chapter === 'routing'
                ? 'Routing preview'
                : 'Candidate preview'}
            </strong>
            <span>{supportLabel(at.event.preview)}</span>
          </p>
        )}
        {at?.preview && !at.event.preview && (
          <p>
            <strong>Trial preview</strong>
            <span>
              {supportLabel(
                [...at.preview].filter((id) =>
                  bank.columns.some(
                    (column) => column.id === id && column.role !== 'shared',
                  ),
                ),
              )}
            </span>
          </p>
        )}
      </div>
    )
  const active = activeColumns(graph, supportId)
  const numbers = bank.columns.flatMap(({ id }, index) =>
    active.has(id) ? [String(index).padStart(2, '0')] : [],
  )
  return (
    <div className="support-control">
      <label>
        <span>Example support</span>
        <select
          value={supportId ?? bank.defaultSupportId}
          onChange={(event) => selectSupport(event.currentTarget.value)}
        >
          {bank.supports.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <p aria-live="polite">
        <strong>
          {pendingSupport
            ? 'Support pending'
            : `${active.size}/${bank.columns.length} active`}
        </strong>
        {!pendingSupport && <span>{numbers.join(' · ')}</span>}
      </p>
    </div>
  )
}

function CutawayControls({
  weightsOpen,
  onInspectWeights,
  showLauncher,
}: {
  weightsOpen: boolean
  onInspectWeights: () => void
  showLauncher: boolean
}) {
  const focus = useWorkspace((state) => state.microcolumn)
  const node = useWorkspace((state) =>
    state.graph?.nodes.find(({ id }) => id === state.microcolumn?.nodeId),
  )
  const setView = useWorkspace((state) => state.setMicrocolumnView)
  const close = useWorkspace((state) => state.closeMicrocolumn)
  const openId = focus?.nodeId

  useEffect(() => {
    if (!openId) return
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      close()
      const button =
        document.getElementById(`graph-node-${openId}`) ??
        document.getElementById('column-view')
      button?.focus()
    }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [close, openId])

  if (!focus || !node) return null
  return (
    <div className="cutaway-controls">
      <p>{node.label}</p>
      <div className="cutaway-buttons">
        <div className="segmented" role="group" aria-label="Microcolumn view">
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-pressed={focus.detail === 'anatomy'}
            onClick={() => setView('anatomy')}
          >
            Anatomy
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-pressed={focus.detail === 'computation'}
            onClick={() => setView('computation')}
          >
            Computation
          </Button>
        </div>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label="Close microcolumn"
          onClick={() => {
            close()
            const button =
              document.getElementById(`graph-node-${node.id}`) ??
              document.getElementById('column-view')
            button?.focus()
          }}
        >
          <X />
        </Button>
      </div>
      {showLauncher && (
        <Button
          type="button"
          id="inspect-neuron-weights"
          className="cutaway-weight-launch"
          size="sm"
          aria-expanded={weightsOpen}
          aria-controls={weightsOpen ? 'neuron-weight-panel' : undefined}
          onClick={onInspectWeights}
        >
          <Grid3X3 aria-hidden="true" />
          Inspect weights
        </Button>
      )}
    </div>
  )
}

export default function App({ issues }: { issues: GraphIssue[] }) {
  const graph = useWorkspace((state) => state.graph)
  const view = useWorkspace((state) => state.view)
  const selectedNodeId = useWorkspace((state) => state.selectedNodeId)
  const panels = useWorkspace((state) => state.panels)
  const microcolumn = useWorkspace((state) => state.microcolumn)
  const frameView = useWorkspace((state) => state.frameView)
  const { openNetwork, openColumn, setPanelOpen, setWeightTarget } =
    workspaceStore.getState()
  const weightTarget = useWorkspace((state) => state.weightTarget)
  const weightReturnFocus = useRef<string | null>(null)
  const pool =
    view.kind === 'column'
      ? graph?.nodes.find(
          ({ id, type, group }) =>
            id === selectedNodeId && type === 'pool' && group === view.columnId,
        )
      : undefined
  const projections = useMemo(
    () => (graph && pool ? poolProjections(graph, pool) : []),
    [graph, pool],
  )
  const selectedProjection =
    weightTarget?.kind === 'pool' && pool?.id === weightTarget.nodeId
      ? projections.find(({ inputId }) => inputId === weightTarget.inputId)
      : undefined
  const weightNode =
    weightTarget?.kind === 'neuron' &&
    selectedNodeId === weightTarget.nodeId &&
    microcolumn?.nodeId === weightTarget.nodeId &&
    microcolumn.channel !== null &&
    view.kind === 'column'
      ? graph?.nodes.find(({ id }) => id === weightTarget.nodeId)
      : undefined

  function hideInspectorForWeights() {
    const restoreInspector =
      panels.rightOpen && window.matchMedia('(max-width: 1023px)').matches
    if (restoreInspector) setPanelOpen('rightOpen', false)
    return restoreInspector
  }

  function inspectWeights() {
    if (!microcolumn || view.kind !== 'column') return
    const node = graph?.nodes.find(({ id }) => id === microcolumn.nodeId)
    if (!node) return
    const shell = microcolumnShells(node).find(
      ({ id }) => id === microcolumn.shell,
    )
    if (!shell) return
    if (microcolumn.channel === null || selectedNodeId !== node.id) {
      workspaceStore
        .getState()
        .selectSlot(node.id, shell.id, microcolumn.channel ?? shell.start)
    }
    setWeightTarget({
      kind: 'neuron',
      nodeId: microcolumn.nodeId,
      restoreInspector: hideInspectorForWeights(),
    })
  }

  const closeWeights = useCallback(() => {
    weightReturnFocus.current =
      weightTarget?.kind === 'pool'
        ? 'inspect-pool-projections'
        : 'inspect-neuron-weights'
    if (weightTarget?.restoreInspector) {
      weightReturnFocus.current = 'toggle-right-panel'
      const actions = workspaceStore.getState()
      actions.setPanelOpen('leftOpen', false)
      actions.setPanelOpen('rightOpen', true)
    }
    setWeightTarget(null)
  }, [setWeightTarget, weightTarget])

  useEffect(() => {
    const returnId = weightReturnFocus.current
    if (weightTarget || !returnId) return
    // The mobile overlay hides the scene launcher until the closed layout paints.
    const frame = requestAnimationFrame(() => {
      weightReturnFocus.current = null
      const destination =
        document.getElementById(returnId) ??
        document.getElementById('column-view')
      destination?.focus({ preventScroll: true })
      if (document.activeElement !== destination) {
        document.getElementById('column-view')?.focus({ preventScroll: true })
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [weightTarget])
  const columns = graph ? physicalColumns(graph) : []
  const column =
    columns.find(({ id }) => id === selectedNodeId) ??
    (view.kind === 'column'
      ? columns.find(({ id }) => id === view.columnId)
      : undefined) ??
    columns.find(({ role }) => role === 'adaptive') ??
    columns[0]
  const focused =
    view.kind === 'column'
      ? graph?.nodes.find(({ id }) => id === view.columnId)
      : null

  function togglePanel(side: Side) {
    const panel = side === 'left' ? 'leftOpen' : 'rightOpen'
    const open = !panels[panel]
    if (open && window.matchMedia('(max-width: 1023px)').matches) {
      setPanelOpen(side === 'left' ? 'rightOpen' : 'leftOpen', false)
    }
    setPanelOpen(panel, open)
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <div className="brand-icon">
            <Layers3 size={21} strokeWidth={1.65} aria-hidden="true" />
          </div>
          <div>
            <strong>HiBaCaML</strong>
            <span>Architecture Visualizer</span>
          </div>
        </div>
        {graph && (
          <>
            <div
              className="segmented view-control"
              role="group"
              aria-label="Architecture view"
            >
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-pressed={view.kind === 'network'}
                onClick={openNetwork}
              >
                <Boxes />
                Network
              </Button>
              <Button
                type="button"
                id="column-view"
                size="sm"
                variant="ghost"
                aria-pressed={view.kind === 'column'}
                disabled={!column}
                onClick={() => column && openColumn(column.id)}
              >
                <Layers3 />
                Column
              </Button>
            </div>
            <div className="header-actions">
              <TourLaunch />
              <Button
                type="button"
                id="toggle-left-panel"
                size="sm"
                variant="ghost"
                aria-label="Toggle computational graph"
                aria-controls="left-panel"
                aria-expanded={panels.leftOpen}
                onClick={() => togglePanel('left')}
              >
                <PanelLeft />
                <span>Graph</span>
              </Button>
              <Button
                type="button"
                id="toggle-right-panel"
                size="sm"
                variant="ghost"
                aria-label="Toggle inspector"
                aria-controls="right-panel"
                aria-expanded={panels.rightOpen}
                onClick={() => togglePanel('right')}
              >
                <PanelRight />
                <span>Inspector</span>
              </Button>
            </div>
          </>
        )}
      </header>
      {graph ? (
        <>
          <div className="workspace">
            <SidePanel
              side="left"
              open={panels.leftOpen}
              title="Computational graph"
            >
              <Suspense
                fallback={
                  <p className="flow-message" role="status">
                    Loading computational graph…
                  </p>
                }
              >
                <GraphPanel highlightedInputId={selectedProjection?.inputId} />
              </Suspense>
            </SidePanel>
            <main
              className="explorer-frame"
              data-weights={!!(weightNode || selectedProjection) || undefined}
              aria-label="Architecture explorer"
            >
              <div className="scene-frame">
                <div className="scene-heading">
                  <div>
                    <h1>{focused?.label ?? 'Network overview'}</h1>
                    <span className="scene-profile">{graph.label}</span>
                    <CutawayControls
                      weightsOpen={!!weightNode}
                      showLauncher={projections.length === 0}
                      onInspectWeights={
                        weightNode ? closeWeights : inspectWeights
                      }
                    />
                    {pool && projections.length > 0 && (
                      <div className="cutaway-controls">
                        <Button
                          type="button"
                          id="inspect-pool-projections"
                          className="cutaway-weight-launch"
                          size="sm"
                          aria-expanded={!!selectedProjection}
                          aria-controls={
                            selectedProjection ? 'pool-weight-panel' : undefined
                          }
                          onClick={() => {
                            if (selectedProjection) closeWeights()
                            else {
                              setWeightTarget({
                                kind: 'pool',
                                nodeId: pool.id,
                                inputId: projections[0].inputId,
                                restoreInspector: hideInspectorForWeights(),
                              })
                              frameView()
                            }
                          }}
                        >
                          <Grid3X3 aria-hidden="true" />
                          Inspect projections
                        </Button>
                      </div>
                    )}
                  </div>
                  <SupportChooser />
                </div>
                <div className="scene-canvas">
                  <Suspense
                    fallback={
                      <div className="scene-unavailable" role="status">
                        Loading 3D preview…
                      </div>
                    }
                  >
                    <ArchitectureScene
                      graph={graph}
                      highlightedInputId={selectedProjection?.inputId}
                    />
                  </Suspense>
                </div>
                <p className="scene-controls">
                  <CrosshairHint />
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="frame-view"
                  aria-label="Frame view"
                  onClick={frameView}
                >
                  <Scan aria-hidden="true" />
                  <span>Frame view</span>
                </Button>
              </div>
              {weightNode && microcolumn && microcolumn.channel !== null && (
                <Suspense
                  fallback={
                    <div className="weight-panel" role="status">
                      Loading weights…
                    </div>
                  }
                >
                  <WeightPanel
                    key={weightTarget?.tourStopId ?? weightNode.id}
                    node={weightNode}
                    focus={{ ...microcolumn, channel: microcolumn.channel }}
                    onClose={closeWeights}
                  />
                </Suspense>
              )}
              {pool && selectedProjection && (
                <Suspense
                  fallback={
                    <div className="weight-panel" role="status">
                      Loading projections…
                    </div>
                  }
                >
                  <PoolWeightPanel
                    key={weightTarget?.tourStopId ?? pool.id}
                    pool={pool}
                    projections={projections}
                    selectedInput={selectedProjection.inputId}
                    onClose={closeWeights}
                    onProjection={(inputId) => {
                      const current = workspaceStore.getState().weightTarget
                      if (current?.kind === 'pool')
                        setWeightTarget({ ...current, inputId })
                    }}
                  />
                </Suspense>
              )}
            </main>
            <SidePanel side="right" open={panels.rightOpen} title="Inspector">
              <Inspector />
            </SidePanel>
          </div>
          <TourStrip />
          <Timeline />
        </>
      ) : (
        <GraphError issues={issues} />
      )}
    </div>
  )
}

function CrosshairHint() {
  return (
    <>
      <span className="scene-controls-mouse">
        Drag to orbit <span aria-hidden="true">·</span> Scroll to zoom
      </span>
      <span className="scene-controls-touch">
        Drag to orbit <span aria-hidden="true">·</span> Pinch to zoom
      </span>
    </>
  )
}
