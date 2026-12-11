import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  describeExampleSupport,
  describeShell,
  explainComponent,
} from '../src/data/inspector-explanations.ts'
import { columnOwners } from '../src/layout/projection.ts'
import { shellTensors, shapeLabel } from '../src/model/inspection.ts'
import { loadGraph } from '../src/model/load-graph.ts'
import { microcolumnShells } from '../src/model/microcolumn.ts'
import { plainText } from '../src/model/notation.ts'

function fixture(name: string) {
  const parsed = loadGraph(
    readFileSync(
      new URL(`../src/model/fixtures/${name}.json`, import.meta.url),
      'utf8',
    ),
  )
  assert(parsed.ok)
  return parsed.graph
}

const graph = fixture('split-mnist-class-il')
const columns = new Map(
  graph.columnBank?.columns.map((column) => [column.id, column]),
)
const owners = columnOwners(graph)

function findNode(id: string) {
  const node = graph.nodes.find((node) => node.id === id)
  assert(node, id)
  return node
}

test('every authored component has a complete overview and walkthrough', () => {
  for (const node of graph.nodes) {
    const explanation = explainComponent(
      graph,
      node,
      columns.get(owners.get(node.id) ?? ''),
    )
    assert(explanation.summary?.trim(), node.id)
    assert(explanation.receives.trim(), node.id)
    assert(explanation.sends.trim(), node.id)
    assert(
      explanation.steps &&
        explanation.steps.length >= 2 &&
        explanation.steps.length <= 4,
      node.id,
    )
  }
})

test('technical details in examples use the authored graph', () => {
  const tokens = findNode('tokens')
  assert(
    plainText(explainComponent(graph, tokens).example ?? '').includes(
      shapeLabel(tokens.outputShape),
    ),
  )
  const lateral = findNode('col-02/lateral-sum')
  assert(
    plainText(
      explainComponent(graph, lateral, columns.get('col-02')).example ?? '',
    ).includes(`${lateral.inputs.length} incoming`),
  )
  const correction = findNode('combined-logits')
  assert(
    plainText(explainComponent(graph, correction).example ?? '').includes(
      String(correction.params.correctionScale),
    ),
  )
  const teacher = findNode('teacher/screen')
  assert(
    plainText(explainComponent(graph, teacher).example ?? '').includes(
      String(teacher.params.ordinaryCandidates),
    ),
  )
})

test('support descriptions follow the selected example and column membership', () => {
  const initial = describeExampleSupport(graph, 'initial', 'col-17')
  const reserve = describeExampleSupport(graph, 'reserve-example', 'col-17')
  assert(initial && reserve)
  assert.notEqual(initial.label, reserve.label)
  assert.equal(initial.membership, false)
  assert.equal(reserve.membership, true)
  assert(
    initial.columns.includes('Column 00') &&
      reserve.columns.includes('Column 00'),
  )
  assert(
    !initial.columns.includes('Column 17') &&
      reserve.columns.includes('Column 17'),
  )
  assert.deepEqual(
    describeExampleSupport(graph, null),
    describeExampleSupport(graph, 'initial'),
  )
})

test('shell and neuron descriptions use the same channel boundaries as the tensor slices', () => {
  const node = findNode('col-02/k2')
  for (const shell of microcolumnShells(node)) {
    const channel = shell.end - 1
    const explanation = describeShell(shell, channel, true, 'kernel')
    assert.match(
      plainText(explanation.channels),
      new RegExp(`${shell.start}–${channel}`),
    )
    assert(explanation.neuron?.includes(`Neuron ${shell.width - 1}`))
    assert(explanation.neuron?.includes(`channel ${channel}`))
    assert.equal(
      describeShell(shell, shell.end, true, 'kernel').neuron,
      undefined,
    )
    const tensors = shellTensors(node, shell.id, channel)
    assert(
      tensors?.some(
        ({ label, shape }) =>
          label.endsWith('Recurrent weights') && shape[0] === shell.width,
      ),
    )
  }
})

test('other graphs retain authored descriptions and derive neighboring labels', () => {
  const legacy = fixture('round-one')
  const node = legacy.nodes.find(({ id }) => id === 'bridge')
  assert(node && node.description)
  const explanation = explainComponent(legacy, node)
  assert.equal(explanation.summary, node.description)
  assert.equal(explanation.steps, undefined)
  assert(
    legacy.nodes.some(
      (source) =>
        node.inputs.includes(source.id) &&
        explanation.receives.includes(source.label),
    ),
  )
  assert(
    legacy.nodes.some(
      (target) =>
        target.inputs.includes(node.id) &&
        explanation.sends.includes(target.label),
    ),
  )
})
