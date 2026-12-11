import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  buildInference,
  lateralBundles,
  lateralCounts,
  phaseAt,
  signalFor,
  signalProgress,
  stepInference,
} from '../src/data/inference.ts'
import { layoutGraph } from '../src/layout/elk-layout.ts'
import { layoutFlow } from '../src/layout/flow-layout.ts'
import { modelKey, makeFlowProjection } from '../src/layout/flow-projection.ts'
import {
  projectFlowCues,
  columnLateralRoutes,
  graphLateralRoutes,
  sceneLateralRoutes,
  signalForWire,
} from '../src/layout/playback-routes.ts'
import { architectureEdges, inputKey } from '../src/model/dependencies.ts'
import { loadGraph } from '../src/model/load-graph.ts'
import { createWorkspaceStore } from '../src/store/workspace-store.ts'

function fixture(name: string) {
  const result = loadGraph(
    readFileSync(
      new URL(`../src/model/fixtures/${name}.json`, import.meta.url),
      'utf8',
    ),
  )
  assert(result.ok)
  return result.graph
}

const graph = fixture('split-mnist-class-il')
const initial = buildInference(graph, 'initial')
const reserve = buildInference(graph, 'reserve-example')
assert(initial && reserve)
const network = { kind: 'network' } as const
const options = {
  bankOpen: true,
  teacherOpen: false,
  training: false,
  microcolumnId: null,
}

test('the compiler preserves phase order, derived shapes and the authored dependency IDs', () => {
  const phases = initial.phases
  assert.deepEqual(
    phases.map(({ id }) => id),
    [
      'image',
      'route',
      'mask',
      'bridge',
      'kernel1',
      'kernel2',
      'lateral',
      'refine',
      'pool',
      'readout',
      'output',
    ],
  )
  assert(
    phases.every(
      (phase, index) =>
        phaseAt(initial, phase.start) === phase &&
        phase.end === (phases[index + 1]?.start ?? 1),
    ),
  )
  assert.equal(phaseAt(initial, 1).id, 'output')
  assert.deepEqual(phaseAt(initial, 0.07).shapes[0], {
    label: 'Input tokens',
    axes: ['batch', 1, 786],
  })
  assert.deepEqual(phaseAt(initial, 1).shapes[0], {
    label: 'Probabilities',
    axes: ['batch', 10],
  })

  const known = new Map(architectureEdges(graph).map((edge) => [edge.id, edge]))
  for (const phase of phases) {
    for (const id of phase.inputs.keys()) {
      const origin = known.get(id)
      assert(origin)
      assert.notEqual(origin.kind, 'state')
      assert(!origin.to.startsWith('teacher'))
      assert(!origin.to.startsWith('hier-'))
    }
  }

  const refine = phaseAt(initial, 0.58)
  assert.equal(refine.inputs.get(inputKey('col-02/l', 0))?.tone, 'data')
  assert(
    [1, 2, 3].every((index) => refine.inputs.has(inputKey('col-02/l', index))),
  )
  const pool = phaseAt(initial, 0.68)
  assert(
    [0, 1, 2, 3].every((index) =>
      pool.inputs.has(inputKey('col-02/pool', index)),
    ),
  )
  const output = phaseAt(initial, 0.92)
  assert(
    output.inputs.has(inputKey('combined-logits', 0)) &&
      output.inputs.has(inputKey('combined-logits', 1)),
  )
  assert(output.inputs.has(inputKey('output', 0)))
})

test('the example activates five columns and masks direct data while preserving all lateral sources', () => {
  assert.deepEqual(
    [...initial.support],
    ['col-00', 'col-01', 'col-02', 'col-03', 'col-04'],
  )
  assert.deepEqual(
    [...reserve.support],
    ['col-00', 'col-01', 'col-04', 'col-09', 'col-17'],
  )
  assert.equal(phaseAt(initial, 0.169).id, 'route')
  const mask = phaseAt(reserve, 0.17)
  assert.match(mask.caption, /00 · 01 · 04 · 09 · 17/)
  assert.equal(
    mask.inputs.get(inputKey('col-17/token-gate', 1))?.tone,
    'control',
  )
  assert.equal(
    mask.inputs.get(inputKey('col-02/token-gate', 1))?.tone,
    'control',
  )
  assert(phaseAt(reserve, 0.25).inputs.has(inputKey('col-17/token-gate', 0)))
  assert(!phaseAt(reserve, 0.25).inputs.has(inputKey('col-02/token-gate', 0)))
  assert.equal(
    phaseAt(reserve, 0.8).inputs.get(inputKey('base-logits', 17))?.tone,
    'data',
  )
  assert(!phaseAt(reserve, 0.8).inputs.has(inputKey('base-logits', 2)))

  for (const sequence of [initial, reserve]) {
    assert.equal(sequence.lateral.length, 380)
    assert(sequence.lateral.every(({ from, to }) => from.id !== to.id))
    assert.deepEqual(lateralCounts(sequence), { data: 20, offset: 75 })
    const bundles = lateralBundles(sequence)
    assert.equal(
      new Set(
        bundles.flatMap(({ sources }) =>
          sources.map(({ origin }) => origin.id),
        ),
      ).size,
      95,
    )
  }
  assert.deepEqual(lateralCounts(initial, 'col-02'), { data: 4, offset: 15 })
  assert.deepEqual(lateralCounts(reserve, 'col-02'), { data: 5, offset: 14 })
  assert.deepEqual(lateralCounts(reserve, 'col-17'), { data: 4, offset: 15 })
})

test('folded groups and expanded shell lanes resolve from the same phase', () => {
  const phase = phaseAt(initial, 0.39)
  const open = makeFlowProjection(graph, network, options)
  const folded = makeFlowProjection(graph, network, {
    ...options,
    bankOpen: false,
  })
  assert.equal(
    projectFlowCues(phase, open, false).get(modelKey('col-02')),
    'data',
  )
  assert.equal(
    projectFlowCues(phase, folded, false).get(modelKey('bank')),
    'data',
  )
  const view = { kind: 'column', columnId: 'col-02' } as const
  const detail = makeFlowProjection(graph, view, {
    ...options,
    microcolumnId: 'col-02/k2',
  })
  const cues = projectFlowCues(phase, detail, false)
  const shells = detail.items.filter(({ kind }) => kind === 'shell')
  assert.equal(shells.length, 4)
  assert(shells.every(({ id }) => cues.get(id) === 'data'))
  const lanes = detail.wires.filter(
    (wire) => wire.cutaway?.section === 'branches',
  )
  assert.equal(lanes.length, 4)
  assert(
    lanes.every(
      (wire) => signalForWire(phase, { ...wire, paths: [] })?.tone === 'data',
    ),
  )
  const recurrence = detail.wires.find(({ kind }) => kind === 'state')
  assert(recurrence && !signalForWire(phase, { ...recurrence, paths: [] }))
  assert.deepEqual(
    [...projectFlowCues(phaseAt(initial, 1), open, true).keys()],
    [modelKey('output')],
  )
})

test('both network layouts retain provenance for playback and lateral overlays', async () => {
  const [flow, scene] = await Promise.all([
    layoutFlow(graph, network, options),
    layoutGraph(graph, network),
  ])
  const readout = phaseAt(reserve, 0.8)
  const base = flow.wires.find(
    ({ from, to }) =>
      from === modelKey('bank') && to === modelKey('base-logits'),
  )
  assert.equal(base && signalForWire(readout, base)?.tone, 'data')
  const findCable = (id: string) =>
    scene.links.find((link) => link.id === id)?.inputIds ?? []
  assert.equal(
    signalFor(readout, findCable('bank>base-logits:data/col-17'))?.tone,
    'data',
  )
  assert.equal(
    signalFor(readout, findCable('bank>base-logits:data/col-02')),
    undefined,
  )

  const flowRoutes = graphLateralRoutes(reserve, flow, 'col-02')
  const sceneRoutes = sceneLateralRoutes(reserve, scene, 'col-02')
  assert.deepEqual(
    flowRoutes.flatMap(({ origins }) => origins.map(({ id }) => id)).sort(),
    sceneRoutes.flatMap(({ inputIds }) => inputIds ?? []).sort(),
  )
  assert.equal(flowRoutes.flatMap(({ origins }) => origins).length, 19)
  assert(
    flowRoutes.every(({ paths }) =>
      paths.every((path) =>
        path.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y)),
      ),
    ),
  )
  assert(
    sceneRoutes.every(({ points }) => points.flat().every(Number.isFinite)),
  )
})

test('the column lateral terminal separates input-driven inputs from possible offsets', async () => {
  const view = { kind: 'column', columnId: 'col-02' } as const
  const layout = await layoutFlow(graph, view, options)
  const phase = phaseAt(reserve, 0.47)
  const routes = columnLateralRoutes(phase, layout.wires)
  const inbound = routes.filter(({ from }) => from === 'terminal:other-k2')
  assert.deepEqual(
    inbound.map((wire) => [
      signalForWire(phase, wire)?.tone,
      wire.origins.length,
    ]),
    [
      ['data', 5],
      ['offset', 14],
    ],
  )
  assert.equal(
    new Set(inbound.flatMap(({ origins }) => origins.map(({ id }) => id))).size,
    19,
  )
})

test('stepping and pulse sampling depend on the cursor alone', () => {
  assert.equal(stepInference(initial, 0, -1), undefined)
  assert.equal(stepInference(initial, 0.07, -1), 0)
  assert.equal(stepInference(initial, 0.1, -1), 0.07)
  assert.equal(stepInference(initial, 1, -1), 0.92)
  assert.equal(stepInference(initial, 0.1, 1), 0.17)
  const phase = phaseAt(initial, 0.47)
  const cue = phase.inputs.get(inputKey('col-02/lateral-sum', 0))
  assert(cue)
  const prior = signalProgress(phase, cue, 0.49)
  const later = signalProgress(phase, cue, 0.54)
  assert(prior !== undefined && later !== undefined && later > prior)
  assert.equal(signalProgress(phase, cue, 0.49), prior)
  assert.equal(signalProgress(phase, cue, 0.58), undefined)
})

test('support changes pause and replay while navigation keeps the cursor and selection independent', () => {
  const store = createWorkspaceStore()
  const state = store.getState()
  state.setGraph(graph)
  state.setMode('inference')
  state.seek(0.53)
  state.togglePlayback()
  state.openColumn('col-02')
  state.toggleMicrocolumn('col-02/l')
  const request = store.getState().focusRequest
  assert.equal(store.getState().timeline.position, 0.53)
  state.advance(100)
  assert.equal(store.getState().focusRequest, request)
  state.selectSupport('initial')
  assert(store.getState().timeline.isPlaying)
  state.selectSupport('reserve-example')
  assert.deepEqual(store.getState().timeline, {
    position: 0,
    isPlaying: false,
    speed: 1,
  })
  assert.equal(store.getState().microcolumn?.nodeId, 'col-02/l')
  assert.equal(store.getState().inference, reserve)
  state.setGraph(fixture('round-one'))
  state.setMode('inference')
  state.togglePlayback()
  state.seek(0.51)
  assert.equal(store.getState().inference, null)
  assert.deepEqual(store.getState().timeline, {
    position: 0,
    isPlaying: false,
    speed: 1,
  })
})
