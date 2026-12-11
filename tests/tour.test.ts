import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { buildInference, phaseAt } from '../src/data/inference.ts'
import {
  inspectPoolProjection,
  poolProjections,
} from '../src/data/pool-weights.ts'
import {
  buildTrainingRun,
  trainingFrameAt,
  type TrainingRun,
} from '../src/data/training/replay.ts'
import { finalSupport, rolloutWinner } from '../src/data/training/teacher.ts'
import { inspectWeights } from '../src/data/weights.ts'
import { loadGraph } from '../src/model/load-graph.ts'
import {
  createWorkspaceStore,
  tourCue,
  tourIsReady,
  visualPosition,
  type WorkspaceStore,
} from '../src/store/workspace-store.ts'
import { buildTour, tourChapters } from '../src/tour/chapters.ts'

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
const training = buildTrainingRun(graph)
assert(training)
const desktop = { leftOpen: true, rightOpen: true }
const mobile = { leftOpen: false, rightOpen: false }

function workspace(panels = desktop, supportId = 'initial') {
  const store = createWorkspaceStore()
  const actions = store.getState()
  actions.setGraph(graph)
  actions.selectSupport(supportId)
  actions.startTour(panels)
  return store
}

function currentStop(store: WorkspaceStore) {
  const tour = store.getState().tour!
  return tour.stops[tour.index]
}

function goTo(store: WorkspaceStore, id: string) {
  const { tour, jumpToTourChapter, moveTour } = store.getState()
  const stop = tour?.stops.find((stop) => stop.id === id)
  assert(stop, id)
  jumpToTourChapter(stop.chapter)
  while (currentStop(store).id !== id) moveTour(1)
}

function ready(store: WorkspaceStore) {
  const { tour, reportTourSurface } = store.getState()
  assert(tour)
  reportTourSurface(tour.revision, 'scene', 'ready')
  reportTourSurface(tour.revision, 'graph', 'ready')
}

function finish(store: WorkspaceStore) {
  ready(store)
  const state = store.getState()
  const cue = tourCue(state.tour!)
  state.togglePlayback()
  state.advance(cue.clip.durationMs + 1)
  assert.equal(visualPosition(store.getState()), cue.clip.end)
  assert.equal(store.getState().timeline.isPlaying, false)
  assert(!store.getState().trainingDetail?.playing)
}

test('all 30 stops and their cues resolve for both bundled supports around Column 04', () => {
  for (const support of ['initial', 'reserve-example']) {
    const inference = buildInference(graph, support)
    assert(inference)
    const tour = buildTour(graph, inference, training)
    assert.equal(tour?.length, 30)
    assert(tour)
    assert.equal(new Set(tour.map(({ id }) => id)).size, 30)
    assert.deepEqual(
      tourChapters.map(
        ({ id }) => tour.filter(({ chapter }) => chapter === id).length,
      ),
      [4, 8, 6, 8, 4],
    )
    const comparison = tour.find(({ id }) => id === 'route-compare')?.comparison
    assert(comparison?.decision.runnerUp)
    assert.deepEqual(
      comparison.decision.winner.entry.support,
      graph.columnBank?.supports.find(({ id }) => id === support)?.nonshared,
    )
    assert.match(tour[7].caption, /4 input-driven · 15 possible offsets/)
    for (const { id, cues } of tour) {
      assert(cues.length > 0, id)
      for (const cue of cues) {
        if (cue.view.kind === 'column')
          assert.equal(cue.view.columnId, 'col-04')
        assert(
          cue.clip.start >= 0 &&
            cue.clip.end <= 1 &&
            cue.clip.start < cue.clip.end,
          id,
        )
        assert.equal(cue.detail?.position ?? cue.position, cue.clip.start)
        if (cue.mode === 'training') {
          const track: Pick<TrainingRun, 'durationMs'> | undefined = cue.detail
            ? training.details.get(cue.detail.id)
            : training
          assert(track)
          assert.equal(cue.clip.durationMs, track.durationMs)
        }
      }
    }
    assert.equal(phaseAt(inference, tour[9].cues[0].clip.end).id, 'pool')
    assert.equal(tour[11].cues[0].clip.end, 1)
  }
})

test('a graph with no Training replay retains the first two chapters', () => {
  const inference = buildInference(graph, 'initial')
  assert(inference)
  assert.equal(buildTour(graph, inference)?.length, 12)
  const incomplete = {
    ...graph,
    nodes: graph.nodes.filter(({ id }) => id !== 'col-04/k2'),
  }
  assert.equal(buildTour(incomplete, inference), null)
  assert.equal(
    buildTour(graph, {
      ...inference,
      phases: inference.phases.filter(({ id }) => id !== 'lateral'),
    }),
    null,
  )
})

test('cues wait for visible layouts, accept a fallback, stop once, and replay', () => {
  const store = workspace()
  const actions = store.getState()
  actions.moveTour(1)
  const revision = store.getState().tour!.revision
  const cue = tourCue(store.getState().tour!)
  actions.reportTourSurface(revision, 'scene', 'fallback')
  assert(!tourIsReady(store.getState().tour!, true))
  actions.togglePlayback()
  assert(!store.getState().timeline.isPlaying)
  actions.reportTourSurface(revision, 'graph', 'ready')
  assert(tourIsReady(store.getState().tour!, true))
  actions.togglePlayback()
  actions.advance(100_000)
  assert.equal(currentStop(store).id, 'input-paths')
  assert.equal(store.getState().timeline.position, cue.clip.end)
  assert(!store.getState().timeline.isPlaying)
  actions.togglePlayback()
  assert.equal(store.getState().timeline.position, cue.clip.start)
  assert(store.getState().timeline.isPlaying)
  actions.moveTour(1)
  actions.reportTourSurface(revision, 'scene', 'ready')
  assert.equal(store.getState().tour?.surfaces.scene, 'loading')
  assert(!store.getState().timeline.isPlaying)
})

test('Back, chapter jumps, and new cues restore the guided workspace atomically', () => {
  const store = workspace(mobile)
  const actions = store.getState()
  actions.jumpToTourChapter('column')
  actions.moveTour(1)
  assert.equal(currentStop(store).id, 'shells')
  assert.equal(store.getState().microcolumn?.detail, 'anatomy')
  actions.selectTourCue(1)
  assert.equal(store.getState().microcolumn?.detail, 'computation')
  assert.deepEqual(store.getState().panels, mobile)
  assert.equal(store.getState().selectedNodeId, 'col-04/k2')
  actions.moveTour(1)
  assert.equal(store.getState().microcolumn?.channel, 0)
  assert.equal(store.getState().weightTarget?.kind, 'neuron')
  finish(store)
  actions.moveTour(-1)
  assert.equal(store.getState().microcolumn?.detail, 'anatomy')
  assert.equal(store.getState().weightTarget, null)
  actions.jumpToTourChapter('teacher')
  assert.equal(store.getState().mode, 'training')
  assert.equal(store.getState().view.kind, 'network')
  assert.equal(store.getState().panels.rightOpen, true)
  assert.equal(store.getState().selectedNodeId, 'teacher/audit')
  actions.jumpToTourChapter('support')
  assert.equal(store.getState().mode, 'inference')
  assert.equal(store.getState().trainingDetail, null)
})

test('inspection pauses inference and detail clips, and trial replay keeps the live parent fixed', () => {
  const store = workspace()
  const actions = store.getState()
  goTo(store, 'shells')
  ready(store)
  actions.togglePlayback()
  actions.selectShell('col-04/k2', 'tier2')
  assert(!store.getState().timeline.isPlaying)
  goTo(store, 'trial')
  const before = store.getState()
  assert.equal(before.trainingDetail?.id, rolloutWinner.id)
  const parent = trainingFrameAt(training, before.timeline.position)
  assert.equal(parent.event.id, 'rollout')
  assert.equal(parent.state.committed, null)
  finish(store)
  const after = store.getState()
  assert.equal(after.timeline.position, before.timeline.position)
  assert.equal(trainingFrameAt(training, after.timeline.position), parent)
  const track = training.details.get(rolloutWinner.id)!
  const trial = trainingFrameAt(track, after.trainingDetail!.position)
  assert.equal(trial.event.id, `${rolloutWinner.id}:score`)
  assert(trial.state.weightChanges.some(({ kind }) => kind === 'update'))
  assert.equal(parent.state.weightChanges.length, 0)
  actions.togglePlayback()
  assert.equal(store.getState().trainingDetail?.position, 0)
  actions.selectNode('output')
  assert(!store.getState().trainingDetail?.playing)
  actions.moveTour(1)
  assert.equal(
    trainingFrameAt(track, store.getState().trainingDetail!.position).event.id,
    `${rolloutWinner.id}:score`,
  )
})

test('guided weight comparisons follow the proposal, applied write, and shell edit', () => {
  const store = workspace()
  const actions = store.getState()
  goTo(store, 'neuron-write')
  const { microcolumn } = store.getState()
  assert(microcolumn && microcolumn.channel !== null)
  const neuron = graph.nodes.find(({ id }) => id === microcolumn.nodeId)!
  const sampleNeuron = () =>
    inspectWeights(
      neuron,
      microcolumn.shell,
      microcolumn.channel!,
      'incoming',
      trainingFrameAt(training, store.getState().timeline.position),
    )!.selected
  const before = sampleNeuron()
  assert.deepEqual(before.before, before.after)
  finish(store)
  assert.notDeepEqual(sampleNeuron().before, sampleNeuron().after)

  actions.moveTour(1)
  const target = store.getState().weightTarget
  assert.equal(target?.kind, 'pool')
  assert(target?.kind === 'pool')
  const pool = graph.nodes.find(({ id }) => id === target.nodeId)!
  const projection = poolProjections(graph, pool).find(
    ({ inputId }) => inputId === target.inputId,
  )!
  const samplePool = () =>
    inspectPoolProjection(
      pool,
      projection,
      trainingFrameAt(training, store.getState().timeline.position),
    )
  assert.equal(projection.label, 'K₂')
  assert.equal(samplePool().changed, false)
  finish(store)
  assert.equal(store.getState().weightTarget, target)
  assert.equal(samplePool().changed, true)
  goTo(store, 'promote')
  actions.selectTourCue(1)
  assert.equal(store.getState().trainingDetail, null)
  assert.equal(
    trainingFrameAt(training, store.getState().timeline.position).event.id,
    'promote',
  )
  assert.equal(samplePool().changed, false)
})

test('the final Router demo reads acquired prototypes and reaches the saved support', () => {
  const store = workspace()
  goTo(store, 'fit')
  const actions = store.getState()
  assert.equal(store.getState().trainingDetail?.id, 'centroid-fit')
  finish(store)
  actions.selectTourCue(1)
  const saved = trainingFrameAt(training, store.getState().timeline.position)
  assert.equal(saved.event.id, 'append')
  assert.deepEqual(saved.state.bank.at(-1)?.support, finalSupport)
  actions.moveTour(1)
  finish(store)
  const detail = store.getState().trainingDetail!
  const route = trainingFrameAt(
    training.details.get(detail.id)!,
    detail.position,
  )
  assert.equal(route.event.id, 'route')
  assert.deepEqual(route.event.preview, saved.state.bank.at(-1)?.support)
  assert(route.preview?.has('col-00'))
})

test('exit pauses either cursor and restores free playback, and manual overrides exit the tour', () => {
  const store = workspace()
  const actions = store.getState()
  goTo(store, 'trial')
  ready(store)
  actions.togglePlayback()
  actions.advance(300)
  const { view, timeline, trainingDetail } = store.getState()
  actions.endTour()
  assert.equal(store.getState().tour, null)
  assert.equal(store.getState().view, view)
  assert.equal(store.getState().timeline.position, timeline.position)
  assert.equal(
    store.getState().trainingDetail?.position,
    trainingDetail?.position,
  )
  assert.equal(store.getState().trainingDetail?.playing, false)
  actions.togglePlayback()
  actions.advance(training.durationMs + 10)
  assert(store.getState().timeline.isPlaying)
  actions.startTour(desktop)
  actions.selectSupport('reserve-example')
  assert.equal(store.getState().tour, null)
  actions.startTour(desktop)
  actions.seek(0.35)
  assert.equal(store.getState().tour, null)
  assert.equal(store.getState().timeline.position, 0.35)
  actions.startTour(desktop)
  actions.openColumn('col-04')
  assert.equal(store.getState().tour, null)
  assert.deepEqual(store.getState().view, {
    kind: 'column',
    columnId: 'col-04',
  })
})
