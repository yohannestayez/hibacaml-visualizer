import type { Dependency } from '../../model/dependencies.ts'
import type { Inference, Phase, Signal, Tone } from '../inference.ts'
import type { TrainingEvent } from './replay.ts'

export type ControlPath =
  | 'teacher'
  | 'router'
  | 'mask'
  | 'screen'
  | 'trial'
  | 'freeze'
  | 'fit'
  | 'lookup'
  | 'refresh'

const saved: Signal = { tone: 'saved', window: [0.05, 0.9] }
const decision: Signal = { tone: 'control', window: [0.04, 0.4] }

function controlSignal(
  path: ControlPath,
  edge: Dependency,
  illustration: Inference,
  nodes: ReadonlyMap<string, Tone>,
): Signal | undefined {
  const { from, to, kind } = edge
  if (path === 'teacher' && from === 'teacher/commit' && to === 'support-mask')
    return decision
  if (path === 'router' && from === 'router' && to === 'support-mask')
    return decision
  if (path === 'teacher' || path === 'router' || path === 'mask') {
    const column = illustration.columnByNode.get(to)
    if (
      from === 'support-mask' &&
      kind === 'control' &&
      column &&
      illustration.support.has(column.id)
    ) {
      return { tone: 'control', window: [path === 'mask' ? 0.05 : 0.43, 0.96] }
    }
    return
  }
  if (path === 'screen' && to === 'teacher/screen')
    return kind === 'state' ? saved : decision
  if (
    path === 'trial' &&
    from === 'teacher/shortlist' &&
    to === 'teacher/rollout'
  )
    return decision
  if (path === 'freeze' && from === 'support-mask' && to === 'saved-supports')
    return saved
  if (path === 'fit' && to === 'prototype-bank' && kind === 'state')
    return saved
  if (path === 'lookup' && to === 'router')
    return from === 'router-image' ? decision : saved
  if (
    path === 'refresh' &&
    kind === 'state' &&
    nodes.has(to) &&
    to.endsWith('/certificate')
  )
    return saved
}

/** The graph records possible dependencies. Each event selects the sources used now. */
export function trainingPhases(
  event: TrainingEvent,
  illustration: Inference,
  dependencies: readonly Dependency[],
  start: number,
  end: number,
): Phase[] {
  if (event.visual === 'forward') {
    const forward = illustration.phases
    return forward.map((phase, i) => ({
      ...phase,
      start: start + ((end - start) * i) / forward.length,
      end: start + ((end - start) * (i + 1)) / forward.length,
    }))
  }

  const tone = event.tone ?? 'control'
  const nodes = new Map<string, Tone>(event.nodes.map((id) => [id, tone]))
  const inputs = new Map<string, Signal>()
  const { support, columnByNode } = illustration
  if (event.visual === 'gradient') {
    for (const edge of dependencies) {
      const owner = columnByNode.get(edge.to)
      if (
        edge.kind === 'state' ||
        edge.kind === 'control' ||
        (owner && !support.has(owner.id))
      )
        continue
      // Stop at the supplied inputs. Saved certificates and the search protocol
      // are outside the differentiable prediction graph.
      if (
        edge.from.startsWith('teacher') ||
        edge.to === 'router' ||
        edge.to === 'router-image' ||
        edge.from.endsWith('/certificate') ||
        edge.from === 'query'
      )
        continue
      nodes.set(edge.from, 'gradient')
      nodes.set(edge.to, 'gradient')
      inputs.set(edge.id, { tone: 'gradient', window: [0, 1] })
    }
  } else if (event.visual === 'update') {
    for (const id of support) nodes.set(id, 'write')
    for (const [id, col] of columnByNode) {
      if (support.has(col.id) && /\/(b|k1|k2|l|pool|logits)$/.test(id))
        nodes.set(id, 'write')
    }
    for (const id of ['composer', 'attention', 'hier-mid', 'hier-global'])
      nodes.set(id, 'write')
  } else {
    for (const edge of dependencies) {
      if (event.controlPath) {
        const signal = controlSignal(
          event.controlPath,
          edge,
          illustration,
          nodes,
        )
        if (signal) {
          inputs.set(edge.id, signal)
          if (!nodes.has(edge.from)) nodes.set(edge.from, signal.tone)
          if (!nodes.has(edge.to)) nodes.set(edge.to, signal.tone)
        }
      } else if (
        edge.kind !== 'control' &&
        edge.kind !== 'state' &&
        event.nodes.includes(edge.from) &&
        event.nodes.includes(edge.to)
      ) {
        inputs.set(edge.id, { tone, window: [0.1, 0.85] })
      }
    }
  }
  return [
    {
      id: 'training',
      label: event.label,
      caption: event.caption,
      start,
      end,
      nodes,
      inputs,
      shapes: [],
      cutaways: event.target
        ? new Map([[event.target.nodeId, tone]])
        : new Map(),
    },
  ]
}
