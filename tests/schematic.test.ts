import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { makeArchitectureGraph } from '../scripts/generate-architecture.ts'
import { makeSplitMnistGraph } from '../scripts/generate-split-mnist.ts'
import { buildInference, phaseAt } from '../src/data/inference.ts'
import {
  describeShell,
  explainComponent,
} from '../src/data/inspector-explanations.ts'
import { layoutGraph } from '../src/layout/elk-layout.ts'
import { layoutFlow } from '../src/layout/flow-layout.ts'
import { loadGraph } from '../src/model/load-graph.ts'
import { microcolumnShells, neuronLabel } from '../src/model/microcolumn.ts'
import { parameterScaling } from '../src/model/parameter-scaling.ts'
import { createWorkspaceStore } from '../src/store/workspace-store.ts'
import { plainText } from '../src/model/notation.ts'

const source = readFileSync(
  new URL('../src/model/fixtures/hibacaml-architecture.json', import.meta.url),
  'utf8',
)
const result = loadGraph(source)
assert(result.ok)
const graph = result.graph

function getNode(id: string) {
  const found = graph.nodes.find((node) => node.id === id)
  assert(found, id)
  return found
}

test('the default schematic shares the research topology and authors symbolic shapes', () => {
  assert.deepEqual(graph, makeArchitectureGraph())
  const concrete = makeSplitMnistGraph()
  const topology = (nodes: typeof graph.nodes) =>
    nodes.map(({ id, type, inputs, inputKinds, group, children }) => ({
      id,
      type,
      inputs,
      inputKinds,
      group,
      children,
    }))
  assert.deepEqual(topology(graph.nodes), topology(concrete.nodes))
  assert.deepEqual(graph.stateLinks, concrete.stateLinks)
  assert.equal(graph.columnBank?.columns.length, 20)
  assert.equal(
    graph.nodes
      .flatMap(({ inputKinds }) => inputKinds ?? [])
      .filter((kind) => kind === 'lateral').length,
    380,
  )
  assert(
    graph.nodes.every(
      (node) =>
        node.outputShape.every((axis) => typeof axis === 'string') &&
        node.parameterTensors === undefined,
    ),
  )
  assert.doesNotMatch(
    source,
    /split.mnist|class.il|ten.way|digit|\b786\b|0\.42/i,
  )
})

test('symbolic shells retain schematic neuron selection and expose scaled parameter shapes', () => {
  const k = getNode('col-02/k2')
  const widths = microcolumnShells(k)
  assert.deepEqual(
    widths.map(({ dimension }) => dimension),
    ['d_kernel', 'd_1', 'd_2', 'd_3'],
  )
  const shell = widths[2]
  const selected = shell.start + 1
  assert.equal(neuronLabel(shell, selected), 'Representative neuron B')
  const explanation = describeShell(shell, selected, true, 'kernel')
  assert.match(plainText(explanation.channels), /d_2/)
  assert.match(explanation.neuron ?? '', /^Representative neuron B/)
  assert.doesNotMatch(explanation.neuron ?? '', /channel \d/)
  assert.deepEqual(
    parameterScaling(k, shell)?.tensors?.map(({ shape }) => shape.text),
    ['D_col × d_2', 'd_2 × d_2', 'd_2', 'd_2'],
  )
  assert.deepEqual(
    parameterScaling(k, shell, true)?.tensors?.map(({ shape }) => shape.text),
    ['D_col', 'd_2', 'scalar', 'scalar'],
  )
  assert.equal(
    parameterScaling(getNode('col-02/pool'))?.tensors?.[0]?.shape.text,
    '(T × D_col) × D_feat',
  )
  assert.equal(
    parameterScaling(getNode('col-02/logits'))?.tensors?.[0]?.shape.text,
    'D_feat × C',
  )
  assert.equal(
    parameterScaling(getNode('col-02/logit-gate'))?.tensors,
    undefined,
  )

  const store = createWorkspaceStore()
  const actions = store.getState()
  actions.setGraph(graph)
  actions.openColumn('col-02')
  actions.toggleMicrocolumn(k.id)
  actions.selectSlot(k.id, shell.id, selected)
  assert.equal(store.getState().microcolumn?.channel, selected)
  actions.selectSlot(k.id, shell.id, shell.end)
  assert.equal(store.getState().microcolumn?.channel, selected)
})

test('symbolic widths require a named combined dimension', () => {
  const invalid = structuredClone(graph)
  const shell = invalid.nodes.find(({ id }) => id === 'col-02/b')
  assert(shell)
  shell.outputShape[2] = 26
  const bad = loadGraph(JSON.stringify(invalid))
  assert(!bad.ok)
  assert(
    bad.issues.some(
      ({ nodeId, message }) =>
        nodeId === shell.id && /named for symbolic shell widths/.test(message),
    ),
  )
})

test('schematic inference and both layouts use the same representative architecture', async () => {
  const sequence = buildInference(graph, 'reserve-example')
  assert(sequence)
  assert.equal(sequence.support.size, 5)
  assert(sequence.support.has('col-17'))
  assert.deepEqual(phaseAt(sequence, 0.07).shapes, [
    { label: 'Input tokens', axes: ['batch', 'T', 'D_in'] },
    { label: 'Selected nonshared columns', axes: ['batch', 'S_nonshared'] },
  ])
  assert.deepEqual(phaseAt(sequence, 1).shapes[0], {
    label: 'Probabilities',
    axes: ['batch', 'C'],
  })
  assert.match(
    explainComponent(graph, getNode('router')).summary ?? '',
    /saved set/,
  )
  const store = createWorkspaceStore()
  const actions = store.getState()
  actions.setGraph(graph)
  actions.setMode('inference')
  actions.togglePlayback()
  actions.advance(18000)
  assert.equal(store.getState().timeline.position, 0.125)
  assert.equal(store.getState().timeline.isPlaying, true)

  const view = { kind: 'column', columnId: 'col-02' } as const
  const [scene, flow] = await Promise.all([
    layoutGraph(graph, view, 'col-02/k2'),
    layoutFlow(graph, view, {
      bankOpen: true,
      teacherOpen: false,
      training: false,
      microcolumnId: 'col-02/k2',
    }),
  ])
  assert(scene.blocks.some(({ node }) => node.id === 'col-02/k2'))
  assert.deepEqual(
    flow.nodes
      .filter(({ kind }) => kind === 'shell')
      .map(({ detail }) => plainText(detail ?? '')),
    ['d_kernel neurons', 'd_1 neurons', 'd_2 neurons', 'd_3 neurons'],
  )
})
