import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { MathInline } from '@/components/math/Math'
import {
  inspectWeights,
  precisionGate,
  weightScale,
  type WeightFamily,
} from '@/data/weights'
import type { GraphNode } from '@/model/graph-schema'
import { microcolumnKind, neuronLabel } from '@/model/microcolumn'
import { shapeMath } from '@/model/notation'
import { useTraining } from '@/store/use-training'
import { workspaceStore } from '@/store/use-workspace'
import type { MicrocolumnFocus } from '@/store/workspace-store'
import {
  Readings,
  Readout,
  WeightFan,
  WeightFrame,
  WeightMatrix,
} from './WeightVisuals'

export default function WeightPanel({
  node,
  focus,
  onClose,
}: {
  node: GraphNode
  focus: MicrocolumnFocus & { channel: number }
  onClose: () => void
}) {
  const { main, detail, at } = useTraining()
  const [family, setFamily] = useState<WeightFamily>('incoming')
  const [showChange, setShowChange] = useState(false)
  const [input, setInput] = useState(0)
  const mode = microcolumnKind(node.visual)
  const activeFamily = mode === 'kernel' ? family : 'incoming'
  const sample = useMemo(
    () => inspectWeights(node, focus.shell, focus.channel, activeFamily, at),
    [node, focus.shell, focus.channel, activeFamily, at],
  )
  if (!sample) return null

  const current = Math.min(input, sample.features.length - 1)
  const selected = {
    row: current,
    column: sample.rows.findIndex(({ channel }) => channel === focus.channel),
  }
  const { before, after } = sample.selected
  const columns = sample.rows.map(({ channel, before, after }, index) => ({
    accessibleLabel: neuronLabel(sample.shell, channel),
    label: sample.shell.dimension
      ? String.fromCharCode(65 + channel - sample.shell.start)
      : String(index + 1),
    before: before[activeFamily],
    after: after[activeFamily],
  }))
  const column = columns[selected.column]
  const trial = detail && main?.event.chapter === 'teacher'
  const changed = column.before.some(
    (value, index) => value !== column.after[index],
  )
  const status = trial
    ? 'Trial copy'
    : detail
      ? 'Event replay'
      : at
        ? 'Live training example'
        : 'Starting checkpoint'
  const partner = sample.partner

  return (
    <WeightFrame
      id="neuron-weight-panel"
      label={`${node.label} · ${sample.shell.label}`}
      title={neuronLabel(sample.shell, focus.channel)}
      onClose={onClose}
      status={status + (at ? ` · ${at.event.label}` : '')}
    >
      {mode === 'kernel' && (
        <div
          className="segmented weights-family"
          role="group"
          aria-label="Weight family"
        >
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-pressed={activeFamily === 'incoming'}
            onClick={() => {
              setFamily('incoming')
              setInput(0)
            }}
          >
            Incoming
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-pressed={activeFamily === 'recurrent'}
            onClick={() => {
              setFamily('recurrent')
              setInput(0)
            }}
          >
            Recurrent
          </Button>
        </div>
      )}
      <p className="weights-context">
        {activeFamily === 'recurrent'
          ? 'Features from this shell’s own latent state.'
          : mode === 'bridge'
            ? 'Representative features of the input token.'
            : mode === 'lateral'
              ? 'Features from the summed lateral input. Local skips are added after projection.'
              : 'Representative features from the previous microcolumn.'}
      </p>
      <div className="weights-visuals">
        <WeightMatrix
          title={
            <>
              Dense matrix{' '}
              <small>
                <MathInline
                  value={shapeMath([
                    sample.inputWidth,
                    sample.shell.dimension ?? 'd_s',
                  ])}
                />
              </small>
            </>
          }
          features={sample.features}
          columns={columns}
          selected={selected}
          focused={selected}
          scale={weightScale}
          showChange={showChange}
          onPreview={({ row }) => setInput(row)}
          onSelect={({ row, column: index }) => {
            setInput(row)
            workspaceStore
              .getState()
              .selectSlot(node.id, sample.shell.id, sample.rows[index].channel)
          }}
        />
        <WeightFan
          title={
            activeFamily === 'recurrent' ? 'Recurrent edges' : 'Incoming edges'
          }
          features={sample.features}
          column={{
            ...column,
            label: neuronLabel(sample.shell, focus.channel),
          }}
          activeRow={current}
          showChange={showChange}
          onMode={setShowChange}
          onPreview={setInput}
        />
      </div>
      <Readout
        title={sample.features[current].label}
        note={
          changed
            ? 'Weights changed at this event'
            : 'No change to this vector at this event'
        }
      >
        <Readings
          label={
            activeFamily === 'incoming' ? 'Incoming weight' : 'Recurrent weight'
          }
          before={column.before[current]}
          after={column.after[current]}
        />
        <Readings label="Bias" before={before.bias} after={after.bias} />
        <Readings
          label="Log precision"
          before={before.logPrecision}
          after={after.logPrecision}
        />
        <Readings
          label="Precision gate"
          before={precisionGate(before.logPrecision)}
          after={precisionGate(after.logPrecision)}
        />
      </Readout>
      {partner && (
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() =>
            workspaceStore
              .getState()
              .selectSlot(node.id, partner.shell.id, partner.channel)
          }
        >
          Inspect exchange partner · {partner.shell.label}
        </Button>
      )}
    </WeightFrame>
  )
}
