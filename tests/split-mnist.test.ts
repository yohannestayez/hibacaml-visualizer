import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { makeSplitMnistGraph } from '../scripts/generate-split-mnist.ts'
import { layoutGraph } from '../src/layout/elk-layout.ts'
import { activeColumns } from '../src/model/column-bank.ts'
import { loadGraph } from '../src/model/load-graph.ts'
import { createWorkspaceStore } from '../src/store/workspace-store.ts'

const source = readFileSync(
  new URL('../src/model/fixtures/split-mnist-class-il.json', import.meta.url),
  'utf8',
)
const loaded = loadGraph(source)
assert(loaded.ok)
const { graph } = loaded
const nodes = new Map(graph.nodes.map((node) => [node.id, node]))

test('the checked-in full graph matches its authoring template', () => {
  assert.deepEqual(graph, makeSplitMnistGraph())
})

test('the physical bank and per-column inputs match the documented architecture', () => {
  const columns = graph.columnBank?.columns
  assert(columns)
  assert.equal(columns.length, 20)
  assert.deepEqual(
    ['shared', 'adaptive', 'reserve'].map(
      (role) => columns.filter((column) => column.role === role).length,
    ),
    [2, 15, 3],
  )
  for (const { id } of columns) {
    const children = graph.nodes.filter((node) => node.group === id)
    const microcolumns = children.filter((node) =>
      ['bridge', 'kernel', 'lateral'].includes(node.type),
    )
    assert.deepEqual(
      microcolumns.map(({ id }) => id.split('/')[1]),
      ['b', 'k1', 'k2', 'l'],
    )
    assert(
      microcolumns.every(
        ({ outputShape, params }) =>
          outputShape[2] === 26 &&
          params.kernelWidth === 8 &&
          Array.isArray(params.tierWidths) &&
          params.tierWidths.join(',') === '4,6,8',
      ),
    )
    const otherK = nodes.get(`${id}/lateral-sum`)
    assert(otherK)
    assert.deepEqual(
      otherK.inputs,
      columns.filter((column) => column.id !== id).map(({ id }) => `${id}/k2`),
    )
    assert(otherK.inputKinds?.every((kind) => kind === 'lateral'))
    assert.deepEqual(nodes.get(`${id}/l`)?.inputs, [
      `${id}/lateral-sum`,
      `${id}/b`,
      `${id}/k1`,
      `${id}/k2`,
    ])
    assert.deepEqual(
      nodes.get(`${id}/pool`)?.inputs,
      microcolumns.map(({ id }) => id),
    )
    assert.deepEqual(nodes.get(`${id}/pool`)?.outputShape, ['batch', 64])
    for (const gate of ['token', 'feature', 'logit', 'certificate']) {
      assert(nodes.get(`${id}/${gate}-gate`)?.inputs.includes('support-mask'))
    }
  }
  assert.equal(
    graph.stateLinks?.filter(({ from, to }) => from === to).length,
    40,
  )
})

test('image routing and teacher state stay separate from the classifier readout', () => {
  assert.deepEqual(nodes.get('tokens')?.inputs, ['normalize'])
  assert.deepEqual(nodes.get('tokens')?.outputShape, ['batch', 1, 786])
  assert.deepEqual(nodes.get('support-mask')?.inputs, ['router'])
  assert(
    graph.stateLinks?.some(
      ({ from, to }) => from === 'teacher/commit' && to === 'support-mask',
    ),
  )
  assert.equal(nodes.get('teacher/screen')?.params.ordinaryCandidates, 455)
  assert.equal(nodes.get('base-logits')?.params.divisor, 5)
  assert.equal(nodes.get('attention')?.params.topK, 3)
  assert.deepEqual(nodes.get('combined-logits')?.inputs, [
    'base-logits',
    'composer',
  ])
  assert.equal(nodes.get('combined-logits')?.params.correctionScale, 0.42)
  assert.deepEqual(nodes.get('output')?.outputShape, ['batch', 10])
  for (const head of ['hier-mid', 'hier-global'])
    assert.deepEqual(nodes.get(head)?.inputs, ['active-features'])
})

test('validates support membership and expanded edge metadata', () => {
  const edited = makeSplitMnistGraph()
  assert(edited.columnBank)
  edited.columnBank.supports[0].nonshared = ['col-00', 'col-02', 'col-02']
  edited.columnBank.defaultSupportId = 'missing-example'
  edited.nodes.find(({ id }) => id === 'support-mask')!.inputKinds = []
  const result = loadGraph(JSON.stringify(edited))
  assert(!result.ok)
  for (const message of [
    /must be a nonshared/,
    /Duplicate support column/,
    /Unknown default support/,
    /one input kind per input/,
  ]) {
    assert(result.issues.some((issue) => message.test(issue.message)))
  }
})

test('both illustrative supports keep the shared pair and reuse the same network layout', async () => {
  const store = createWorkspaceStore()
  const view = { kind: 'network' } as const
  store.getState().setGraph(graph)
  const layout = await layoutGraph(graph, view)
  assert.deepEqual(
    [...activeColumns(graph, store.getState().supportId)],
    ['col-00', 'col-01', 'col-02', 'col-03', 'col-04'],
  )
  store.getState().selectSupport('reserve-example')
  assert.deepEqual(
    [...activeColumns(graph, store.getState().supportId)],
    ['col-00', 'col-01', 'col-04', 'col-09', 'col-17'],
  )
  store.getState().selectSupport('missing')
  assert.equal(store.getState().supportId, 'reserve-example')
  assert.strictEqual(await layoutGraph(graph, view), layout)
  assert.equal(
    physicalOverlapCount(layout.blocks.filter(({ kind }) => kind === 'tower')),
    0,
  )
  assert.equal(
    layout.links.filter(({ lateralColumns }) => lateralColumns).length,
    380,
  )
})

function physicalOverlapCount(
  blocks: Awaited<ReturnType<typeof layoutGraph>>['blocks'],
) {
  return blocks.reduce(
    (count, a, index) =>
      count +
      blocks
        .slice(index + 1)
        .filter(
          (b) =>
            Math.abs(a.position[0] - b.position[0]) <
              (a.size[0] + b.size[0]) / 2 &&
            Math.abs(a.position[2] - b.position[2]) <
              (a.size[2] + b.size[2]) / 2,
        ).length,
    0,
  )
}

test('ELK returns finite geometry for the network and column views across the three roles', async () => {
  const layouts = await Promise.all([
    layoutGraph(graph, { kind: 'network' }),
    ...['col-00', 'col-09', 'col-17'].map((columnId) =>
      layoutGraph(graph, { kind: 'column', columnId }),
    ),
  ])
  for (const layout of layouts) {
    assert(layout.blocks.length > 0)
    assert(layout.links.length > 0)
    assert(
      layout.blocks.every(({ position, size }) =>
        [...position, ...size].every(Number.isFinite),
      ),
    )
    assert(
      layout.links.every(
        ({ points }) =>
          points.length >= 2 && points.flat().every(Number.isFinite),
      ),
    )
  }
  assert.equal(
    layouts[0].blocks.filter(({ kind }) => kind === 'tower').length,
    20,
  )
  for (const column of layouts.slice(1)) {
    assert(column.labels.some(({ label }) => label === '19 other K₂'))
    assert.equal(
      column.links.filter(({ id }) => id.endsWith(':recurrent-state')).length,
      2,
    )
  }
})
