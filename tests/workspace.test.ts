import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { loadGraph } from '../src/model/load-graph.ts'
import { connectPlayback } from '../src/store/playback-driver.ts'
import { createWorkspaceStore } from '../src/store/workspace-store.ts'

const source = readFileSync(
  new URL('../src/model/fixtures/round-one.json', import.meta.url),
  'utf8',
)

test('starts on Network in paused Explore with both panels open', () => {
  const store = createWorkspaceStore()
  const state = store.getState()
  assert.deepEqual(state.view, { kind: 'network' })
  assert.equal(state.mode, 'explore')
  assert.deepEqual(state.timeline, { position: 0, isPlaying: false, speed: 1 })
  assert.deepEqual(state.panels, { leftOpen: true, rightOpen: true })
  state.togglePlayback()
  assert(!store.getState().timeline.isPlaying)
})

test('opens the fixture column and preserves its selection when returning to Network', () => {
  const store = createWorkspaceStore()
  const result = loadGraph(source)
  assert(result.ok)
  store.getState().setGraph(result.graph)
  store.getState().openColumn('unknown')
  assert.deepEqual(store.getState().view, { kind: 'network' })
  store.getState().openColumn('column')
  assert.deepEqual(store.getState().view, {
    kind: 'column',
    columnId: 'column',
  })
  store.getState().previewTarget({ nodeId: 'bridge' })
  store.getState().openNetwork()
  assert.deepEqual(store.getState().view, { kind: 'network' })
  assert.equal(store.getState().selectedNodeId, 'column')
  assert.equal(store.getState().hoveredTarget, null)
})

test('mode changes reset the playhead and pause playback', () => {
  const store = createWorkspaceStore()
  loadInference(store)
  store.getState().setMode('inference')
  store.getState().seek(0.25)
  store.getState().togglePlayback()
  store.getState().setMode('training')
  assert.deepEqual(store.getState().timeline, {
    position: 0,
    isPlaying: false,
    speed: 1,
  })
})

test('inference scrubbing stays in bounds and Play restarts from the end', () => {
  const store = createWorkspaceStore()
  loadInference(store)
  store.getState().setMode('inference')
  store.getState().seek(-1)
  assert.equal(store.getState().timeline.position, 0)
  store.getState().step(1)
  assert.equal(store.getState().timeline.position, 0.07)
  store.getState().seek(3)
  assert.equal(store.getState().timeline.position, 1)
  store.getState().togglePlayback()
  assert.equal(store.getState().timeline.position, 0)
  assert.equal(store.getState().timeline.isPlaying, true)
})

test('inference loops with elapsed time carried through and resumes from pause', () => {
  const store = createWorkspaceStore()
  loadInference(store)
  const actions = store.getState()
  actions.setMode('inference')
  actions.togglePlayback()
  actions.advance(16000)
  assert.deepEqual(store.getState().timeline, {
    position: 0,
    isPlaying: true,
    speed: 1,
  })
  actions.advance(36000)
  assert.equal(store.getState().timeline.position, 0.25)
  actions.togglePlayback()
  actions.advance(1000)
  assert.equal(store.getState().timeline.position, 0.25)
  assert.equal(store.getState().timeline.isPlaying, false)
  actions.setSpeed(2)
  actions.togglePlayback()
  actions.advance(8000)
  actions.advance(800)
  assert.deepEqual(store.getState().timeline, {
    position: 0.35,
    isPlaying: true,
    speed: 2,
  })
})

test('training loops from the authored starting checkpoint', () => {
  const store = createWorkspaceStore()
  loadInference(store)
  const actions = store.getState()
  actions.setMode('training')
  actions.setSpeed(2)
  actions.togglePlayback()
  actions.advance(store.getState().training!.durationMs / 2)
  assert.deepEqual(store.getState().timeline, {
    position: 0,
    isPlaying: true,
    speed: 2,
  })
})

test('playback adds one ticker during play and removes it on pause or cleanup', () => {
  const store = createWorkspaceStore()
  loadInference(store)
  type Listener = (time: number, deltaMs: number) => void
  const listeners = new Set<Listener>()
  let added = 0
  const ticker = {
    add: (tick: Listener) => {
      added++
      listeners.add(tick)
    },
    remove: (tick: Listener) => listeners.delete(tick),
  }
  const disconnect = connectPlayback(store, ticker)
  assert.equal(listeners.size, 0)
  store.getState().setMode('inference')
  store.getState().togglePlayback()
  assert.equal(listeners.size, 1)
  for (const tick of listeners) tick(1, 1600)
  assert.equal(store.getState().timeline.position, 0.1)
  for (const tick of listeners) tick(2, 16000)
  assert(store.getState().timeline.isPlaying)
  assert.equal(added, 1)
  store.getState().selectSupport('reserve-example')
  assert.deepEqual(store.getState().timeline, {
    position: 0,
    isPlaying: false,
    speed: 1,
  })
  assert.equal(listeners.size, 0)
  store.getState().togglePlayback()
  store.getState().togglePlayback()
  assert.equal(listeners.size, 0)
  store.getState().togglePlayback()
  disconnect()
  assert.equal(listeners.size, 0)
  store.getState().togglePlayback()
  store.getState().togglePlayback()
  assert.equal(listeners.size, 0)
})

function loadInference(store: ReturnType<typeof createWorkspaceStore>) {
  const result = loadGraph(
    readFileSync(
      new URL(
        '../src/model/fixtures/split-mnist-class-il.json',
        import.meta.url,
      ),
      'utf8',
    ),
  )
  assert(result.ok)
  store.getState().setGraph(result.graph)
}
