import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  buildTrainingRun,
  type TrainingFrame,
} from '../src/data/training/replay.ts'
import { rolloutWinner } from '../src/data/training/teacher.ts'
import { inspectWeights, precisionGate } from '../src/data/weights.ts'
import { loadGraph } from '../src/model/load-graph.ts'
import { microcolumnShells, type ShellId } from '../src/model/microcolumn.ts'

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
const node = (id: string) => graph.nodes.find((entry) => entry.id === id)!

function weights(
  id: string,
  shell: ShellId,
  event?: string,
  family: 'incoming' | 'recurrent' = 'incoming',
) {
  const target = node(id)
  const index = microcolumnShells(target).find(
    (entry) => entry.id === shell,
  )!.start
  const result = inspectWeights(
    target,
    shell,
    index,
    family,
    event ? frame(event) : undefined,
  )
  assert(result)
  return result
}

test('representative weight rows keep incoming, lateral and recurrent families separate', () => {
  const k = weights('col-04/k2', 'tier1')
  assert.equal(k.inputWidth, 'D_col')
  assert.deepEqual(
    [...new Set(k.features.map(({ group }) => group))],
    ['Kernel', 'Tier 1', 'Tier 2', 'Tier 3'],
  )
  assert.equal(k.rows.length, 4)
  assert.equal(k.features.length, k.selected.after.incoming.length)
  assert.equal(weights('col-04/b', 'tier1').inputWidth, 'D_in')
  assert.equal(weights('col-04/l', 'tier1').features.length, 12)
  const recurrent = weights('col-04/k2', 'tier1', undefined, 'recurrent')
  assert.equal(recurrent.inputWidth, 'd_1')
  assert(recurrent.features.every(({ group }) => group === 'Tier 1'))
})

test('only applied optimizer writes change eligible weight vectors', () => {
  const before = weights('col-04/k2', 'tier1', 'epoch-1:adam').selected
  const update = weights('col-04/k2', 'tier1', 'epoch-1:write').selected
  assert.deepEqual(before.before, before.after)
  assert.deepEqual(update.before, before.after)
  assert.notDeepEqual(update.before.incoming, update.after.incoming)
  const inactive = weights('col-02/k2', 'tier1', 'epoch-1:write').selected
  assert.deepEqual(inactive.before, inactive.after)
  assert.deepEqual(
    weights('col-09/k2', 'tier1', 'epoch-3:write').selected.before,
    weights('col-09/k2', 'tier1', 'epoch-3:write').selected.after,
  )
  assert.notDeepEqual(
    weights('col-12/k2', 'tier1', 'epoch-3:write').selected.before.incoming,
    weights('col-12/k2', 'tier1', 'epoch-3:write').selected.after.incoming,
  )
})

test('inhibition, pruning, and exchanges preserve the tensor families specified by the edit', () => {
  const inhibited = weights('col-04/k2', 'tier1', 'inhibit').selected
  assert.deepEqual(inhibited.after.incoming, inhibited.before.incoming)
  assert(
    precisionGate(inhibited.after.logPrecision) <
      precisionGate(inhibited.before.logPrecision),
  )
  const pruned = weights('col-04/k2', 'tier3', 'prune').selected
  assert(pruned.after.incoming.every((weight) => weight === 0))
  assert.equal(pruned.after.bias, 0)
  assert.deepEqual(pruned.after.recurrent, pruned.before.recurrent)
  const promoted = weights('col-04/k2', 'tier2', 'promote')
  assert(promoted.partner)
  assert.deepEqual(
    promoted.selected.after.incoming,
    promoted.partner.before.incoming,
  )
  assert.deepEqual(
    promoted.partner.after.incoming,
    promoted.selected.before.incoming,
  )
  assert.deepEqual(
    promoted.selected.after.recurrent,
    promoted.selected.before.recurrent,
  )
  assert.equal(
    promoted.selected.after.logPrecision,
    promoted.partner.before.logPrecision,
  )
  const rejected = weights('col-04/k2', 'kernel', 'demote-reject').selected
  assert.deepEqual(rejected.after, rejected.before)
})

test('trial and replay values are deterministic and isolated from the live trainer', () => {
  const trial = run.details.get(rolloutWinner.id)!
  const draft = trial.frames.find(({ event }) => event.visual === 'update')!
  const target = node('col-04/k2')
  const index = microcolumnShells(target)[0].start
  const offered = inspectWeights(target, 'kernel', index, 'incoming', draft)!
  assert.notDeepEqual(offered.selected.before, offered.selected.after)
  assert.deepEqual(
    weights(target.id, 'kernel', 'rollout').selected.after,
    offered.selected.before,
  )
  for (const epoch of [2, 3]) {
    const written: TrainingFrame | undefined = run.details
      .get(`live-batch-${epoch}`)!
      .frames.find(({ event }) => event.visual === 'update')
    assert(written)
    const local: ReturnType<typeof inspectWeights> = inspectWeights(
      target,
      'kernel',
      index,
      'incoming',
      written,
    )
    assert(local)
    assert.deepEqual(
      local.selected,
      weights(target.id, 'kernel', `epoch-${epoch}:write`).selected,
    )
  }
})
