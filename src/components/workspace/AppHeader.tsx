import { Boxes, Layers3, PanelLeft, PanelRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { physicalColumns } from '@/model/column-bank'
import { useWorkspace, workspaceStore } from '@/store/use-workspace'
import { TourLaunch } from '@/tour/TourControls'
import { Brand } from './Brand'
import type { Side } from './PanelShell'

export function AppHeader() {
  const graph = useWorkspace((state) => state.graph)
  const view = useWorkspace((state) => state.view)
  const selectedNodeId = useWorkspace((state) => state.selectedNodeId)
  const panels = useWorkspace((state) => state.panels)
  const { openNetwork, openColumn, setPanelOpen } = workspaceStore.getState()
  const columns = graph ? physicalColumns(graph) : []
  const column =
    columns.find(({ id }) => id === selectedNodeId) ??
    (view.kind === 'column'
      ? columns.find(({ id }) => id === view.columnId)
      : undefined) ??
    columns.find(({ role }) => role === 'adaptive') ??
    columns[0]
  function togglePanel(side: Side) {
    const panel = side === 'left' ? 'leftOpen' : 'rightOpen'
    const open = !panels[panel]
    if (open && window.matchMedia('(max-width: 1023px)').matches) {
      setPanelOpen(side === 'left' ? 'rightOpen' : 'leftOpen', false)
    }
    setPanelOpen(panel, open)
  }

  return (
    <header className="app-header">
      <Brand />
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
              title="Computational graph"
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
              title="Inspector"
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
  )
}
