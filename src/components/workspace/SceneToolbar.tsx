import { Grid3X3, X } from 'lucide-react'
import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { activeColumns } from '@/model/column-bank'
import { useWorkspace } from '@/store/use-workspace'
import { useInference } from '@/store/use-inference'
import { useTraining } from '@/store/use-training'
import { supportLabel } from '@/data/training/teacher'

function SupportChooser() {
  const { pendingSupport } = useInference()
  const { context } = useTraining()
  const graph = useWorkspace((state) => state.graph)
  const supportId = useWorkspace((state) => state.supportId)
  const selectSupport = useWorkspace((state) => state.selectSupport)
  const bank = graph?.columnBank
  if (!graph || !bank) return null
  if (context) {
    const { at, committed, proposal, scope } = context
    const previewLabel = at.trialSupport
      ? 'Trial preview'
      : at.event.chapter === 'routing'
        ? 'Routing preview'
        : 'Candidate preview'
    return (
      <div className="support-control" data-training>
        <span>
          {scope === 'Event replay' ? 'Replayed support' : 'Training support'}
        </span>
        <p aria-live="polite">
          <strong>{committed ? 'Committed' : 'Task B pending'}</strong>
          <span>
            {committed ? supportLabel(committed) : 'Task A checkpoint'}
          </span>
        </p>
        {proposal && (
          <p>
            <strong>{previewLabel}</strong>
            <span>{supportLabel(proposal)}</span>
          </p>
        )}
      </div>
    )
  }
  const active = activeColumns(graph, supportId)
  const numbers = bank.columns.flatMap(({ id }, index) =>
    active.has(id) ? [String(index).padStart(2, '0')] : [],
  )
  return (
    <div className="support-control">
      <label>
        <span className="sr-only">Example support</span>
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
        {!pendingSupport && (
          <span className="active-columns" aria-label={numbers.join(', ')}>
            {numbers.map((number) => (
              <span key={number}>{number}</span>
            ))}
          </span>
        )}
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

export function SceneToolbar({
  title,
  profile,
  neuronOpen,
  canProject,
  projectionOpen,
  onProject,
  onInspectWeights,
}: {
  title: string
  profile: string
  neuronOpen: boolean
  canProject: boolean
  projectionOpen: boolean
  onProject: () => void
  onInspectWeights: () => void
}) {
  return (
    <div className="scene-heading">
      <div>
        <h1>{title}</h1>
        <span className="scene-profile">{profile}</span>
        <CutawayControls
          weightsOpen={neuronOpen}
          showLauncher={!canProject}
          onInspectWeights={onInspectWeights}
        />
        {canProject && (
          <div className="cutaway-controls">
            <Button
              type="button"
              id="inspect-pool-projections"
              className="cutaway-weight-launch"
              size="sm"
              aria-expanded={projectionOpen}
              aria-controls={projectionOpen ? 'pool-weight-panel' : undefined}
              onClick={onProject}
            >
              <Grid3X3 aria-hidden="true" />
              Inspect projections
            </Button>
          </div>
        )}
      </div>
      <SupportChooser />
    </div>
  )
}
