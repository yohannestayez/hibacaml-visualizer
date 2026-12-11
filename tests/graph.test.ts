import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { Graph } from '../src/model/graph-schema.ts'
import { loadGraph } from '../src/model/load-graph.ts'

const source = readFileSync(
  new URL('../src/model/fixtures/round-one.json', import.meta.url),
  'utf8',
)

function issuesAfter(change: (graph: Graph) => void) {
  const baseline = loadGraph(source)
  assert(baseline.ok)
  change(baseline.graph)
  const result = loadGraph(JSON.stringify(baseline.graph))
  assert(!result.ok)
  return result.issues
}

test('loads the nested fixture, skip connection and recurrent state link', () => {
  const result = loadGraph(source)
  assert(result.ok)
  const { graph } = result
  assert.equal(graph.stateLinks?.length, 6)
  assert(graph.stateLinks?.every(({ from, to }) => from === to))
  assert.deepEqual(
    graph.nodes
      .filter((node) => node.type === 'group' && node.group === undefined)
      .map(({ params }) => params.role),
    ['shared', 'adaptive', 'reserve'],
  )
  assert.deepEqual(graph.nodes.find(({ id }) => id === 'lateral')?.inputs, [
    'bridge',
    'kernel',
    'kernel-2',
    'shared-kernel-2',
    'reserve-kernel-2',
  ])
  assert.equal(
    graph.nodes.find(({ id }) => id === 'kernel')?.group,
    'microcolumn',
  )
})

test('reports malformed JSON without throwing', () => {
  const result = loadGraph('{')
  assert(!result.ok)
  assert.match(result.issues[0].message, /Invalid JSON/)
})

test('names duplicate IDs and unknown input references', () => {
  const duplicate = issuesAfter((graph) => graph.nodes.push(graph.nodes[0]))
  assert(
    duplicate.some(
      (issue) => issue.nodeId === 'input' && /Duplicate/.test(issue.message),
    ),
  )
  const unknown = issuesAfter((graph) =>
    graph.nodes.find(({ id }) => id === 'output')?.inputs.push('absent'),
  )
  assert(
    unknown.some(
      (issue) => issue.nodeId === 'output' && /absent/.test(issue.message),
    ),
  )
})

test('names invalid state link references separately', () => {
  const unknown = issuesAfter((graph) =>
    graph.stateLinks?.push({ from: 'kernel', to: 'missing' }),
  )
  assert(
    unknown.some(
      (issue) =>
        issue.path.startsWith('stateLinks.') && /missing/.test(issue.message),
    ),
  )
})

test('rejects a forward cycle and names the cyclic operations', () => {
  const issues = issuesAfter((graph) =>
    graph.nodes.find(({ id }) => id === 'bridge')?.inputs.push('kernel'),
  )
  assert(
    issues.some((issue) =>
      /Forward cycle: (bridge → kernel → bridge|kernel → bridge → kernel)/.test(
        issue.message,
      ),
    ),
  )
})

test('requires both input and output nodes', () => {
  const issues = issuesAfter((graph) => {
    graph.nodes = graph.nodes.filter(
      ({ type }) => type !== 'output' && type !== 'input',
    )
  })
  for (const endpoint of ['input', 'output']) {
    assert(
      issues.some((issue) =>
        issue.message.includes(`at least one "${endpoint}"`),
      ),
    )
  }
})

test('validates group membership, declared children and cycles independently', () => {
  const wrongParent = issuesAfter((graph) => {
    graph.nodes.find(({ id }) => id === 'bridge')!.group = 'input'
  })
  assert(
    wrongParent.some(
      (issue) => issue.nodeId === 'bridge' && /group node/.test(issue.message),
    ),
  )
  assert(
    wrongParent.some(
      (issue) =>
        issue.nodeId === 'column' && /Child "bridge"/.test(issue.message),
    ),
  )

  const nestedCycle = issuesAfter((graph) => {
    graph.nodes.find(({ id }) => id === 'column')!.group = 'microcolumn'
  })
  assert(
    nestedCycle.some((issue) =>
      /Containment cycle: column → microcolumn → column/.test(issue.message),
    ),
  )
})

test('names malformed visual and shape fields by node', () => {
  const raw = JSON.parse(source) as Graph
  const input = raw.nodes[0]
  input.visual.color = 'cyan'
  input.outputShape.push(0)
  const result = loadGraph(JSON.stringify(raw))
  assert(!result.ok)
  assert(
    result.issues.some(
      (issue) =>
        issue.nodeId === 'input' && issue.path === 'nodes.0.visual.color',
    ),
  )
  assert(
    result.issues.some(
      (issue) =>
        issue.nodeId === 'input' && issue.path === 'nodes.0.outputShape.3',
    ),
  )
})
