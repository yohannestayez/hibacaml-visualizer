import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { layoutFlow } from '../src/layout/flow-layout.ts'
import {
  architectureEdges,
  incidentLateralBundles,
  makeFlowProjection,
  modelKey,
  otherColumnsKey,
  resolveFlowTarget,
  roleKey,
  type FlowOptions,
} from '../src/layout/flow-projection.ts'
import { visibleRepresentative } from '../src/layout/projection.ts'
import { loadGraph } from '../src/model/load-graph.ts'
import { createWorkspaceStore } from '../src/store/workspace-store.ts'

const loaded = loadGraph(
  readFileSync(
    new URL('../src/model/fixtures/split-mnist-class-il.json', import.meta.url),
    'utf8',
  ),
)
assert(loaded.ok)
const { graph } = loaded
const network = { kind: 'network' } as const
const column = { kind: 'column', columnId: 'col-02' } as const
const options: FlowOptions = {
  bankOpen: true,
  teacherOpen: false,
  training: false,
  microcolumnId: null,
}

test('the opened bank contains all physical columns and preserves the two classifier paths', () => {
  const projection = makeFlowProjection(graph, network, options)
  const columns = projection.items.filter(({ kind }) => kind === 'column')
  assert.deepEqual(
    ['shared', 'adaptive', 'reserve'].map(
      (role) => columns.filter(({ parent }) => parent === roleKey(role)).length,
    ),
    [2, 15, 3],
  )
  assert.equal(resolveFlowTarget(projection, 'col-02/k2'), modelKey('col-02'))
  const readouts = projection.wires.filter(
    ({ from, to }) =>
      from === modelKey('bank') &&
      [modelKey('base-logits'), modelKey('composer')].includes(to),
  )
  assert.equal(readouts.length, 2)
  assert(
    readouts.some(
      ({ to, origins }) =>
        to === modelKey('base-logits') &&
        origins.length === 20 &&
        new Set(origins.map(({ id }) => id)).size === 20,
    ),
  )
  const folded = makeFlowProjection(graph, network, {
    ...options,
    bankOpen: false,
  })
  assert.equal(folded.items.filter(({ kind }) => kind === 'column').length, 0)
  assert.equal(resolveFlowTarget(folded, 'col-02/k2'), modelKey('bank'))
  assert.deepEqual(folded.wires, projection.wires)
})

test("the teacher's six steps and state feedback are scoped to Training", () => {
  const explore = makeFlowProjection(graph, network, {
    ...options,
    teacherOpen: true,
  })
  assert.equal(resolveFlowTarget(explore, 'teacher/commit'), undefined)
  const compact = makeFlowProjection(graph, network, {
    ...options,
    training: true,
  })
  assert.equal(
    resolveFlowTarget(compact, 'teacher/commit'),
    modelKey('teacher'),
  )
  const open = makeFlowProjection(graph, network, {
    ...options,
    training: true,
    teacherOpen: true,
  })
  assert.equal(
    open.items.filter(({ parent }) => parent === modelKey('teacher')).length,
    6,
  )
  assert.equal(
    resolveFlowTarget(open, 'teacher/commit'),
    modelKey('teacher/commit'),
  )
  assert(
    open.wires.some(
      ({ from, to, kind }) =>
        from === modelKey('teacher/commit') &&
        to === modelKey('support-mask') &&
        kind === 'state',
    ),
  )
  assert.equal(
    visibleRepresentative(graph, 'teacher/commit', new Set(['teacher'])),
    'teacher',
  )
})

test('column dependencies retain the 19 external K₂ sources and all lateral links', () => {
  const allLateral = architectureEdges(graph).filter(
    ({ kind }) => kind === 'lateral',
  )
  assert.equal(allLateral.length, 380)
  const projection = makeFlowProjection(graph, column, options)
  const input = projection.wires.find(
    ({ from, kind }) => from === otherColumnsKey && kind === 'lateral',
  )
  assert(input)
  assert.equal(input.to, modelKey('col-02/lateral-sum'))
  assert.deepEqual(
    input.origins,
    allLateral.filter(({ to }) => to === 'col-02/lateral-sum'),
  )
  const bank = makeFlowProjection(graph, network, options)
  const bundles = incidentLateralBundles(graph, bank, 'col-02')
  for (const side of ['from', 'to'] as const) {
    const links = bundles
      .filter((bundle) => bundle[side] === modelKey('col-02'))
      .flatMap(({ origins }) => origins)
    assert.equal(new Set(links.map(({ id }) => id)).size, 19)
  }
})

test('K₂ uses four parallel recurrent shell branches and L keeps all three local skips', () => {
  const kernel = makeFlowProjection(graph, column, {
    ...options,
    microcolumnId: 'col-02/k2',
  })
  const shells = kernel.items.filter(({ kind }) => kind === 'shell')
  assert.deepEqual(
    shells.map(({ detail }) => detail),
    [
      '8 neurons · 0–7',
      '4 neurons · 8–11',
      '6 neurons · 12–17',
      '8 neurons · 18–25',
    ],
  )
  for (const { id, address } of shells) {
    assert.equal(resolveFlowTarget(kernel, 'col-02/k2', address?.shell), id)
    assert(
      kernel.wires.some(
        ({ from, to, kind }) =>
          from.endsWith(':in') && to === id && kind === 'data',
      ),
    )
    assert(
      kernel.wires.some(
        ({ from, to, kind, origins }) =>
          from === id &&
          to === id &&
          kind === 'state' &&
          origins[0]?.from === 'col-02/k2',
      ),
    )
  }
  const lateral = makeFlowProjection(graph, column, {
    ...options,
    microcolumnId: 'col-02/l',
  })
  const skip = lateral.wires.find(
    ({ from, to, kind }) =>
      from === modelKey('col-02/l') && to.endsWith(':merge') && kind === 'skip',
  )
  assert.deepEqual(
    skip?.origins.map(({ from }) => from),
    ['col-02/b', 'col-02/k1', 'col-02/k2'],
  )
  assert(
    lateral.wires.some(
      ({ from, to, kind }) =>
        from.endsWith(':concat') && to.endsWith(':merge') && kind === 'data',
    ),
  )
})

test('ELK provides finite routes and positions when network or column groups expand', async () => {
  for (const layout of await Promise.all([
    layoutFlow(graph, network, options),
    layoutFlow(graph, network, {
      ...options,
      training: true,
      teacherOpen: true,
    }),
    layoutFlow(graph, column, options),
    layoutFlow(graph, column, { ...options, microcolumnId: 'col-02/k2' }),
    layoutFlow(graph, column, { ...options, microcolumnId: 'col-02/l' }),
  ])) {
    const parents = new Map(
      layout.nodes.map((node, index) => [node.id, { node, index }]),
    )
    for (const [index, node] of layout.nodes.entries()) {
      assert([node.x, node.y, node.width, node.height].every(Number.isFinite))
      if (node.parent) {
        const parent = parents.get(node.parent)
        assert(parent && parent.index < index)
        assert(node.x >= 0 && node.y >= 0)
        assert(node.x + node.width <= parent.node.width + 0.001)
        assert(node.y + node.height <= parent.node.height + 0.001)
      }
    }
    for (const wire of layout.wires) {
      assert(parents.has(wire.from) && parents.has(wire.to))
      assert(
        wire.paths.length &&
          wire.paths.every(
            (path) =>
              path.length >= 2 &&
              path.every(
                ({ x, y }) => Number.isFinite(x) && Number.isFinite(y),
              ),
          ),
      )
    }
  }
  assert.strictEqual(
    layoutFlow(graph, network, { ...options, teacherOpen: true }),
    layoutFlow(graph, network, options),
  )
  assert.strictEqual(
    layoutFlow(graph, column, { ...options, training: true }),
    layoutFlow(graph, column, options),
  )
})

test('a completed graph hover cannot clear a newer scene hover for the same address', () => {
  const address = { nodeId: 'col-02' }
  const graphHover = { ...address, owner: 'flow' } as const
  const store = createWorkspaceStore()
  const actions = store.getState()
  actions.setGraph(graph)
  actions.previewTarget(graphHover)
  actions.previewTarget(address)
  actions.clearPreview(graphHover)
  assert.deepEqual(store.getState().hoveredTarget, address)
})
