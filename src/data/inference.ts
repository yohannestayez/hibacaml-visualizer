import { palette } from '../scene/materials/palette.ts'
import { activeColumns } from '../model/column-bank.ts'
import { architectureEdges, type Dependency } from '../model/dependencies.ts'
import type { ColumnEntry, Graph } from '../model/graph-schema.ts'
import type { Axis } from '../model/notation.ts'

export const inferenceDurationMs = 16_000

const phaseStarts = [
  { id: 'image', label: 'Input', start: 0 },
  { id: 'route', label: 'Tokenize and route', start: 0.07 },
  { id: 'mask', label: 'Apply support', start: 0.17 },
  { id: 'bridge', label: 'B', start: 0.25 },
  { id: 'kernel1', label: 'K₁', start: 0.32 },
  { id: 'kernel2', label: 'K₂', start: 0.39 },
  { id: 'lateral', label: 'Lateral sum', start: 0.47 },
  { id: 'refine', label: 'L and local skips', start: 0.58 },
  { id: 'pool', label: 'Pool and gate', start: 0.68 },
  { id: 'readout', label: 'Base scores and correction', start: 0.8 },
  { id: 'output', label: 'Combine scores and softmax', start: 0.92 },
] as const

export type PhaseId = (typeof phaseStarts)[number]['id']
export type Tone =
  'data' | 'control' | 'saved' | 'offset' | 'gradient' | 'write'
export type Window = readonly [start: number, end: number]
export type Signal = { tone: Tone; window: Window }
export type Phase = {
  id: PhaseId | 'training'
  label: string
  caption: string
  shapes: { label: string; axes: readonly Axis[] }[]
  start: number
  end: number
  nodes: ReadonlyMap<string, Tone>
  inputs: ReadonlyMap<string, Signal>
  cutaways: ReadonlyMap<string, Tone>
}

type LateralSource = {
  origin: Dependency
  from: ColumnEntry
  to: ColumnEntry
  tone: 'data' | 'offset'
}

export type Inference = {
  phases: readonly Phase[]
  support: ReadonlySet<string>
  columnByNode: ReadonlyMap<string, ColumnEntry>
  lateral: readonly LateralSource[]
}

const cache = new WeakMap<Graph, Map<string | null, Inference | null>>()
export const toneColors: Record<Tone, string> = {
  data: palette.cyan,
  control: palette.violet,
  saved: palette.saved,
  offset: palette.offset,
  gradient: palette.coral,
  write: palette.amber,
}
const tonePriority: Record<Tone, number> = {
  offset: 0,
  saved: 1,
  control: 2,
  data: 3,
  gradient: 4,
  write: 5,
}

export function strongerTone(current: Tone | undefined, next: Tone) {
  return current === undefined || tonePriority[next] > tonePriority[current]
    ? next
    : current
}

const early: Window = [0.03, 0.46]
const late: Window = [0.49, 0.93]
const transfer: Window = [0.04, 0.91]
export const shellWindows = {
  entrance: [0.28, 0.39],
  branches: [0.39, 0.64],
  join: [0.64, 0.82],
  merge: [0.83, 0.93],
  exit: [0.93, 0.99],
} as const satisfies Record<string, Window>
export type ShellSection = keyof typeof shellWindows

const columnOps = [
  'token-gate',
  'b',
  'k1',
  'k2',
  'lateral-sum',
  'l',
  'pool',
  'feature-gate',
  'logits',
  'logit-gate',
  'certificate',
  'certificate-gate',
] as const
const mainOps = [
  'image',
  'normalize',
  'tokens',
  'router-image',
  'saved-supports',
  'prototype-bank',
  'router',
  'support-mask',
  'base-logits',
  'query',
  'attention',
  'composer',
  'combined-logits',
  'output',
] as const

export function compileInference(
  graph: Graph,
  support: ReadonlySet<string>,
  mode: 'inference' | 'training' = 'inference',
): Inference | null {
  const bank = graph.columnBank
  if (!bank || !bank.columns.length) return null
  const model = new Map(graph.nodes.map((node) => [node.id, node]))
  if (!mainOps.every((id) => model.has(id))) return null
  const columnByNode = new Map<string, ColumnEntry>()
  for (const col of bank.columns) {
    columnByNode.set(col.id, col)
    for (const suffix of columnOps) {
      const id = `${col.id}/${suffix}`
      if (!model.has(id)) return null
      columnByNode.set(id, col)
    }
  }
  const dependencies = architectureEdges(graph)
  const incoming = new Map<string, Dependency[]>()
  const lateral: LateralSource[] = []
  for (const edge of dependencies) {
    if (edge.kind === 'state') continue
    const edges = incoming.get(edge.to) ?? []
    edges.push(edge)
    incoming.set(edge.to, edges)
    if (edge.kind !== 'lateral') continue
    const from = columnByNode.get(edge.from)
    const to = columnByNode.get(edge.to)
    if (from && to)
      lateral.push({
        origin: edge,
        from,
        to,
        tone: support.has(from.id) ? 'data' : 'offset',
      })
  }
  const supportNumbers = bank.columns.flatMap(({ id }, i) =>
    support.has(id) ? [String(i).padStart(2, '0')] : [],
  )
  const sample = bank.columns[0].id
  const descriptionShape = (label: string, id: string) => ({
    label,
    axes: model.get(id)!.outputShape,
  })
  const phases = phaseStarts.map(({ id, label, start }, index): Phase => {
    const nodes = new Map<string, Tone>()
    const inputs = new Map<string, Signal>()
    const cutaways = new Map<string, Tone>()
    let caption = ''
    let shapes: Phase['shapes'] = []
    const mark = (id: string, tone: Tone) =>
      nodes.set(id, strongerTone(nodes.get(id), tone))
    const cue = (
      target: string,
      tone: Tone,
      window: Window = transfer,
      accept: (edge: Dependency) => boolean = () => true,
    ) => {
      mark(target, tone)
      for (const edge of incoming.get(target) ?? []) {
        if (!accept(edge)) continue
        mark(edge.from, tone)
        inputs.set(edge.id, { tone, window })
      }
    }
    const data = (edge: Dependency) => edge.kind !== 'control'
    const maskOnly = (edge: Dependency) => edge.kind === 'control'
    const activeSource = (edge: Dependency) => {
      const owner = columnByNode.get(edge.from)
      return !owner || support.has(owner.id)
    }

    switch (id) {
      case 'image':
        mark('image', 'data')
        caption =
          mode === 'training'
            ? 'A fit sample enters the token encoder under the assigned training support.'
            : 'An input sample enters the token encoder and the support router paths.'
        shapes = [descriptionShape('Input sample', 'image')]
        break
      case 'route':
        cue('normalize', 'data', early)
        cue('tokens', 'data', late)
        if (mode === 'training') {
          caption =
            'Prepare tokens for the support already assigned to this batch.'
          shapes = [descriptionShape('Input tokens', 'tokens')]
          break
        }
        cue('router-image', 'control', early)
        cue('router', 'control', late, (edge) => edge.from === 'router-image')
        cue('router', 'saved', late, (edge) => edge.from !== 'router-image')
        caption =
          'The token encoder builds input features while the support router compares a separate representation with prototypes for saved supports.'
        shapes = [
          descriptionShape('Input tokens', 'tokens'),
          descriptionShape('Selected nonshared columns', 'router'),
        ]
        break
      case 'mask':
        if (mode === 'training') mark('support-mask', 'control')
        else cue('support-mask', 'control', early)
        for (const col of bank.columns) {
          if (mode === 'training' && !support.has(col.id)) continue
          for (const gate of [
            'token-gate',
            'feature-gate',
            'logit-gate',
            'certificate-gate',
          ]) {
            cue(`${col.id}/${gate}`, 'control', late, maskOnly)
          }
        }
        caption =
          mode === 'training'
            ? 'The assigned mask controls the token and readout gates for this batch.'
            : `The example Router choice and the always-active shared columns give support ${supportNumbers.join(' · ')}. The mask controls the token and readout gates.`
        shapes = [descriptionShape('Support mask', 'support-mask')]
        break
      case 'bridge':
      case 'kernel1':
      case 'kernel2': {
        const suffix = id === 'bridge' ? 'b' : id === 'kernel1' ? 'k1' : 'k2'
        for (const col of bank.columns) {
          const target = `${col.id}/${suffix}`
          const tone = support.has(col.id) ? 'data' : 'offset'
          if (id === 'bridge' && tone === 'data')
            cue(`${col.id}/token-gate`, tone, [0.01, 0.13], data)
          else if (id === 'bridge') mark(`${col.id}/token-gate`, 'offset')
          cue(target, tone, id === 'bridge' ? [0.13, 0.28] : [0.02, 0.28], data)
          cutaways.set(target, tone)
        }
        caption =
          id === 'bridge'
            ? 'Supported tokens enter B. Four parallel projections use tanh and sigmoid precision gates before concatenation. Outside the support the token gate supplies zero.'
            : id === 'kernel1'
              ? 'K₁ projects B’s output into the kernel and three tiers in parallel.'
              : 'K₂ projects K₁’s output. Its whole shell vector supplies the messages to other columns.'
        shapes = [descriptionShape(label, `${sample}/${suffix}`)]
        break
      }
      case 'lateral':
        for (const { origin, tone } of lateral) {
          mark(origin.from, tone)
          mark(
            origin.to,
            support.has(columnByNode.get(origin.to)!.id) ? 'data' : 'offset',
          )
          inputs.set(origin.id, { tone, window: transfer })
        }
        caption =
          'Each lateral sum gathers the other columns’ final K outputs. Outside-support sources can contribute input-independent offsets.'
        shapes = [descriptionShape('Lateral sum', `${sample}/lateral-sum`)]
        break
      case 'refine':
        for (const col of bank.columns) {
          const target = `${col.id}/l`
          cue(target, 'data', [0.02, 0.28], (edge) => edge.kind === 'data')
          cue(
            target,
            support.has(col.id) ? 'data' : 'offset',
            [0.48, 0.82],
            (edge) => edge.kind === 'skip',
          )
          cutaways.set(target, 'data')
        }
        caption =
          'L projects the lateral sum across four shells, concatenates them, then adds the local B, K₁ and K₂ skips.'
        shapes = [descriptionShape('L output', `${sample}/l`)]
        break
      case 'pool':
        for (const col of bank.columns) {
          const target = (suffix: string) => `${col.id}/${suffix}`
          const tone = support.has(col.id) ? 'data' : 'offset'
          cue(target('pool'), tone, early)
          cue(target('logits'), tone, [0.46, 0.72])
          cue(target('logit-gate'), tone, [0.72, 0.96], data)
          cue(target('feature-gate'), tone, late, data)
          cue(
            target('certificate-gate'),
            tone === 'data' ? 'saved' : 'offset',
            late,
            data,
          )
        }
        caption =
          'B, K₁, K₂ and L feed the feature pool. The feature and class-score gates block direct readout from columns outside the support. The certificate gate reads saved fields.'
        shapes = [
          descriptionShape('Features', `${sample}/pool`),
          descriptionShape('Class scores', `${sample}/logit-gate`),
        ]
        break
      case 'readout':
        if (mode === 'training') {
          cue('active-features', 'data', early, activeSource)
          cue('hier-mid', 'data', late)
          cue('hier-global', 'data', late)
        }
        cue('base-logits', 'data', early, activeSource)
        cue(
          'attention',
          'data',
          early,
          (edge) => activeSource(edge) && edge.from.endsWith('/feature-gate'),
        )
        cue(
          'attention',
          'saved',
          early,
          (edge) =>
            activeSource(edge) &&
            (edge.from === 'query' || edge.from.endsWith('/certificate-gate')),
        )
        cue('composer', 'data', late, activeSource)
        caption =
          mode === 'training'
            ? 'Both auxiliary heads read the same mean of the active features in parallel with the main readout.'
            : 'The base readout averages masked class scores. The composer uses gated features, saved certificates, and any supplied context to build a correction.'
        shapes = [descriptionShape('Base / correction', 'composer')]
        break
      case 'output':
        cue('combined-logits', 'data', early)
        cue('output', 'data', late)
        caption =
          'Combine the base scores with the scaled composer correction, then apply softmax for a probability per class.'
        shapes = [descriptionShape('Probabilities', 'output')]
        break
    }
    return {
      id,
      label: mode === 'training' && id === 'route' ? 'Prepare tokens' : label,
      caption,
      shapes,
      start,
      end: phaseStarts[index + 1]?.start ?? 1,
      nodes,
      inputs,
      cutaways,
    }
  })
  return { phases, support, columnByNode, lateral }
}

export function buildInference(graph: Graph, supportId: string | null) {
  let bySupport = cache.get(graph)
  if (!bySupport) {
    bySupport = new Map()
    cache.set(graph, bySupport)
  }
  if (!bySupport.has(supportId))
    bySupport.set(
      supportId,
      compileInference(graph, activeColumns(graph, supportId)),
    )
  return bySupport.get(supportId) ?? null
}

export function phaseAt(inference: Inference, position: number) {
  return (
    inference.phases.findLast(({ start }) => position >= start) ??
    inference.phases[0]
  )
}

export function stepInference(
  inference: Inference,
  position: number,
  direction: -1 | 1,
) {
  const current = phaseAt(inference, position)
  if (direction === -1 && position - current.start > 1e-9) return current.start
  return inference.phases[inference.phases.indexOf(current) + direction]?.start
}

export function signalFor(phase: Phase | undefined, keys: Iterable<string>) {
  let found: Signal | undefined
  for (const key of keys) {
    const candidate = phase?.inputs.get(key)
    if (
      candidate &&
      (!found || tonePriority[candidate.tone] > tonePriority[found.tone])
    )
      found = candidate
  }
  return found
}

export function signalProgress(phase: Phase, signal: Signal, position: number) {
  if (position < phase.start || position >= phase.end) return undefined
  const local = (position - phase.start) / (phase.end - phase.start)
  const [from, to] = signal.window
  if (local < from || local > to) return undefined
  const progress = (local - from) / (to - from)
  return signal.tone === 'gradient' ? 1 - progress : progress
}

export function lateralCounts(inference: Inference, target?: string | null) {
  let data = 0
  let offset = 0
  for (const edge of inference.lateral) {
    if (target ? edge.to.id !== target : !inference.support.has(edge.to.id))
      continue
    if (edge.tone === 'data') data++
    else offset++
  }
  return { data, offset }
}

export function lateralBreakdown(inference: Inference, target?: string | null) {
  const counts = lateralCounts(inference, target)
  return `${counts.data} input-driven · ${counts.offset} possible offsets`
}

export function lateralBundles(inference: Inference, target?: string | null) {
  const bundles = new Map<
    string,
    {
      id: string
      fromRole: ColumnEntry['role']
      toRole: ColumnEntry['role']
      target?: string | null
      tone: LateralSource['tone']
      sources: LateralSource[]
    }
  >()
  for (const source of inference.lateral) {
    const { from, to, tone } = source
    if (target ? to.id !== target : !inference.support.has(to.id)) continue
    const id = `playback-lateral:${from.role}:${target ?? to.role}:${tone}`
    let bundle = bundles.get(id)
    if (!bundle) {
      bundle = {
        id,
        fromRole: from.role,
        toRole: to.role,
        target,
        tone,
        sources: [],
      }
      bundles.set(id, bundle)
    }
    bundle.sources.push(source)
  }
  return [...bundles.values()]
}
