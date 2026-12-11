import { useMemo, useState } from 'react'
import { MathInline } from '@/components/math/Math'
import {
  inspectPoolProjection,
  poolChangeScale,
  poolEventDescription,
  type PoolProjection,
} from '@/data/pool-weights'
import { weightScale } from '@/data/weights'
import type { GraphNode } from '@/model/graph-schema'
import { shapeMath } from '@/model/notation'
import { useTraining } from '@/store/use-training'
import { cellStyle, weightDelta } from './weight-colors'
import {
  Readings,
  Readout,
  WeightFan,
  WeightFrame,
  WeightMatrix,
  type Cell,
} from './WeightVisuals'

export default function PoolWeightPanel({
  pool,
  projections,
  selectedInput,
  onProjection,
  onClose,
}: {
  pool: GraphNode
  projections: readonly PoolProjection[]
  selectedInput: string
  onProjection: (inputId: string) => void
  onClose: () => void
}) {
  const { main, detail, at } = useTraining()
  const [showChange, setShowChange] = useState(false)
  const [pinned, setPinned] = useState<Cell>({ row: 0, column: 0 })
  const [preview, setPreview] = useState<Cell | null>(null)
  const scale = showChange ? poolChangeScale : weightScale
  const matrices = useMemo(
    () =>
      projections.map((projection) => ({
        projection,
        ...inspectPoolProjection(pool, projection, at),
      })),
    [pool, projections, at],
  )
  const matrix = matrices.find(
    ({ projection }) => projection.inputId === selectedInput,
  )
  if (!matrix) return null

  const focused = preview ?? pinned
  const column = matrix.columns[focused.column]
  const feature = matrix.features[focused.row]
  const status =
    detail && main?.event.chapter === 'teacher'
      ? 'Trial copy'
      : detail
        ? 'Event replay'
        : at
          ? 'Live training example'
          : 'Starting checkpoint'

  return (
    <WeightFrame
      id="pool-weight-panel"
      label={pool.label}
      title="Feature-pool projections"
      status={status + (at ? ` · ${at.event.label}` : '')}
      onClose={onClose}
    >
      <p>
        The pool flattens each source by token and channel, projects it
        separately, and sums the results with a shared bias before applying
        tanh.
      </p>
      <div
        className="pool-projections"
        role="group"
        aria-label="Feature pool projections"
      >
        {matrices.map(({ projection, features, columns, changed }) => (
          <button
            key={projection.inputId}
            type="button"
            aria-pressed={projection.inputId === selectedInput}
            aria-label={`${projection.label} projection`}
            onClick={() => {
              setPreview(null)
              onProjection(projection.inputId)
            }}
          >
            <span className="pool-projection-label">
              {projection.label} → Pool
            </span>
            <span className="pool-mini-matrix" aria-hidden="true">
              {features.flatMap((source, index) =>
                columns.map(({ label, before, after }) => (
                  <i
                    key={`${source.id}:${label}`}
                    style={cellStyle(
                      showChange
                        ? weightDelta(before[index], after[index])
                        : after[index],
                      scale,
                    )}
                  />
                )),
              )}
            </span>
            <small>{changed ? 'Updated' : 'Unchanged'}</small>
          </button>
        ))}
      </div>
      <p className="pool-event-note">{poolEventDescription(pool, at)}</p>
      <p className="weights-context">
        Rows sample token positions and shell channels. Columns sample pooled
        output features.
      </p>
      <div className="weights-visuals">
        <WeightMatrix
          title={
            <>
              {matrix.projection.label} projection{' '}
              <small>
                <MathInline value={shapeMath([['T', 'D_col'], 'D_feat'])} />
              </small>
            </>
          }
          features={matrix.features}
          columns={matrix.columns.map((entry) => ({
            ...entry,
            accessibleLabel: `pooled feature ${entry.label}`,
          }))}
          selected={pinned}
          focused={focused}
          showChange={showChange}
          scale={scale}
          onPreview={setPreview}
          onClear={() => setPreview(null)}
          onSelect={(cell) => {
            setPinned(cell)
            setPreview(null)
          }}
        />
        <WeightFan
          title={`Pooled feature ${column.label}`}
          features={matrix.features}
          column={{ ...column, label: `pooled feature ${column.label}` }}
          activeRow={focused.row}
          showChange={showChange}
          onMode={setShowChange}
          onPreview={(row) => setPreview({ row, column: pinned.column })}
          onClear={() => setPreview(null)}
          scale={scale}
        />
      </div>
      <Readout
        title={`${feature.label} → Pooled feature ${column.label}`}
        note={
          preview
            ? 'Preview · select a cell to keep it'
            : 'Selected coefficient'
        }
      >
        <Readings
          label="Projection weight"
          before={column.before[focused.row]}
          after={column.after[focused.row]}
        />
      </Readout>
      <p className="pool-scale">
        Fixed {showChange ? 'change' : 'weight'} scale{' '}
        <MathInline value={{ tex: `\\pm ${scale}`, text: `±${scale}` }} />
      </p>
    </WeightFrame>
  )
}
