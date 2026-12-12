import { palette } from '../scene/materials/palette.ts'
import { inputKey } from '../model/dependencies.ts'
import type { Graph, GraphNode } from '../model/graph-schema.ts'
import { microcolumnKind, microcolumnShells } from '../model/microcolumn.ts'
import type { TrainingFrame } from './training/replay.ts'
import { roundWeight, sampleWeight } from './weights.ts'

export type PoolProjection = {
  inputId: string
  source: GraphNode
  label: string
}

export function poolProjections(
  graph: Graph,
  pool: GraphNode,
): PoolProjection[] {
  if (pool.type !== 'pool' || !pool.group || pool.inputs.length !== 4) return []
  const sources = pool.inputs.flatMap((id, index) => {
    const source = graph.nodes.find((node) => node.id === id)
    if (!source || source.group !== pool.group) return []
    return [
      {
        source,
        inputId: inputKey(pool.id, index),
        kind: microcolumnKind(source.visual),
      },
    ]
  })
  const bridge = sources.find(({ kind }) => kind === 'bridge')
  const kernels = sources.filter(({ kind }) => kind === 'kernel')
  const lateral = sources.find(({ kind }) => kind === 'lateral')
  if (!bridge || kernels.length !== 2 || !lateral) return []
  return [bridge, ...kernels, lateral].map(({ source, inputId }, index) => ({
    source,
    inputId,
    label: ['B', 'K₁', 'K₂', 'L'][index],
  }))
}

export const pooledFeatures = ['A', 'B', 'C', 'D'] as const
export const poolChangeScale = 0.08
export const poolProjectionColor = palette.projection

export function inspectPoolProjection(
  pool: GraphNode,
  projection: PoolProjection,
  frame?: TrainingFrame | null,
) {
  const features = [1, 2].flatMap((token) =>
    microcolumnShells(projection.source).map((shell) => ({
      id: `${token}:${shell.id}`,
      label: `Token ${token} · ${shell.short}`,
      color: shell.color,
    })),
  )
  const key = `${pool.id}:${projection.source.id}`
  let after = pooledFeatures.map((feature) =>
    features.map(({ id }) =>
      roundWeight(0.74 * sampleWeight(`${key}:${feature}:${id}`)),
    ),
  )
  let before: typeof after | undefined
  for (const operation of frame?.state.weightChanges ?? []) {
    if (operation === frame?.weightChange) before = after
    if (
      operation.kind !== 'update' ||
      !pool.group ||
      !operation.columns.has(pool.group)
    )
      continue
    after = after.map((column, index) =>
      column.map((weight, row) =>
        roundWeight(
          weight +
            0.065 *
              sampleWeight(
                `${key}:${pooledFeatures[index]}:${features[row].id}:${operation.step}`,
              ),
        ),
      ),
    )
  }
  const start = before ?? after
  return {
    features,
    columns: pooledFeatures.map((label, index) => ({
      label,
      before: start[index],
      after: after[index],
    })),
    changed: after.some((column, index) =>
      column.some((weight, row) => weight !== start[index][row]),
    ),
  }
}

export function poolEventDescription(
  pool: GraphNode,
  frame?: TrainingFrame | null,
) {
  if (!frame) return 'Starting checkpoint · illustrative coefficients'
  if (frame.weightChange?.kind === 'update') {
    return pool.group && frame.weightChange.columns.has(pool.group)
      ? 'Applied optimizer write for this column'
      : 'Column held fixed by the support mask'
  }
  if (frame.event.edit)
    return 'The shell edit acts upstream. The pool coefficients stay fixed.'
  if (frame.event.id.endsWith(':adam'))
    return 'Optimizer proposal · pool coefficients have yet to be written'
  if (frame.event.effect?.kind === 'commit')
    return 'The support changes eligibility for later writes'
  return 'Pool coefficients held at this event'
}
