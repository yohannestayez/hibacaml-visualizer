import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { signalProgress } from '../src/data/inference.ts'
import {
  buildTrainingRun,
  trainingFrameAt,
  trainingPhaseAt,
} from '../src/data/training/replay.ts'
import {
  appendPrototypes,
  fitCentroids,
  routeSample,
} from '../src/data/training/router.ts'
import {
  boundaryScore,
  candidates,
  committedSupport,
  finalSupport,
  rolloutRows,
  rolloutScore,
  rolloutWinner,
  savedSupport,
  selectBoundarySource,
} from '../src/data/training/teacher.ts'
import { loadGraph } from '../src/model/load-graph.ts'
import { connectPlayback } from '../src/store/playback-driver.ts'
import { createWorkspaceStore } from '../src/store/workspace-store.ts'

const loaded = loadGraph(
  readFileSync(
    new URL(
      '../src/model/fixtures/hibacaml-architecture.json',
      import.meta.url,
    ),
    'utf8',
  ),
)
assert(loaded.ok)
const { graph } = loaded
const run = buildTrainingRun(graph)
assert(run)
function frame(id: string) {
  const found = run!.frames.find(({ event }) => event.id === id)
  assert(found, id)
  return found
}

test('teacher scoring separates static evidence, physical trajectories, and parent reselection', () => {
  assert.equal(rolloutRows.length, 9)
  assert.equal(new Set(rolloutRows.map(({ trajectory }) => trajectory)).size, 6)
  assert.equal(
    new Set(candidates.map(({ objective }) => objective.worstOld)).size,
    1,
  )
  assert.equal(rolloutWinner.id, 'reserve:promotion')
  assert.deepEqual(rolloutWinner.candidate.support, committedSupport)
  for (const row of rolloutRows)
    assert.equal(
      row.score,
      rolloutScore(row.objective, row.shellPenalty, row.phiPenalty),
    )
  for (const row of candidates)
    assert.equal(row.rankEnergy, boundaryScore(row.objective) - row.reuse)
  assert.equal(selectBoundarySource(0.73, 0.71, 0.705, 0.03), 0)
  assert.equal(selectBoundarySource(0.73, 0.67, 0.705, 0.03), 1)
  assert.equal(selectBoundarySource(0.73, 0.71, 0.63, 0.03), 2)
  assert.strictEqual(
    run.details.get('reserve:base'),
    run.details.get('reserve:demotion'),
  )
})

test('trial previews stay isolated and an in-task swap feeds subsequent writes and the frozen checkpoint', () => {
  const draft = frame('rollout')
  const trial = run.details.get(rolloutWinner.id)
  assert(trial)
  assert.equal(draft.state.committed, null)
  assert.equal(draft.state.edits.length, 0)
  assert(
    !draft.illustration.support.has('col-17') && draft.preview?.has('col-17'),
  )
  assert.equal(trainingFrameAt(trial, 1).state.edits.length, 1)
  assert.equal(draft.state.edits.length, 0)
  assert.deepEqual(frame('commit').state.committed, committedSupport)
  assert.deepEqual(frame('swap-preview').state.committed, committedSupport)
  assert.deepEqual(frame('swap-commit').state.committed, finalSupport)
  assert(
    frame('epoch-3').illustration.support.has('col-12') &&
      !frame('epoch-3').illustration.support.has('col-09'),
  )
  assert.equal(frame('demote-reject').state.edits.length, 3)
  assert.equal(frame('demote-commit').state.edits.length, 4)
  assert.deepEqual(frame('freeze').state.checkpoint, {
    id: 'Checkpoint B',
    support: finalSupport,
  })
  assert.deepEqual(
    frame('append').state.bank.map(({ support }) => support),
    [savedSupport, finalSupport],
  )
  assert.equal(frame('append').state.bank[1].checkpoint, 'Checkpoint B')
})

test('batch cues distinguish forward, backward, and actual writes', () => {
  const gradient = frame('epoch-1:gradient')
  const phase = trainingPhaseAt(gradient, gradient.start)
  const signal = [...phase.inputs.values()][0]
  assert.equal(signal.tone, 'gradient')
  assert.equal(signalProgress(phase, signal, phase.start), 1)
  const write = frame('epoch-1:write')
  const nodes = trainingPhaseAt(write, write.start).nodes
  assert.equal(nodes.get('col-17/k2'), 'write')
  assert.equal(nodes.has('col-02/k2'), false)
  assert.deepEqual(frame('prune').event.edit?.fields, [
    'Incoming weight column',
    'Bias',
    'Log precision',
  ])
})

test('centroid updates are deterministic means and lookup ranks individual supports', () => {
  const points = [
    [0, 0],
    [0, 2],
    [8, 8],
    [8, 10],
  ] as const
  const model = fitCentroids(points, 2, 14)
  assert.deepEqual(model, fitCentroids(points, 2, 14))
  assert.deepEqual(
    [...model.centers].sort((a, b) => a[0] - b[0]),
    [
      [0, 1],
      [8, 9],
    ],
  )
  for (let i = 0; i < model.steps.length - 1; i++) {
    const step = model.steps[i]
    const next = model.steps[i + 1]
    if (!next.label.startsWith('Average')) continue
    for (let k = 0; k < next.centers.length; k++) {
      const members = points.filter((_, j) => step.assignments[j] === k)
      assert.deepEqual(next.centers[k], [
        members.reduce((sum, p) => sum + p[0], 0) / members.length,
        members.reduce((sum, p) => sum + p[1], 0) / members.length,
      ])
    }
  }
  const bank = frame('append').state.bank
  const duplicate = appendPrototypes(bank, {
    ...bank[1],
    support: [...bank[1].support].reverse(),
  })
  assert.strictEqual(duplicate.bank, bank)
  assert.strictEqual(duplicate.existing, bank[1])
  assert.deepEqual(run!.router.decision.winner?.entry.support, finalSupport)
  assert.equal(run!.router.decision.ranking.length, 2)
  const tied = routeSample(
    [
      { ...bank[1], centers: [[0, 0]] },
      { ...bank[0], centers: [[0, 0]] },
    ],
    [0, 0],
    0,
  )
  assert.deepEqual(tied.winner?.entry.support, savedSupport)
  assert.equal(tied.margin, 0)
})

test('detail uses the shared ticker, freezes the main cursor and preserves inference state', () => {
  const store = createWorkspaceStore()
  const actions = store.getState()
  actions.setGraph(graph)
  actions.setMode('training')
  actions.seek(frame('rollout').start)
  const cursor = store.getState().timeline.position
  actions.openTrainingDetail(rolloutWinner.id)
  const listeners = new Set<(time: number, delta: number) => void>()
  const unsubscribe = connectPlayback(store, {
    add: (tick) => listeners.add(tick),
    remove: (tick) => listeners.delete(tick),
  })
  actions.playTrainingDetail()
  assert.equal(listeners.size, 1)
  for (const tick of listeners) tick(0, 60000)
  assert.equal(listeners.size, 0)
  assert.equal(store.getState().trainingDetail?.position, 1)
  assert.equal(store.getState().timeline.position, cursor)
  actions.closeTrainingDetail()
  assert.equal(store.getState().timeline.position, cursor)
  assert.equal(store.getState().timeline.isPlaying, false)
  actions.setMode('inference')
  assert.equal(store.getState().supportId, graph.columnBank?.defaultSupportId)
  unsubscribe()
})
