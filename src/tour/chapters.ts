import {
  routeSample,
  type Point,
  type PrototypeEntry,
} from '../data/training/router.ts'
import { trainingDetailAt, type TrainingRun } from '../data/training/replay.ts'
import {
  inferenceDurationMs,
  type Inference,
  type PhaseId,
} from '../data/inference.ts'
import { poolProjections } from '../data/pool-weights.ts'
import type { Graph } from '../model/graph-schema.ts'
import { microcolumnKind, microcolumnShells } from '../model/microcolumn.ts'
import type { MathText } from '../model/notation.ts'
import type {
  FocusRequest,
  MicrocolumnFocus,
  View,
  WeightTarget,
} from '../store/workspace-store.ts'
import { inferenceStops, trainingStops } from './content.ts'

export const tourChapters = [
  { id: 'support', title: 'From input to support' },
  { id: 'column', title: 'Inside a column and back to the prediction' },
  { id: 'teacher', title: 'How the teacher chooses a support' },
  { id: 'training', title: 'What changes over three epochs' },
  { id: 'router', title: 'How the Router learns a saved support' },
] as const

export type TourChapterId = (typeof tourChapters)[number]['id']
type CueScene = {
  view: View
  selectedNodeId: string
  focus: FocusRequest
  microcolumn?: MicrocolumnFocus
  weights?: WeightTarget
  inspector?: boolean
}

type Source =
  | { kind: 'inference'; first: PhaseId; last?: PhaseId }
  | { kind: 'training'; first: string; last?: string }
  | {
      kind: 'detail'
      anchor: string
      id: string
      first?: string
      last?: string
    }

type RouterComparison = {
  bank: readonly PrototypeEntry[]
  decision: ReturnType<typeof routeSample>
}

export type CueDefinition = CueScene & { label: string; source: Source }
export type StopDefinition = {
  id: string
  chapter: TourChapterId
  title: string
  caption: string
  watch: string
  details: MathText
  cues: readonly CueDefinition[]
}

export type TourCue = CueScene & {
  label: string
  mode: 'inference' | 'training'
  position: number
  detail?: { id: string; position: number }
  clip: { start: number; end: number; durationMs: number }
}

export type TourStop = Omit<StopDefinition, 'cues'> & {
  cues: readonly TourCue[]
  comparison?: RouterComparison
}

const beforeBoundary = (end: number) => (end === 1 ? 1 : end - 0.000001)

function resolveCue(
  { source, ...scene }: CueDefinition,
  inference: Inference,
  training: TrainingRun | null,
): TourCue | null {
  if (source.kind === 'inference') {
    const first = inference.phases.find(({ id }) => id === source.first)
    const last = inference.phases.find(
      ({ id }) => id === (source.last ?? source.first),
    )
    if (!first || !last || last.end <= first.start) return null
    return {
      ...scene,
      mode: 'inference',
      position: first.start,
      clip: {
        start: first.start,
        end: beforeBoundary(last.end),
        durationMs: inferenceDurationMs,
      },
    }
  }
  if (!training) return null

  const detail = source.kind === 'detail' ? source : undefined
  const anchor =
    detail && training.frames.find(({ event }) => event.id === detail.anchor)
  const track = detail
    ? anchor && trainingDetailAt(training, anchor, detail.id)
    : training
  if (!track?.frames.length) return null
  const { frames } = track
  const first =
    source.first === undefined
      ? 0
      : frames.findIndex(({ event }) => event.id === source.first)
  // Detail cues may play the entire replay; main cues default to a single event.
  const last =
    source.last === undefined
      ? detail
        ? frames.length - 1
        : first
      : frames.findIndex(({ event }) => event.id === source.last)
  if (first < 0 || last < first) return null
  const start = frames[first].start
  return {
    ...scene,
    mode: 'training',
    position: anchor ? anchor.start : start,
    detail: detail && { id: detail.id, position: start },
    clip: {
      start,
      end: beforeBoundary(frames[last + 1]?.start ?? 1),
      durationMs: track.durationMs,
    },
  }
}

function routeComparison(
  graph: Graph,
  inference: Inference,
): RouterComparison | undefined {
  const supports = graph.columnBank?.supports ?? []
  const points: readonly Point[] = [
    [1.25, 1.15],
    [4.55, 4.15],
    [6.6, 2.6],
  ]
  const bank = supports.slice(0, 3).map(({ id, label, nonshared }, index) => {
    const [x, y] = points[index]
    return {
      task: label,
      checkpoint: id,
      support: nonshared,
      centers: [
        [x, y],
        [x + 0.6, y - 0.6],
        [x + 0.4, y + 0.6],
      ] satisfies Point[],
    }
  })
  const selected = bank.find(
    ({ support }) =>
      support.length > 0 && support.every((id) => inference.support.has(id)),
  )
  if (!selected) return undefined
  const [x, y] = selected.centers[0]
  return { bank, decision: routeSample(bank, [x + 0.2, y + 0.13], 0.28) }
}

export function buildTour(
  graph: Graph,
  inference: Inference,
  training: TrainingRun | null = null,
): TourStop[] | null {
  const supported = graph.columnBank?.columns.filter(({ id }) =>
    inference.support.has(id),
  )
  const column =
    supported?.find(({ id }) => id === 'col-04') ??
    supported?.find(({ role }) => role === 'adaptive') ??
    supported?.[0]
  if (!column) return null
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]))
  const name = nodes.get(column.id)?.label ?? column.id
  const k = nodes.get(`${column.id}/k2`)
  const l = nodes.get(`${column.id}/l`)
  const pool = nodes.get(`${column.id}/pool`)
  const kernel = k && microcolumnShells(k)[0]
  const projection =
    pool && poolProjections(graph, pool).find(({ label }) => label === 'K₂')
  if (
    !k ||
    !l ||
    !kernel ||
    !pool ||
    !projection ||
    microcolumnKind(k.visual) !== 'kernel' ||
    microcolumnKind(l.visual) !== 'lateral'
  )
    return null
  const comparison = routeComparison(graph, inference)
  const context = {
    columnId: column.id,
    columnLabel: name,
    columnCount: graph.columnBank?.columns.length ?? 0,
    neuron: kernel.start,
    poolInputId: projection.inputId,
    inference,
  }
  function compile(definitions: readonly StopDefinition[]) {
    const stops: TourStop[] = []
    for (const { cues, ...stop } of definitions) {
      const resolved: TourCue[] = []
      for (const cue of cues) {
        const next = resolveCue(cue, inference, training)
        if (!next || !nodes.has(next.selectedNodeId)) return null
        if (next.focus.kind === 'node' && !nodes.has(next.focus.nodeId))
          return null
        if (
          next.focus.kind === 'frame-nodes' &&
          next.focus.nodeIds.some((id) => !nodes.has(id))
        )
          return null
        if (next.view.kind === 'column' && !nodes.has(next.view.columnId))
          return null
        if (next.microcolumn && !nodes.has(next.microcolumn.nodeId)) return null
        if (next.weights && !nodes.has(next.weights.nodeId)) return null
        resolved.push(next)
      }
      stops.push({
        ...stop,
        cues: resolved,
        comparison: stop.id === 'route-compare' ? comparison : undefined,
      })
    }
    return stops
  }
  const introductory = compile(inferenceStops(context))
  if (!introductory) return null
  const advanced =
    training &&
    compile(trainingStops(context, training.router.fit.steps.length))
  return advanced ? [...introductory, ...advanced] : introductory
}
