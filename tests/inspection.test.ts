import assert from 'node:assert/strict'
import { test } from 'node:test'
import { makeSplitMnistGraph } from '../scripts/generate-split-mnist.ts'
import {
  documentedParameterCount,
  shellTensors,
  tensorCount,
} from '../src/model/inspection.ts'
import { shouldPickSlots } from '../src/scene/slot-detail.ts'
import { createWorkspaceStore } from '../src/store/workspace-store.ts'

const graph = makeSplitMnistGraph()
const node = (id: string) => {
  const entry = graph.nodes.find((entry) => entry.id === id)
  assert(entry)
  return entry
}

test('documented parameter counts distinguish zero, unknown, and complete column totals', () => {
  for (const [id, count] of [
    ['col-00/b', 20488],
    ['col-00/k1', 908],
    ['col-00/k2', 908],
    ['col-00/l', 728],
    ['col-00/pool', 6720],
    ['col-00/logits', 650],
    ['col-00/token-gate', 0],
    ['col-00', 30402],
    ['attention', undefined],
    ['bank', 608040],
    ['teacher', undefined],
  ] as const) {
    assert.equal(documentedParameterCount(graph, node(id)), count, id)
  }
})

test('shell matrices and per-slot tensor slices account for K recurrence and L projection', () => {
  const k = node('col-00/k2')
  const tier = shellTensors(k, 'tier2', null)
  const unit = shellTensors(k, 'tier2', 12)
  const l = shellTensors(node('col-00/l'), 'tier2', null)
  assert(tier && unit && l)
  assert.deepEqual(
    tier.map(({ shape }) => shape),
    [[26, 6], [6], [6], [6, 6]],
  )
  assert.deepEqual(
    unit.map(({ shape }) => shape),
    [[26], [], [], [6]],
  )
  assert.equal(tensorCount(tier), 204)
  assert.equal(tensorCount(unit), 34)
  assert.equal(tensorCount(l), 168)
})

test('the slot detail threshold is hysteretic', () => {
  assert.equal(shouldPickSlots(false, 179), false)
  assert.equal(shouldPickSlots(false, 180), true)
  assert.equal(shouldPickSlots(true, 150), true)
  assert.equal(shouldPickSlots(true, 149), false)
})

test('late hover exits never clear another target or trigger focus', () => {
  const store = createWorkspaceStore()
  store.getState().setGraph(graph)
  const first = { nodeId: 'col-00' }
  const next = { nodeId: 'col-02' }
  store.getState().previewTarget(first)
  store.getState().previewTarget(next)
  store.getState().clearPreview(first)
  assert.deepEqual(store.getState().hoveredTarget, next)
  assert.equal(store.getState().focusRequest, null)
  store.getState().clearPreview(next)
  assert.equal(store.getState().hoveredTarget, null)
})

test('node focus changes coexist with an open cutaway and cancel on navigation', () => {
  const store = createWorkspaceStore()
  store.getState().setGraph(graph)
  store.getState().openColumn('col-02')
  store.getState().toggleMicrocolumn('col-02/k2')
  const request = store.getState().focusRequest
  assert.deepEqual(request, { kind: 'node', nodeId: 'col-02/k2' })
  store.getState().selectSlot('col-02/k2', 'tier2', 18)
  assert.equal(store.getState().microcolumn?.channel, null)
  store.getState().selectSlot('col-02/k2', 'tier2', 16)
  assert.equal(store.getState().microcolumn?.channel, 16)
  assert.strictEqual(store.getState().focusRequest, request)
  store.getState().selectNode('col-02/pool')
  assert.equal(store.getState().selectedNodeId, 'col-02/pool')
  assert.equal(store.getState().microcolumn?.nodeId, 'col-02/k2')
  assert.deepEqual(store.getState().focusRequest, {
    kind: 'node',
    nodeId: 'col-02/pool',
  })
  store.getState().selectShell('col-02/k2', 'tier3')
  assert.equal(store.getState().microcolumn?.channel, null)
  store.getState().frameView()
  assert.deepEqual(store.getState().focusRequest, { kind: 'frame' })
  store.getState().openNetwork()
  assert.equal(store.getState().focusRequest, null)
  assert.equal(store.getState().microcolumn, null)
})
