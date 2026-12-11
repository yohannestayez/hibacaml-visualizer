import type { WorkspaceStore } from './workspace-store.ts'

type Tick = (time: number, deltaMs: number) => void

export function connectPlayback(
  store: WorkspaceStore,
  ticker: { add: (tick: Tick) => unknown; remove: (tick: Tick) => unknown },
) {
  const tick: Tick = (_time, deltaMs) => store.getState().advance(deltaMs)
  const playing = (state: ReturnType<WorkspaceStore['getState']>) =>
    state.timeline.isPlaying || !!state.trainingDetail?.playing
  const unsubscribe = store.subscribe((state, previous) => {
    if (playing(state) === playing(previous)) return
    if (playing(state)) ticker.add(tick)
    else ticker.remove(tick)
  })
  if (playing(store.getState())) ticker.add(tick)

  return () => {
    unsubscribe()
    ticker.remove(tick)
  }
}
