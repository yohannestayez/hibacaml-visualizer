import { architectureEdges } from '../../model/dependencies.ts'
import type { Graph } from '../../model/graph-schema.ts'
import type { ShellId } from '../../model/microcolumn.ts'
import {
  compileInference,
  type Inference,
  type Phase,
  type Signal,
  type Tone,
} from '../inference.ts'
import {
  appendPrototypes,
  fitCentroids,
  routeSample,
  type ClusterStep,
  type Point,
  type PrototypeEntry,
} from './router.ts'
import {
  boundaryChoice,
  candidates,
  committedSupport,
  finalSupport,
  reselection,
  rolloutRows,
  rolloutWinner,
  savedSupport,
  type Support,
} from './teacher.ts'

export type Chapter = 'teacher' | 'epochs' | 'acquire' | 'routing'
export const trainingChapters: Readonly<Record<Chapter, string>> = {
  teacher: 'Teacher search',
  epochs: 'Epochs',
  acquire: 'Router acquisition',
  routing: 'Routing preview',
}

export type Edit = {
  kind: 'inhibition' | 'prune' | 'exchange'
  label: string
  nodeId: string
  shell: ShellId
  partner?: ShellId
  fields: readonly string[]
  before: string
  after: string
  scope: string
}

export type WeightChange =
  | { kind: 'update'; step: string; columns: ReadonlySet<string> }
  | { kind: 'shell-edit'; edit: Edit }

export type SceneTarget = { nodeId: string; shell?: ShellId }

type Visual = 'nodes' | 'forward' | 'gradient' | 'update'

type Effect =
  | { kind: 'commit'; support: Support }
  | { kind: 'edit'; edit: Edit }
  | { kind: 'certificate' }
  | { kind: 'freeze'; id: string }
  | { kind: 'prototype'; entry: PrototypeEntry }

export type TrainingEvent = {
  id: string
  chapter: Chapter
  label: string
  caption: string
  seconds: number
  nodes: readonly string[]
  visual?: Visual
  weightStep?: string
  tone?: Tone
  epoch?: number
  batch?: number
  target?: SceneTarget
  detail?: string
  preview?: Support
  edit?: Edit
  cluster?: ClusterStep
  effect?: Effect
}

export type TrainingState = {
  committed: Support | null
  phi: typeof rolloutWinner.phi | null
  edits: readonly Edit[]
  certificateRevision: number
  checkpoint: { id: string; support: Support } | null
  bank: readonly PrototypeEntry[]
  weightChanges: readonly WeightChange[]
}

export type TrainingFrame = {
  event: TrainingEvent
  state: TrainingState
  start: number
  phases: readonly Phase[]
  illustration: Inference
  preview: ReadonlySet<string> | null
  weightChange: WeightChange | null
}

type Track = { frames: TrainingFrame[]; durationMs: number }
export type TrainingRun = Track & {
  details: ReadonlyMap<string, Track>
  router: typeof routerDemo
}

const oldPoints: Point[] = [
  [0.7, 0.9],
  [1, 0.7],
  [0.8, 1.15],
  [1.9, 2.4],
  [2.15, 2.2],
  [2, 2.68],
  [3.5, 1.2],
  [3.6, 1.45],
  [3.35, 1.58],
]
const newPoints: Point[] = [
  [3.7, 3.1],
  [3.98, 3.55],
  [4.12, 3.18],
  [5.35, 4.6],
  [5.65, 4.35],
  [5.8, 4.7],
  [6.6, 2.5],
  [6.85, 2.82],
  [7.1, 2.64],
  [6.5, 2.95],
]
const oldFit = fitCentroids(oldPoints, 3, 6)
const newFit = fitCentroids(newPoints, 3, 95)
const oldEntry: PrototypeEntry = {
  task: 'Task A',
  checkpoint: 'Checkpoint A',
  support: savedSupport,
  centers: oldFit.centers,
}
const newEntry: PrototypeEntry = {
  task: 'Task B',
  checkpoint: 'Checkpoint B',
  support: finalSupport,
  centers: newFit.centers,
}
const routerDemo = {
  fit: newFit,
  decision: routeSample([oldEntry, newEntry], [5.98, 4.51], 0.28),
  oldEntry,
}

const inhibition: Edit = {
  kind: 'inhibition',
  label: 'Same-tier inhibition',
  nodeId: 'col-04/k2',
  shell: 'tier1',
  fields: ['Log precision', 'Sigmoid gate'],
  before: 'Similar responses in two tier-1 neurons.',
  after:
    'The selected neuron has lower log precision and a weaker output gate.',
  scope:
    'One representative neuron. Incoming and recurrent weights stay in place.',
}
const pruning: Edit = {
  kind: 'prune',
  label: 'Outside-in pruning',
  nodeId: 'col-04/k2',
  shell: 'tier3',
  fields: ['Incoming weight column', 'Bias', 'Log precision'],
  before:
    'The outer tier is over its occupancy target. A weak, redundant neuron falls below the pruning quantile.',
  after:
    'Its incoming weights and bias are zeroed. Lower log precision suppresses its output.',
  scope:
    'The neuron’s position and tensor shapes remain. The K recurrent matrix stays in place.',
}
const promotion: Edit = {
  kind: 'exchange',
  label: 'Inward promotion',
  nodeId: 'col-04/k2',
  shell: 'tier2',
  partner: 'tier1',
  fields: ['Incoming weight columns', 'Biases', 'Log precisions'],
  before:
    'The tier-2 neuron’s score exceeds its tier-1 partner by the promotion margin.',
  after: 'Exchange the selected feedforward parameter slices.',
  scope:
    'K recurrent weights, downstream weights, and optimizer moments keep their physical positions.',
}
const demotion: Edit = {
  kind: 'exchange',
  label: 'Audited outward exchange',
  nodeId: 'col-04/k2',
  shell: 'kernel',
  partner: 'tier1',
  fields: ['Incoming weight columns', 'Biases', 'Log precisions'],
  before: 'A specific kernel feature is eligible for an outward trial.',
  after:
    'The accepted kernel/tier-1 pair exchanges feedforward slices on the live trainer.',
  scope:
    'Eligibility proposes an exchange. A separate trial and validation determine acceptance.',
}

function beat(
  id: string,
  chapter: Chapter,
  label: string,
  caption: string,
  nodes: readonly string[],
  config: Partial<TrainingEvent> = {},
): TrainingEvent {
  return { id, chapter, label, caption, nodes, seconds: 2.4, ...config }
}

function editBeat(
  id: string,
  edit: Edit,
  epoch: number,
  batch: number,
  install = true,
) {
  return beat(
    id,
    'epochs',
    edit.label,
    install ? edit.after : edit.before,
    [edit.nodeId],
    {
      edit,
      epoch,
      batch,
      detail: id,
      tone: install ? 'write' : 'control',
      target: edit,
      ...(install ? { effect: { kind: 'edit', edit } as const } : {}),
    },
  )
}

function batchSteps(
  prefix: string,
  chapter: Chapter,
  epoch?: number,
  batch?: number,
): TrainingEvent[] {
  const qualifier = chapter === 'teacher' ? 'Trial copy' : 'Live trainer'
  const e = (
    id: string,
    label: string,
    caption: string,
    visual: Visual,
    nodes: string[] = [],
  ) =>
    beat(
      `${prefix}:${id}`,
      chapter,
      label,
      `${qualifier} · ${caption}`,
      nodes,
      {
        visual,
        weightStep:
          visual === 'update' && chapter === 'epochs'
            ? `epoch-${epoch}:write`
            : undefined,
        epoch,
        batch,
        seconds: 1.5,
        detail:
          chapter === 'epochs'
            ? epoch === 1
              ? 'live-batch'
              : `live-batch-${epoch}`
            : undefined,
      },
    )
  return [
    {
      ...e(
        'forward',
        'Forward pass',
        'Run the forward graph under the selected support.',
        'forward',
      ),
      seconds: 4,
    },
    e(
      'loss',
      'Calculate losses',
      'Compare the prediction and auxiliary heads with targets. Add the composer and hierarchy agreement terms.',
      'nodes',
      ['output', 'hier-mid', 'hier-global'],
    ),
    e(
      'gradient',
      'Backpropagation',
      'Send gradients backward from the losses through their dependencies.',
      'gradient',
    ),
    e(
      'mask',
      'Mask gradients',
      'Zero gradients belonging to outside-support columns.',
      'nodes',
      ['support-mask', 'bank'],
    ),
    e(
      'precision',
      'Precision resistance',
      'Precondition shell gradients before AdamW. Higher learned precision can reduce the gradient entering the optimizer.',
      'nodes',
      ['col-04/k2'],
    ),
    e(
      'adam',
      'AdamW proposal',
      'Combine the gradient with optimizer moments and weight decay to propose a parameter update.',
      'nodes',
      ['bank', 'composer'],
    ),
    e(
      'update-mask',
      'Mask proposed updates',
      'Block proposed writes to outside-support columns, including movement from old momentum or weight decay.',
      'nodes',
      ['support-mask', 'bank'],
    ),
    e(
      'write',
      'Apply parameter update',
      'Apply permitted changes to the current parameter state.',
      'update',
    ),
  ]
}

const epochOne = batchSteps('epoch-1', 'epochs', 1, 1)
const epochTwo = batchSteps('epoch-2', 'epochs', 2, 2)
const epochThree = batchSteps('epoch-3', 'epochs', 3, 1)
const epochs: TrainingEvent[] = [
  beat(
    'epoch-1',
    'epochs',
    'Epoch 1 · Start learning',
    'Train batches under the newly committed support and shell settings. Open a representative batch to follow each update stage.',
    ['bank'],
    { epoch: 1, detail: 'live-batch' },
  ),
  ...epochOne,
  editBeat('inhibit', inhibition, 1, 1),
  beat(
    'cert-1',
    'epochs',
    'Refresh certificates',
    'Summarize internal observations after shell edits. The next operation can read the refreshed state.',
    ['col-04/certificate'],
    { epoch: 1, batch: 1, tone: 'saved', effect: { kind: 'certificate' } },
  ),
  beat(
    'validate-1',
    'epochs',
    'Validate epoch 1',
    'Evaluate the epoch checkpoint under its supplied support.',
    ['output', 'hier-mid'],
    { epoch: 1 },
  ),
  beat(
    'epoch-2',
    'epochs',
    'Epoch 2 · Adapt shells',
    'Continue batch updates. The shell controller checks occupancy and promotion gaps after an update.',
    ['bank'],
    { epoch: 2, detail: 'live-batch-2' },
  ),
  { ...epochTwo.at(-1)!, label: 'Apply epoch 2 parameter update' },
  editBeat('prune', pruning, 2, 2),
  editBeat('promote', promotion, 2, 2),
  beat(
    'cert-2',
    'epochs',
    'Refresh after shell edits',
    'Update certificates after the shell controller runs.',
    ['col-04/certificate'],
    { epoch: 2, batch: 2, tone: 'saved', effect: { kind: 'certificate' } },
  ),
  beat(
    'swap-preview',
    'epochs',
    'Audit a one-column swap',
    'Compare the current support with replacing Column 09 by Column 12 on the audit bundle. Keep the same shell settings.',
    ['teacher', 'bank'],
    { epoch: 2, batch: 2, preview: finalSupport, detail: 'support-audit' },
  ),
  beat(
    'swap-commit',
    'epochs',
    'Commit 09 → 12',
    'The penalized gain clears the margin. Subsequent live batches use Column 12 in place of Column 09.',
    ['support-mask', 'bank', 'col-09', 'col-12'],
    {
      epoch: 2,
      batch: 2,
      tone: 'write',
      effect: { kind: 'commit', support: finalSupport },
      detail: 'support-audit',
    },
  ),
  beat(
    'validate-2',
    'epochs',
    'Validate epoch 2',
    'Evaluate the checkpoint after the support change.',
    ['output'],
    { epoch: 2 },
  ),
  beat(
    'epoch-3',
    'epochs',
    'Epoch 3 · Train with the revised support',
    'The next forward pass uses the revised mask. Column 12 now receives input tokens.',
    [],
    {
      epoch: 3,
      batch: 1,
      visual: 'forward',
      seconds: 4.5,
      detail: 'live-batch-3',
    },
  ),
  { ...epochThree.at(-1)!, label: 'Apply epoch 3 parameter update' },
  editBeat('demote-test', demotion, 3, 2, false),
  beat(
    'demote-reject',
    'epochs',
    'Reject one outward trial',
    'An outward exchange on an audit copy exceeds the old-task tolerance. Its changes stay on the copy.',
    ['teacher', demotion.nodeId],
    {
      epoch: 3,
      batch: 2,
      edit: demotion,
      detail: 'demotion-audit',
      target: demotion,
    },
  ),
  { ...editBeat('demote-commit', demotion, 3, 2), detail: 'demotion-audit' },
  beat(
    'cert-3',
    'epochs',
    'Refresh after the audit',
    'Install the next certificate revision after the accepted shell change.',
    ['col-04/certificate'],
    { epoch: 3, batch: 2, tone: 'saved', effect: { kind: 'certificate' } },
  ),
  beat(
    'validate-3',
    'epochs',
    'Validate epoch 3',
    'Evaluate Task B under the final support before freezing its checkpoint.',
    ['output'],
    { epoch: 3 },
  ),
]

const main: TrainingEvent[] = [
  beat(
    'audit',
    'teacher',
    'Build the audit bundle',
    'Separate current validation, worst-old and mixed-old validation, and the fit batches used on disposable trial copies.',
    ['teacher/audit'],
  ),
  beat(
    'screen',
    'teacher',
    'Screen adaptive combinations',
    'Rank representative nonshared tuples with weighted retention and switching costs, then apply certificate reuse evidence. Old-task terms are shared on the fixed parent.',
    ['teacher/screen', 'bank'],
  ),
  beat(
    'reserve',
    'teacher',
    'Recruit a reserve candidate',
    'High adaptive saturation and weak confidence open the reserve branch in this illustrative search.',
    ['teacher/screen', 'col-17'],
    { preview: committedSupport },
  ),
  beat(
    'shortlist',
    'teacher',
    'Shortlist three supports',
    'Pair these supports with three illustrated shell-controller settings. The shared columns are included in each trial.',
    ['teacher/shortlist', 'bank'],
  ),
  beat(
    'rollout',
    'teacher',
    'Compare nine logical rollout rows',
    'Open a matrix cell to watch fit batches on a disposable trainer. The baseline and demotion-threshold rows share a trajectory and receive separate penalties.',
    ['teacher/rollout', 'bank'],
    {
      seconds: 4.6,
      preview: rolloutWinner.candidate.support,
      detail: rolloutWinner.id,
    },
  ),
  beat(
    'winner',
    'teacher',
    'Pick the provisional winner',
    'Rank post-rollout objectives with shell regularization and the distance penalty on φ. Reserve B with the promotion-margin setting is the illustrative winner.',
    ['teacher/rollout', 'bank'],
    { preview: rolloutWinner.candidate.support, detail: rolloutWinner.id },
  ),
  beat(
    'reselect',
    'teacher',
    'Check local and saved proposals',
    'Re-score the provisional winner, local neighbor, and proposal-bank alternative on the parent. The alternatives fall short of their margins.',
    ['teacher/reselect'],
    { preview: committedSupport },
  ),
  beat(
    'commit',
    'teacher',
    'Commit support and φ',
    'Install the winning support and shell settings on the live trainer. Trial weights stay on the disposable copies.',
    ['teacher/commit', 'support-mask', 'bank'],
    {
      tone: 'write',
      effect: { kind: 'commit', support: boundaryChoice.support },
    },
  ),
  ...epochs.map((event) =>
    event.id === 'demote-test'
      ? {
          ...event,
          label: 'Preview an outward exchange',
          detail: 'demotion-audit',
        }
      : event,
  ),
  beat(
    'freeze',
    'acquire',
    'Freeze the final support',
    'The final nonshared tuple is 04 · 12 · 17. Pair it with Checkpoint B and use that tuple to key the Router entry.',
    ['saved-supports', 'bank'],
    { tone: 'saved', effect: { kind: 'freeze', id: 'Checkpoint B' } },
  ),
  beat(
    'encode',
    'acquire',
    'Gather and encode fit inputs',
    'Use Task B’s fit samples to create routing-space vectors. Teacher validation stays on its separate evidence path.',
    ['image', 'router-image'],
    { cluster: newFit.steps[0] },
  ),
  beat(
    'fit',
    'acquire',
    'Fit prototypes',
    'Seed centers with k-means++, assign each encoded fit sample to its nearest center, then update centers to cluster means.',
    ['prototype-bank'],
    { cluster: newFit.steps[0], detail: 'centroid-fit', seconds: 3.8 },
  ),
  beat(
    'append',
    'acquire',
    'Append Task B’s prototypes',
    'Store the centroids under the final support. The catalogue retains the earlier task’s entry and binds this prefix to Checkpoint B.',
    ['saved-supports', 'prototype-bank'],
    {
      tone: 'write',
      cluster: newFit.steps.at(-1),
      effect: { kind: 'prototype', entry: newEntry },
    },
  ),
  beat(
    'distance',
    'routing',
    'Compare a fresh routing sample',
    'Measure against the fitted bank. The toy lookup allows a bounded shift along one direction for each prototype.',
    ['router', 'prototype-bank'],
    { detail: 'router-lookup' },
  ),
  beat(
    'route',
    'routing',
    'Choose the closest support',
    'Keep the nearest centroid within each support, then compare the distinct support scores. Preview the winner with the shared columns included.',
    ['router', 'support-mask', 'bank'],
    {
      preview: routerDemo.decision.winner?.entry.support,
      detail: 'router-lookup',
      seconds: 3.7,
    },
  ),
]

function apply(state: TrainingState, effect?: Effect): TrainingState {
  switch (effect?.kind) {
    case 'commit':
      return {
        ...state,
        committed: effect.support,
        phi: state.phi ?? rolloutWinner.phi,
      }
    case 'edit':
      return { ...state, edits: [...state.edits, effect.edit] }
    case 'freeze': {
      if (!state.committed)
        throw new Error('A checkpoint needs a committed support')
      return {
        ...state,
        checkpoint: { id: effect.id, support: state.committed },
      }
    }
    case 'certificate':
      return { ...state, certificateRevision: state.certificateRevision + 1 }
    case 'prototype':
      return {
        ...state,
        bank: appendPrototypes(
          state.bank,
          entryForFinalSupport(effect.entry, state),
        ).bank,
      }
    default:
      return state
  }
}

function entryForFinalSupport(
  entry: PrototypeEntry,
  state: TrainingState,
): PrototypeEntry {
  if (!state.checkpoint)
    throw new Error('Prototype acquisition needs a frozen checkpoint')
  return {
    ...entry,
    checkpoint: state.checkpoint.id,
    support: state.checkpoint.support,
  }
}

export function trainingFrameAt(track: Track, position: number) {
  return (
    track.frames.findLast((frame) => position >= frame.start) ?? track.frames[0]
  )
}

export function trainingPhaseAt(frame: TrainingFrame, position: number) {
  return (
    frame.phases.findLast(({ start }) => position >= start) ?? frame.phases[0]
  )
}

export function stepTraining(
  track: Track,
  position: number,
  direction: -1 | 1,
) {
  const frame = trainingFrameAt(track, position)
  if (direction === -1 && position - frame.start > 1e-9) return frame.start
  return track.frames[track.frames.indexOf(frame) + direction]?.start
}

export function trainingDetailAt(
  run: TrainingRun,
  frame: TrainingFrame,
  id?: string,
) {
  const key = id ?? frame.event.detail
  if (!key) return undefined
  if (
    key !== frame.event.detail &&
    !(
      ['shortlist', 'rollout', 'winner'].includes(frame.event.id) &&
      rolloutRows.some((row) => row.id === key)
    )
  )
    return undefined
  return run.details.get(key)
}

export function buildTrainingRun(graph: Graph): TrainingRun | null {
  const bank = graph.columnBank
  if (
    !bank ||
    bank.columns.length !== 20 ||
    bank.nonsharedCount !== savedSupport.length
  )
    return null
  const ids = new Set(graph.nodes.map(({ id }) => id))
  const bankIds = new Set(
    bank.columns.filter(({ role }) => role !== 'shared').map(({ id }) => id),
  )
  if (
    ![
      ...savedSupport,
      ...committedSupport,
      ...finalSupport,
      ...candidates.flatMap(({ support }) => support),
      ...reselection.rows.flatMap(({ support }) => support),
    ].every((id) => bankIds.has(id))
  )
    return null
  if (!main.every((event) => event.nodes.every((id) => ids.has(id))))
    return null
  const active = (support: Support) =>
    new Set([
      ...bank.columns
        .filter(({ role }) => role === 'shared')
        .map(({ id }) => id),
      ...support,
    ])
  const compilations = new Map<string, Inference>()
  const supports = [
    savedSupport,
    committedSupport,
    finalSupport,
    ...candidates.map(({ support }) => support),
  ]
  for (const support of supports) {
    const inference = compileInference(graph, active(support))
    if (!inference) return null
    compilations.set(support.join(','), inference)
  }
  const dependencies = architectureEdges(graph)
  const initial: TrainingState = {
    committed: null,
    phi: null,
    edits: [],
    certificateRevision: 0,
    checkpoint: null,
    bank: [oldEntry],
    weightChanges: [],
  }

  function track(
    events: TrainingEvent[],
    parent: TrainingState,
    branch?: Support,
  ): Track {
    const seconds = events.reduce((sum, event) => sum + event.seconds, 0)
    let elapsed = 0
    let state = parent
    return {
      durationMs: seconds * 1000,
      frames: events.map((event) => {
        const start = elapsed / seconds
        elapsed += event.seconds
        const end = elapsed / seconds
        state = apply(state, event.effect)
        const illustration = compilations.get(
          (branch ?? state.committed ?? savedSupport).join(','),
        )!
        const weightChange: WeightChange | null =
          event.effect?.kind === 'edit'
            ? { kind: 'shell-edit', edit: event.effect.edit }
            : event.visual === 'update'
              ? {
                  kind: 'update',
                  step: event.weightStep ?? event.id,
                  columns: illustration.support,
                }
              : null
        if (weightChange)
          state = {
            ...state,
            weightChanges: [...state.weightChanges, weightChange],
          }
        const preview = event.preview ?? branch
        let phases: Phase[]
        if (event.visual === 'forward') {
          const forward = illustration.phases.filter(
            ({ id }) => id !== 'route' && id !== 'mask',
          )
          phases = forward.map((phase, i) => ({
            ...phase,
            start: start + ((end - start) * i) / forward.length,
            end: start + ((end - start) * (i + 1)) / forward.length,
          }))
        } else {
          const tone = event.tone ?? 'control'
          const nodes = new Map<string, Tone>(
            event.nodes.map((id) => [id, tone]),
          )
          const inputs = new Map<string, Signal>()
          const owner = (id: string) => illustration.columnByNode.get(id)?.id
          const permitted = (id: string) =>
            !owner(id) || illustration.support.has(owner(id)!)
          if (event.visual === 'gradient') {
            for (const edge of dependencies) {
              const trainingInput =
                !edge.from.startsWith('teacher') &&
                ![
                  'router',
                  'router-image',
                  'saved-supports',
                  'prototype-bank',
                ].includes(edge.from)
              if (
                !trainingInput ||
                edge.kind === 'state' ||
                edge.kind === 'control' ||
                !permitted(edge.to)
              )
                continue
              nodes.set(edge.from, 'gradient')
              nodes.set(edge.to, 'gradient')
              inputs.set(edge.id, { tone: 'gradient', window: [0, 1] })
            }
          }
          if (event.visual === 'update') {
            for (const id of illustration.support) nodes.set(id, 'write')
            for (const [id, col] of illustration.columnByNode) {
              if (
                illustration.support.has(col.id) &&
                /\/(b|k1|k2|l|pool|logits)$/.test(id)
              )
                nodes.set(id, 'write')
            }
            nodes.set('composer', 'write')
            nodes.set('attention', 'write')
          }
          if (event.visual === 'nodes' || !event.visual) {
            for (const edge of dependencies) {
              if (
                nodes.has(edge.to) &&
                (nodes.has(edge.from) ||
                  edge.kind === 'control' ||
                  edge.kind === 'state')
              )
                inputs.set(edge.id, { tone, window: [0.1, 0.85] })
            }
          }
          phases = [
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
        return {
          event,
          state,
          start,
          phases,
          illustration,
          preview: preview ? active(preview) : null,
          weightChange,
        }
      }),
    }
  }

  const run = track(main, initial)
  const stateAt = (id: string) =>
    run.frames.find(({ event }) => event.id === id)!.state
  const details = new Map<string, Track>()
  const trajectories = new Map<string, Track>()
  for (const row of rolloutRows) {
    const shared = trajectories.get(row.trajectory)
    if (shared) {
      details.set(row.id, shared)
      continue
    }
    const trial = track(
      [
        beat(
          `${row.id}:clone`,
          'teacher',
          'Fork a disposable trainer',
          'Copy the parent and assign the candidate support. The live bank remains at the checkpoint.',
          ['teacher/rollout'],
        ),
        ...batchSteps(row.id, 'teacher'),
        beat(
          `${row.id}:edit`,
          'teacher',
          'Apply the trial shell editor',
          'Use this row’s shell setting on the copied trainer. This preview illustrates same-tier inhibition.',
          [inhibition.nodeId],
          {
            tone: 'write',
            edit: inhibition,
            target: inhibition,
            effect: { kind: 'edit', edit: inhibition },
          },
        ),
        beat(
          `${row.id}:score`,
          'teacher',
          'Score post-rollout validation',
          'Evaluate current validation and old tasks on their saved supports. Compare this row’s objective, shell penalty and φ penalty.',
          ['teacher/rollout', 'output'],
        ),
      ],
      initial,
      row.candidate.support,
    )
    trajectories.set(row.trajectory, trial)
    details.set(row.id, trial)
  }
  details.set('live-batch', track(epochOne, stateAt('epoch-1')))
  details.set('live-batch-2', track(epochTwo, stateAt('epoch-2')))
  details.set('live-batch-3', track(epochThree, stateAt('epoch-3')))
  details.set(
    'support-audit',
    track(
      main.filter((e) => e.id.startsWith('swap-')),
      stateAt('cert-2'),
    ),
  )
  details.set(
    'demotion-audit',
    track(
      main.filter((e) => e.id.startsWith('demote-')),
      stateAt('epoch-3:write'),
    ),
  )
  details.set(
    'centroid-fit',
    track(
      newFit.steps.map((cluster, index) =>
        beat(
          `cluster-${index}`,
          'acquire',
          cluster.label,
          index === 0
            ? 'Choose representative starting centers using seeded distance-weighted sampling.'
            : 'Use Euclidean distance for assignment and replace each center with the average of its assigned points.',
          ['prototype-bank'],
          { cluster, seconds: 2 },
        ),
      ),
      stateAt('fit'),
    ),
  )
  details.set(
    'router-lookup',
    track(
      main.filter((e) => e.chapter === 'routing'),
      stateAt('append'),
    ),
  )
  for (const event of main) {
    if (event.edit && event.detail === event.id) {
      const before = run.frames[main.indexOf(event) - 1]?.state ?? initial
      details.set(
        event.id,
        track(
          [
            beat(
              `${event.id}:before`,
              'epochs',
              'Before the edit',
              event.edit.before,
              event.nodes,
              { edit: event.edit, target: event.target },
            ),
            beat(
              `${event.id}:after`,
              'epochs',
              'After the edit',
              event.edit.after,
              event.nodes,
              {
                edit: event.edit,
                target: event.target,
                tone: 'write',
                effect: event.effect,
              },
            ),
          ],
          before,
        ),
      )
    }
  }
  return { ...run, details, router: routerDemo }
}
