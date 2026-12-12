import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { buildInference, signalFor, type Phase } from '../src/data/inference.ts'
import {
  buildTrainingRun,
  trainingContext,
  trainingFrameAt,
  type TrainingFrame,
} from '../src/data/training/replay.ts'
import {
  auditExchanges,
  candidates,
  committedSupport,
  finalSupport,
  rolloutRows,
  rolloutWinner,
} from '../src/data/training/teacher.ts'
import {
  inspectPoolProjection,
  poolProjections,
} from '../src/data/pool-weights.ts'
import { inspectWeights } from '../src/data/weights.ts'
import { explainComponent } from '../src/data/inspector-explanations.ts'
import { layoutGraph } from '../src/layout/elk-layout.ts'
import { layoutFlow } from '../src/layout/flow-layout.ts'
import { modelKey } from '../src/layout/flow-projection.ts'
import { signalForWire } from '../src/layout/playback-routes.ts'
import { architectureEdges, inputKey } from '../src/model/dependencies.ts'
import { loadGraph } from '../src/model/load-graph.ts'
import { plainText } from '../src/model/notation.ts'
import { createWorkspaceStore } from '../src/store/workspace-store.ts'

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
const { graph } = loaded
const run = buildTrainingRun(graph)
assert(run)
const dependencies = architectureEdges(graph)
const frame = (id: string) => run.frames.find((f) => f.event.id === id)!
const node = (id: string) => graph.nodes.find((n) => n.id === id)!
const selectedEdges = (phase: Phase) =>
  dependencies.filter((edge) => phase.inputs.has(edge.id))
const incomingMask = (phase: Phase) =>
  selectedEdges(phase)
    .filter((edge) => edge.to === 'support-mask')
    .map((edge) => edge.from)

test('2D and 3D use the same decision source at every mask event', async () => {
  const network = { kind: 'network' } as const
  const scene = await layoutGraph(graph, network)
  const inference = buildInference(graph, 'initial')!
  for (const [name, source] of [
    ['inference', 'router'],
    ['commit', 'teacher/commit'],
    ['swap-commit', 'teacher/commit'],
    ['epoch-1:mask', null],
    ['epoch-1:update-mask', null],
    ['route', 'router'],
  ] as const) {
    const phase =
      name === 'inference'
        ? inference.phases.find((p) => p.id === 'mask')!
        : frame(name).phases[0]
    const expected = source ? [source] : []
    assert.deepEqual(incomingMask(phase), expected, name)
    const flow = await layoutFlow(graph, network, {
      training: name !== 'inference',
      bankOpen: true,
      teacherOpen: name === 'commit',
      routerOpen: name === 'route',
      microcolumnId: null,
    })
    const flat = flow.wires.filter(
      (w) => w.to === modelKey('support-mask') && signalForWire(phase, w),
    )
    const spatial = scene.links.filter(
      (l) =>
        l.nodeIds?.[1] === 'support-mask' && signalFor(phase, l.inputIds ?? []),
    )
    assert.deepEqual(
      flat.flatMap((w) => w.origins.map((o) => o.from)),
      expected,
      name,
    )
    assert.deepEqual(
      spatial.map((l) => l.nodeIds?.[0]),
      expected.map((id) => (id === 'teacher/commit' ? 'teacher' : id)),
      name,
    )
    assert.deepEqual(
      spatial.flatMap((l) => l.inputIds),
      flat.flatMap((w) => w.origins.map((o) => o.id)),
      name,
    )
    assert(selectedEdges(phase).some((edge) => edge.from === 'support-mask'))
  }
  assert.deepEqual(
    selectedEdges(frame('screen').phases[0]).filter((e) => e.kind === 'state')
      .length,
    20,
  )
  assert.deepEqual(
    selectedEdges(frame('fit').phases[0])
      .map((e) => e.from)
      .sort(),
    ['router-image', 'saved-supports'],
  )
  assert.equal(selectedEdges(frame('freeze').phases[0])[0].from, 'support-mask')
})

test('a training batch uses the assigned mask and both parallel heads throughout learning', () => {
  for (const track of [run, ...new Set(run.details.values())]) {
    for (const f of track.frames) {
      if (f.event.visual === 'forward') {
        const readout = f.phases.find((p) => p.id === 'readout')!
        const meanInputs = selectedEdges(readout).filter(
          (e) => e.to === 'active-features',
        )
        assert.equal(meanInputs.length, 5)
        assert(
          meanInputs.every((e) =>
            f.illustration.support.has(e.from.split('/')[0]),
          ),
        )
        for (const head of ['hier-mid', 'hier-global']) {
          assert.equal(readout.nodes.get(head), 'data')
          assert(readout.inputs.has(inputKey(head, 0)))
        }
        assert(
          f.phases.every(
            (p) => !p.nodes.has('router') && !p.nodes.has('teacher/commit'),
          ),
        )
        assert.equal(
          incomingMask(f.phases.find((p) => p.id === 'mask')!).length,
          0,
        )
      }
      if (f.event.visual === 'gradient' || f.event.visual === 'update') {
        const tone = f.event.visual === 'gradient' ? 'gradient' : 'write'
        for (const head of ['hier-mid', 'hier-global'])
          assert.equal(f.phases[0].nodes.get(head), tone)
        assert(!f.phases[0].nodes.has('router'))
        assert(!f.phases[0].nodes.has('col-04/certificate'))
        if (tone === 'write') assert(!f.phases[0].nodes.has('active-features'))
      }
    }
  }
  assert(
    buildInference(graph, 'initial')!.phases.every(
      (p) => !p.nodes.has('hier-mid') && !p.nodes.has('hier-global'),
    ),
  )
})

function sampledWrites(f: TrainingFrame) {
  const k2 = node('col-04/k2')
  const pool = node('col-04/pool')
  return {
    neurons: inspectWeights(k2, 'kernel', 0, 'incoming', f)!.rows,
    matrices: poolProjections(graph, pool).map(
      (projection) => inspectPoolProjection(pool, projection, f).columns,
    ),
  }
}

test('the support and batch determine the first write, with settings first affecting shell decisions', () => {
  const writes = new Set<string>()
  for (const candidate of candidates) {
    const rows = rolloutRows.filter((r) => r.candidate === candidate)
    const tracks: { frames: TrainingFrame[] }[] = rows.map((r) =>
      run.details.get(r.id)!,
    )
    const first = tracks.map((t) =>
      t.frames.find((f) => f.event.visual === 'update')!,
    )
    for (const write of first) {
      assert.deepEqual(sampledWrites(write), sampledWrites(first[0]))
      assert.deepEqual(
        trainingContext(frame('rollout'), write).proposal,
        candidate.support,
      )
      assert.equal(trainingContext(frame('rollout'), write).committed, null)
    }
    writes.add(JSON.stringify(sampledWrites(first[0])))
    const [baseline, raised, demotion] = tracks
    assert.strictEqual(baseline, demotion)
    assert.notEqual(rows[0].score, rows[2].score)
    assert.equal(baseline.frames.at(-1)?.state.edits.at(-1)?.kind, 'exchange')
    assert.equal(raised.frames.at(-1)?.state.edits.at(-1)?.kind, 'inhibition')
    assert.deepEqual(
      sampledWrites(baseline.frames.at(-1)!).matrices,
      sampledWrites(raised.frames.at(-1)!).matrices,
    )
  }
  assert.equal(writes.size, candidates.length)
  assert.equal(frame('rollout').state.weightChanges.length, 0)
  assert.equal(frame('commit').state.weightChanges.length, 0)
  assert.deepEqual(rolloutWinner.candidate.support, committedSupport)
})

test('eligibility screens proposals and only the best gain above the audit margin is installed', () => {
  const base = { boundary: 0.62, shell: 0.03 }
  const pair = { slot: 0, specificity: 0.04, boundary: 0.62, shell: 0.025 }
  assert.deepEqual(
    auditExchanges(base, [{ ...pair, specificity: 0.02 }], 0.02, 0.005),
    [],
  )
  const tie = auditExchanges(base, [pair], 0.02, 0.005)[0]
  assert.equal(tie.gain, tie.margin)
  assert(!tie.accepted)
  const narrowWin = auditExchanges(
    base,
    [{ ...pair, boundary: 0.6199 }],
    0.02,
    0.005,
  )
  assert(narrowWin[0].accepted)
  const ranked = auditExchanges(
    base,
    [
      { ...pair, boundary: 0.615 },
      { ...pair, slot: 1, boundary: 0.61 },
    ],
    0.02,
    0.005,
  )
  assert.deepEqual(
    ranked.map((r) => r.accepted),
    [false, true],
  )
  const rejected = frame('demote-reject')
  const installed = frame('demote-commit')
  assert(!rejected.event.audit?.accepted)
  assert(installed.event.audit?.accepted)
  assert.notEqual(rejected.event.edit?.slot, installed.event.edit?.slot)
  assert.equal(rejected.weightChange, null)
  assert.strictEqual(rejected.state, frame('epoch-3:write').state)
  assert.equal(
    installed.state.certificateRevision,
    rejected.state.certificateRevision,
  )
  assert.equal(
    frame('cert-3').state.certificateRevision,
    installed.state.certificateRevision + 1,
  )
  const k2 = node('col-04/k2')
  const winner = inspectWeights(k2, 'kernel', 0, 'incoming', installed)!
  assert.deepEqual(
    winner.selected.after.incoming,
    winner.partner!.before.incoming,
  )
  assert.equal(winner.selected.after.bias, winner.partner!.before.bias)
  assert.equal(
    winner.selected.after.logPrecision,
    winner.partner!.before.logPrecision,
  )
  assert.deepEqual(
    winner.selected.after.recurrent,
    winner.selected.before.recurrent,
  )
  assert.deepEqual(winner.rows[1].before, winner.rows[1].after)
  assert.deepEqual(
    sampledWrites(installed).matrices,
    sampledWrites(rejected).matrices,
  )
})

test('the swap replay follows its own committed support and restores the parent when closed', () => {
  const store = createWorkspaceStore()
  const actions = store.getState()
  actions.setGraph(graph)
  actions.setMode('training')
  actions.seek(frame('swap-preview').start)
  actions.openTrainingDetail('support-audit')
  const context = () => {
    const { training, trainingDetail, timeline } = store.getState()
    const current = trainingFrameAt(training!, timeline.position)
    const replay =
      trainingDetail &&
      trainingFrameAt(
        training!.details.get(trainingDetail.id)!,
        trainingDetail.position,
      )
    return trainingContext(current, replay ?? undefined)
  }
  assert.deepEqual(context().proposal, finalSupport)
  assert(context().support.has('col-09'))
  assert(!context().support.has('col-12'))
  actions.seekTrainingDetail(1)
  assert.deepEqual(context().committed, finalSupport)
  assert(!context().support.has('col-09'))
  assert(context().support.has('col-12'))
  assert.equal(context().preview, null)
  assert.equal(context().at.weightChange, null)
  actions.closeTrainingDetail()
  assert.deepEqual(context().committed, committedSupport)
  assert.equal(context().scope, 'Live training example')
  assert.equal(store.getState().timeline.position, frame('swap-preview').start)
})

test('composer explanations bound tied top-k scores and K stages distinguish settling from depth', () => {
  const attention = explainComponent(graph, node('attention'))
  assert.match(plainText(attention.example!), /limit even when scores tie/)
  assert.match(
    explainComponent(graph, node('composer')).steps!.join(' '),
    /up to k eligible/,
  )
  for (const stage of ['k1', 'k2']) {
    const text = explainComponent(
      graph,
      node('col-04/' + stage),
      graph.columnBank?.columns[4],
    ).steps!.join(' ')
    assert.match(text, /zero/)
    assert.match(text, /settling/)
  }
})
