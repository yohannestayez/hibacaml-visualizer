import {
  lateralBundles,
  shellWindows,
  signalFor,
  strongerTone,
  type Inference,
  type Phase,
  type Signal,
  type Tone,
} from '../data/inference.ts'
import type { Point, SceneLayout, SceneLink } from './elk-layout.ts'
import type { FlowLayout, RoutedWire } from './flow-layout.ts'
import {
  modelKey,
  otherColumnsKey,
  resolveFlowTarget,
  roleKey,
  type FlowProjection,
} from './flow-projection.ts'
import { shellIds } from '../model/microcolumn.ts'

export function projectFlowCues(
  phase: Phase | undefined,
  projection: FlowProjection | undefined,
  complete: boolean,
) {
  const result = new Map<string, Tone>()
  for (const [id, tone] of phase?.nodes ?? []) {
    if (complete && id !== 'output') continue
    const target = resolveFlowTarget(projection, id)
    if (target) result.set(target, strongerTone(result.get(target), tone))
  }
  for (const [id, tone] of phase?.cutaways ?? []) {
    if (projection?.openMicrocolumn !== id) continue
    for (const shell of shellIds) {
      const target = resolveFlowTarget(projection, id, shell)
      if (target) result.set(target, tone)
    }
    for (const item of projection.items) {
      if (item.parent === modelKey(id) && item.kind === 'terminal')
        result.set(item.id, tone)
    }
  }
  return result
}

export function signalForWire(phase: Phase | undefined, wire: RoutedWire) {
  if (wire.cutaway) {
    const { nodeId, section } = wire.cutaway
    const tone =
      wire.kind === 'skip'
        ? signalFor(
            phase,
            wire.origins.map(({ id }) => id),
          )?.tone
        : phase?.cutaways.get(nodeId)
    return tone ? ({ tone, window: shellWindows[section] } as const) : undefined
  }
  return signalFor(
    phase,
    wire.origins.map(({ id }) => id),
  )
}

export function columnLateralRoutes(
  phase: Phase | undefined,
  wires: RoutedWire[],
): RoutedWire[] {
  if (phase?.id !== 'lateral') return wires
  return wires.flatMap((wire) => {
    if (wire.from !== otherColumnsKey) return [wire]
    const offsets = wire.origins.filter(
      ({ id }) => phase.inputs.get(id)?.tone === 'offset',
    )
    if (offsets.length === 0 || offsets.length === wire.origins.length)
      return [wire]
    const inputPaths = wire.origins.filter(
      ({ id }) => phase.inputs.get(id)?.tone === 'data',
    )
    return [
      { ...wire, origins: inputPaths, label: String(inputPaths.length) },
      {
        ...wire,
        id: `${wire.id}:offsets`,
        origins: offsets,
        label: String(offsets.length),
        labelOffset: 15,
        paths: wire.paths.map((path) =>
          path.map(({ x, y }) => ({ x: x + 7, y })),
        ),
      },
    ]
  })
}

export function graphLateralRoutes(
  inference: Inference,
  layout: FlowLayout,
  target?: string | null,
): RoutedWire[] {
  const bank = layout.absolute.get(modelKey('bank'))
  if (!bank || !layout.projection.bankColumns.length) return []
  const bundles = lateralBundles(inference, target)
  // Route around the role frames instead of drawing through column cards.
  return bundles.flatMap((bundle, index) => {
    const from = roleKey(bundle.fromRole)
    const to = bundle.target ? modelKey(bundle.target) : roleKey(bundle.toRole)
    const source = layout.absolute.get(from)
    const destination = layout.absolute.get(to)
    if (!source || !destination) return []
    const dx = destination.x + destination.width
    const start = {
      x: source.x + source.width,
      y: source.y + 11 + ((index * 5) % (source.height - 20)),
    }
    const end = {
      x: dx,
      y: bundle.target
        ? destination.y + 5 + index * 2.5
        : destination.y + 21 + ((index * 5) % (destination.height - 24)),
    }
    const rail = bank.x + bank.width + 8 + index * 6
    return [
      {
        id: bundle.id,
        from,
        to,
        kind: 'lateral',
        origins: bundle.sources.map(({ origin }) => origin),
        label: String(bundle.sources.length),
        paths: [[start, { x: rail, y: start.y }, { x: rail, y: end.y }, end]],
      },
    ]
  })
}

export function sceneLateralRoutes(
  inference: Inference,
  layout: SceneLayout,
  target?: string | null,
): SceneLink[] {
  if (!layout.bank) return []
  const tower = new Map(
    layout.blocks
      .filter(({ kind }) => kind === 'tower')
      .map((block) => [block.node.id, block]),
  )
  function anchor(ids: string[], side: -1 | 1): Point | undefined {
    const blocks = [...new Set(ids)].flatMap((id) => {
      const block = tower.get(id)
      return block ? [block] : []
    })
    if (!blocks.length) return undefined
    const [x, z] = blocks.reduce(
      ([x, z], block) => [x + block.position[0], z + block.position[2]],
      [0, 0],
    )
    return [
      x / blocks.length + side * 0.17,
      blocks[0].size[1] + 0.05,
      z / blocks.length,
    ]
  }
  return lateralBundles(inference, target).flatMap((bundle, index) => {
    const from = anchor(
      bundle.sources.map((source) => source.from.id),
      -1,
    )
    const to = anchor(
      bundle.sources.map((source) => source.to.id),
      1,
    )
    if (!from || !to) return []
    const level = Math.max(from[1], to[1]) + 0.22 + index * 0.055
    return [
      {
        id: bundle.id,
        kind: 'lateral',
        points: [from, [from[0], level, from[2]], [to[0], level, to[2]], to],
        inputIds: bundle.sources.map(({ origin }) => origin.id),
        nodeIds: target ? [target, target] : undefined,
      },
    ]
  })
}

export type SceneSignal = { points: Point[]; signal: Signal }
