import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  inspectPoolProjection,
  poolEventDescription,
  poolProjections,
} from '../src/data/pool-weights.ts'
import {
  buildTrainingRun,
  type TrainingFrame,
} from '../src/data/training/replay.ts'
import { rolloutWinner } from '../src/data/training/teacher.ts'
import { layoutGraph } from '../src/layout/elk-layout.ts'
import { layoutFlow } from '../src/layout/flow-layout.ts'
import { loadGraph } from '../src/model/load-graph.ts'
import type { GraphNode } from '../src/model/graph-schema.ts'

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
const graph = loaded.graph
const run = buildTrainingRun(graph)
assert(run)
const frame = (id: string) => run.frames.find(({ event }) => event.id === id)!
const poolAt = (column: string) =>
  graph.nodes.find(({ id }) => id === `${column}/pool`)!
const matrices = (pool: GraphNode, item?: TrainingFrame) =>
  poolProjections(graph, pool).map((source) =>
    inspectPoolProjection(pool, source, item),
  )

test('the four sampled matrices retain the authored projection references in both layouts', async () => {
  const pool = poolAt('col-04')
  const projections = poolProjections(graph, pool)
  assert.deepEqual(
    projections.map(({ label }) => label),
    ['B', 'K₁', 'K₂', 'L'],
  )
  assert.deepEqual(
    projections.map(({ source }) => source.id),
    pool.inputs,
  )
  assert.deepEqual(
    projections.map(({ inputId }) => inputId),
    pool.inputs.map((_, i) => `input:${pool.id}:${i}`),
  )
  const view = { kind: 'column', columnId: 'col-04' } as const
  const [flow, scene] = await Promise.all([
    layoutFlow(graph, view, {
      bankOpen: true,
      teacherOpen: false,
      training: false,
      microcolumnId: null,
    }),
    layoutGraph(graph, view),
  ])
  for (const { inputId, source } of projections) {
    assert(
      flow.wires.some(({ origins }) =>
        origins.some(({ id, from }) => id === inputId && from === source.id),
      ),
    )
    assert(scene.links.some(({ inputIds }) => inputIds?.includes(inputId)))
  }

  const initial = matrices(pool)
  assert(!initial.some(({ changed }) => changed))
  assert.equal(
    new Set(initial.map(({ columns }) => JSON.stringify(columns))).size,
    4,
  )
  assert.deepEqual(
    initial[0].features.map(({ label }) => label),
    [
      'Token 1 · Kernel',
      'Token 1 · Tier 1',
      'Token 1 · Tier 2',
      'Token 1 · Tier 3',
      'Token 2 · Kernel',
      'Token 2 · Tier 1',
      'Token 2 · Tier 2',
      'Token 2 · Tier 3',
    ],
  )
  assert(
    initial.every(
      ({ columns }) =>
        columns.length === 4 &&
        columns.every(({ after }) => after.length === 8),
    ),
  )
})

test('only optimizer writes for a supported column change the four matrices', () => {
  const pool = poolAt('col-04')
  const proposal = frame('epoch-1:adam')
  assert.deepEqual(matrices(pool, proposal), matrices(pool))
  assert.match(poolEventDescription(pool, proposal), /proposal/)
  const step = frame('epoch-1:write')
  assert(matrices(pool, step).every(({ changed }) => changed))
  assert(!matrices(poolAt('col-02'), step).some(({ changed }) => changed))
  assert.match(poolEventDescription(poolAt('col-02'), step), /held fixed/)
  const swap = frame('swap-commit')
  assert(!matrices(poolAt('col-12'), swap).some(({ changed }) => changed))
  assert(
    !matrices(poolAt('col-09'), frame('epoch-3:write')).some(
      ({ changed }) => changed,
    ),
  )
  assert(
    matrices(poolAt('col-12'), frame('epoch-3:write')).every(
      ({ changed }) => changed,
    ),
  )
})

test('shell edits and trial replays preserve the live pool history', () => {
  const pool = poolAt('col-04')
  for (const id of [
    'inhibit',
    'prune',
    'promote',
    'demote-reject',
    'demote-commit',
  ]) {
    assert(!matrices(pool, frame(id)).some(({ changed }) => changed), id)
  }
  assert.match(poolEventDescription(pool, frame('prune')), /upstream/)
  const trial = run!.details.get(rolloutWinner.id)!
  const trialWrite = trial.frames.find(
    ({ event }) => event.visual === 'update',
  )!
  const live = matrices(pool, frame('rollout'))
  assert(matrices(pool, trialWrite).every(({ changed }) => changed))
  assert.deepEqual(matrices(pool, frame('rollout')), live)
  for (const epoch of [2, 3]) {
    const replay: TrainingFrame = run!.details
      .get(`live-batch-${epoch}`)!
      .frames.find(({ event }) => event.visual === 'update')!
    assert.deepEqual(
      matrices(pool, replay),
      matrices(pool, frame(`epoch-${epoch}:write`)),
    )
  }
})
