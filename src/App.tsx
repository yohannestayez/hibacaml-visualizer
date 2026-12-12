import { AlertCircle, Scan, Orbit, Mouse } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef } from 'react'
import { AppHeader } from '@/components/workspace/AppHeader'
import { PanelShell } from '@/components/workspace/PanelShell'
import { SceneToolbar } from '@/components/workspace/SceneToolbar'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import type { GraphIssue } from '@/model/load-graph'
import { microcolumnShells } from '@/model/microcolumn'
import { Inspector } from '@/panels/Inspector'
import { Timeline } from '@/panels/Timeline'
import { useWorkspace, workspaceStore } from '@/store/use-workspace'
import { poolProjections } from '@/data/pool-weights'
import { TourStrip } from '@/tour/TourControls'

const ArchitectureScene = lazy(() => import('@/scene/ArchitectureScene'))
const GraphPanel = lazy(() => import('@/panels/GraphPanel'))
const WeightPanel = lazy(() => import('@/panels/weights/WeightPanel'))
const PoolWeightPanel = lazy(() => import('@/panels/weights/PoolWeightPanel'))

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

export default function App({ issues }: { issues: GraphIssue[] }) {
  const graph = useWorkspace((state) => state.graph)
  const view = useWorkspace((state) => state.view)
  const selectedNodeId = useWorkspace((state) => state.selectedNodeId)
  const panels = useWorkspace((state) => state.panels)
  const microcolumn = useWorkspace((state) => state.microcolumn)
  const frameView = useWorkspace((state) => state.frameView)
  const { setWeightTarget } = workspaceStore.getState()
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
    })
  }

  const closeWeights = useCallback(() => {
    weightReturnFocus.current =
      weightTarget?.kind === 'pool'
        ? 'inspect-pool-projections'
        : 'inspect-neuron-weights'
    if (
      weightTarget?.restoreInspector &&
      window.matchMedia('(max-width: 1023px)').matches
    ) {
      weightReturnFocus.current = 'toggle-right-panel'
      workspaceStore.getState().setPanelOpen('leftOpen', false)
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
  const focused =
    view.kind === 'column'
      ? graph?.nodes.find(({ id }) => id === view.columnId)
      : null

  return (
    <div className="app-shell">
      <AppHeader />
      {graph ? (
        <>
          <div className="workspace" data-weights={!!weightTarget || undefined}>
            <PanelShell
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
            </PanelShell>
            <main
              className="explorer-frame"
              data-weights={!!(weightNode || selectedProjection) || undefined}
              aria-label="Architecture explorer"
            >
              <div className="scene-frame">
                <SceneToolbar
                  title={focused?.label ?? 'Network overview'}
                  profile={graph.label}
                  neuronOpen={!!weightNode}
                  canProject={!!pool && projections.length > 0}
                  projectionOpen={!!selectedProjection}
                  onInspectWeights={weightNode ? closeWeights : inspectWeights}
                  onProject={() => {
                    if (selectedProjection) closeWeights()
                    else if (pool && projections.length > 0) {
                      setWeightTarget({
                        kind: 'pool',
                        nodeId: pool.id,
                        inputId: projections[0].inputId,
                      })
                      frameView()
                    }
                  }}
                />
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
            <PanelShell side="right" open={panels.rightOpen} title="Inspector">
              <Inspector />
            </PanelShell>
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
        <Orbit aria-hidden="true" /> Drag to orbit <Mouse aria-hidden="true" />{' '}
        Scroll to zoom
      </span>
      <span className="scene-controls-touch">
        Drag to orbit <span aria-hidden="true">·</span> Pinch to zoom
      </span>
    </>
  )
}
