import assert from 'node:assert/strict'
import { test } from 'node:test'
import { makeSplitMnistGraph } from '../scripts/generate-split-mnist.ts'
import {
  layoutGraph,
  type SceneBlock,
  type SceneLayout,
} from '../src/layout/elk-layout.ts'
import {
  cutawayDuration,
  makeLayoutTween,
} from '../src/layout/layout-transition.ts'
import { loadGraph } from '../src/model/load-graph.ts'
import { microcolumnKind, microcolumnShells } from '../src/model/microcolumn.ts'
import { createWorkspaceStore } from '../src/store/workspace-store.ts'

const graph = makeSplitMnistGraph()

test('each tagged microcolumn has four shells covering all 26 output channels', () => {
  const microcolumns = graph.nodes.filter(({ visual }) =>
    microcolumnKind(visual),
  )
  assert.equal(microcolumns.length, 80)
  for (const node of microcolumns) {
    assert.equal(microcolumnKind(node.visual), node.type)
    assert.deepEqual(
      microcolumnShells(node).map(({ width, start, end }) => [
        width,
        start,
        end,
      ]),
      [
        [8, 0, 8],
        [4, 8, 12],
        [6, 12, 18],
        [8, 18, 26],
      ],
    )
  }
})

test('invalid shell metadata is reported on the tagged node', () => {
  const edited = makeSplitMnistGraph()
  const node = edited.nodes.find(({ id }) => id === 'col-00/b')
  assert(node)
  node.params.tierWidths = [4, 6]
  const invalid = loadGraph(JSON.stringify(edited))
  assert(!invalid.ok)
  assert(
    invalid.issues.some(
      (issue) =>
        issue.nodeId === node.id &&
        /three tier widths, all positive integers or all dimension names/.test(
          issue.message,
        ),
    ),
  )
  node.params.tierWidths = [4, 6, 8]
  node.outputShape = ['batch', 1, 25]
  const wrongWidth = loadGraph(JSON.stringify(edited))
  assert(!wrongWidth.ok)
  assert(
    wrongWidth.issues.some(
      (issue) =>
        issue.nodeId === node.id && /26 shell neurons/.test(issue.message),
    ),
  )
})

function blockAt(layout: SceneLayout, id: string) {
  const block = layout.blocks.find(({ node }) => node.id === id)
  assert(block)
  return block
}

function center({ position: [x, y, z], size: [, h] }: SceneBlock) {
  return [x, y + h / 2, z]
}

function closeTo(a: number, b: number) {
  assert(Math.abs(a - b) < 1e-8, `Expected ${a} to coincide with ${b}`)
}

test('the cutaway keeps its center and makes room across the three physical column roles', async () => {
  for (const columnId of ['col-00', 'col-09', 'col-17']) {
    const view = { kind: 'column', columnId } as const
    const base = await layoutGraph(graph, view)
    for (const kind of ['b', 'k1', 'k2', 'l']) {
      const id = `${columnId}/${kind}`
      const expanded = await layoutGraph(graph, view, id)
      const block = blockAt(expanded, id)
      center(blockAt(base, id)).forEach((value, index) =>
        closeTo(center(block)[index], value),
      )
      assert(block.size[0] > blockAt(base, id).size[0])
      assert.strictEqual(await layoutGraph(graph, view, id), expanded)
      for (const neighbor of expanded.blocks.filter(
        ({ node }) => node.id !== id,
      )) {
        const overlapsX =
          Math.abs(block.position[0] - neighbor.position[0]) <
          (block.size[0] + neighbor.size[0]) / 2
        const overlapsY =
          Math.abs(center(block)[1] - center(neighbor)[1]) <
          (block.size[1] + neighbor.size[1]) / 2
        assert(!(overlapsX && overlapsY), `${id} overlaps ${neighbor.node.id}`)
      }
    }
  }
})

test('transition geometry preserves cable ports before, during, and after expansion', async () => {
  const view = { kind: 'column', columnId: 'col-02' } as const
  const source = 'col-02/b'
  const target = 'col-02/k1'
  const compact = await layoutGraph(graph, view)
  const expanded = await layoutGraph(graph, view, target)
  const interpolate = makeLayoutTween(compact, expanded)
  assert.strictEqual(interpolate(0), compact)
  assert.strictEqual(interpolate(1), expanded)
  for (const layout of [compact, interpolate(0.46), expanded]) {
    const link = layout.links.find(
      ({ id }) => id === `${source}>${target}:data`,
    )
    assert(link)
    const first = blockAt(layout, source)
    const last = blockAt(layout, target)
    closeTo(first.position[1] + first.size[1], link.points[0][1])
    closeTo(last.position[1], link.points.at(-1)![1])
  }
})

test('only eligible nodes in the focused column open, and an outgoing shell click is ignored', () => {
  const store = createWorkspaceStore()
  store.getState().setGraph(graph)
  store.getState().toggleMicrocolumn('col-02/b')
  assert.equal(store.getState().microcolumn, null)
  store.getState().openColumn('col-02')
  store.getState().toggleMicrocolumn('col-00/b')
  store.getState().toggleMicrocolumn('col-02/pool')
  assert.equal(store.getState().microcolumn, null)
  store.getState().toggleMicrocolumn('col-02/b')
  store.getState().toggleMicrocolumn('col-02/k2')
  store.getState().selectShell('col-02/b', 'tier3')
  assert.deepEqual(store.getState().microcolumn, {
    nodeId: 'col-02/k2',
    detail: 'anatomy',
    shell: 'kernel',
    channel: null,
  })
  store.getState().selectShell('col-02/k2', 'tier2')
  store.getState().setMicrocolumnView('computation')
  store.getState().selectSupport('reserve-example')
  assert.deepEqual(store.getState().microcolumn, {
    nodeId: 'col-02/k2',
    detail: 'computation',
    shell: 'tier2',
    channel: null,
  })
  store.getState().openColumn('col-17')
  assert.equal(store.getState().microcolumn, null)
})

test('reduced motion applies the final placement without a tween', () => {
  assert.equal(cutawayDuration(0, 1, true), 0)
  assert.equal(cutawayDuration(1, 0, true), 0)
  assert.equal(cutawayDuration(0, 1, false), 0.35)
  assert.equal(cutawayDuration(0.5, 0, false), 0.175)
})
