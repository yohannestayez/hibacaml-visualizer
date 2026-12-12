import { createStore } from 'zustand/vanilla'
import type { Mode } from '../data/preview-sequences.ts'
import {
  buildInference,
  inferenceDurationMs,
  stepInference,
  type Inference,
} from '../data/inference.ts'
import type { Graph } from '../model/graph-schema.ts'
import { physicalColumns } from '../model/column-bank.ts'
import {
  microcolumnKind,
  microcolumnShells,
  type MicrocolumnView,
  type ShellId,
} from '../model/microcolumn.ts'
import {
  buildTour,
  type TourChapterId,
  type TourStop,
} from '../tour/chapters.ts'
import {
  buildTrainingRun,
  stepTraining,
  trainingDetailAt,
  trainingFrameAt,
  type SceneTarget,
  type TrainingRun,
} from '../data/training/replay.ts'

export type View = { kind: 'network' } | { kind: 'column'; columnId: string }
export type Panels = { leftOpen: boolean; rightOpen: boolean }
export type PlaybackSpeed = 0.5 | 1 | 1.5 | 2
export const playbackSpeeds: readonly PlaybackSpeed[] = [0.5, 1, 1.5, 2]

type Timeline = {
  position: number
  isPlaying: boolean
  speed: PlaybackSpeed
}

export type MicrocolumnFocus = {
  nodeId: string
  shell: ShellId
  detail: MicrocolumnView
  channel: number | null
}

export type HoverTarget = {
  nodeId: string
  shell?: ShellId
  channel?: number
  source?: 'keyboard'
  owner?: 'flow'
}

export type FocusRequest =
  | { kind: 'node'; nodeId: string }
  | { kind: 'frame' }
  | { kind: 'frame-nodes'; nodeIds: readonly string[] }

export type WeightTarget = {
  nodeId: string
  restoreInspector?: boolean
  tourStopId?: string
} & ({ kind: 'neuron' } | { kind: 'pool'; inputId: string })

export type TourSurface = 'scene' | 'graph'
export type TourSurfaceStatus = 'loading' | 'ready' | 'fallback'
type Tour = {
  stops: readonly TourStop[]
  index: number
  cueIndex: number
  desktop: boolean
  revision: number
  surfaces: Record<TourSurface, TourSurfaceStatus>
}

function samePreview(a: HoverTarget | null, b: HoverTarget) {
  return (
    a?.nodeId === b.nodeId &&
    a.shell === b.shell &&
    a.channel === b.channel &&
    a.source === b.source &&
    a.owner === b.owner
  )
}

type WorkspaceState = {
  graph: Graph | null
  supportId: string | null
  inference: Inference | null
  training: TrainingRun | null
  trainingDetail: { id: string; position: number; playing: boolean } | null
  openTrainingDetail: (id: string) => void
  closeTrainingDetail: () => void
  playTrainingDetail: () => void
  seekTrainingDetail: (position: number) => void
  inspectTrainingTarget: (target: SceneTarget) => void
  selectedNodeId: string | null
  hoveredTarget: HoverTarget | null
  focusRequest: FocusRequest | null
  view: View
  microcolumn: MicrocolumnFocus | null
  mode: Mode
  timeline: Timeline
  panels: Panels
  weightTarget: WeightTarget | null
  setWeightTarget: (target: WeightTarget | null) => void
  tour: Tour | null
  startTour: (panels: Panels) => void
  moveTour: (direction: -1 | 1) => void
  jumpToTourChapter: (chapter: TourChapterId) => void
  selectTourCue: (index: number) => void
  endTour: () => void
  reportTourSurface: (
    revision: number,
    surface: TourSurface,
    status: TourSurfaceStatus,
  ) => void
  setGraph: (graph: Graph) => void
  selectSupport: (id: string) => void
  openNetwork: () => void
  openColumn: (id: string) => void
  toggleMicrocolumn: (id: string) => void
  closeMicrocolumn: () => void
  selectShell: (id: string, shell: ShellId) => void
  selectSlot: (id: string, shell: ShellId, channel: number) => void
  setMicrocolumnView: (detail: MicrocolumnView) => void
  selectNode: (id: string | null) => void
  previewTarget: (target: HoverTarget) => void
  clearPreview: (target?: HoverTarget) => void
  frameView: () => void
  setMode: (mode: Mode) => void
  setPanelOpen: (panel: keyof Panels, open: boolean) => void
  togglePlayback: () => void
  setSpeed: (speed: PlaybackSpeed) => void
  seek: (position: number) => void
  step: (direction: -1 | 1) => void
  advance: (milliseconds: number) => void
}

export function visualPosition(state: WorkspaceState) {
  return state.mode === 'training' && state.trainingDetail
    ? state.trainingDetail.position
    : state.timeline.position
}

export function tourIsReady(tour: Tour, leftOpen: boolean) {
  return (
    tour.surfaces.scene !== 'loading' &&
    (!leftOpen || tour.surfaces.graph !== 'loading')
  )
}

export function tourCue(tour: Pick<Tour, 'stops' | 'index' | 'cueIndex'>) {
  return tour.stops[tour.index].cues[tour.cueIndex]
}

function pausePlayback(state: WorkspaceState) {
  return {
    timeline: { ...state.timeline, isPlaying: false },
    trainingDetail: state.trainingDetail && {
      ...state.trainingDetail,
      playing: false,
    },
  }
}

function leaveTour(state: WorkspaceState): Partial<WorkspaceState> {
  return state.tour
    ? {
        tour: null,
        focusRequest: null,
        ...pausePlayback(state),
      }
    : {}
}

function pauseForInspection(state: WorkspaceState, changed: boolean) {
  return state.tour &&
    changed &&
    (state.timeline.isPlaying || state.trainingDetail?.playing)
    ? pausePlayback(state)
    : {}
}

// Selection opens the dock on desktop. Touch users can keep navigating
// the model with the Inspector drawer closed.
function inspectSelection(state: WorkspaceState) {
  if (state.panels.rightOpen || state.tour) return {}
  if (
    typeof window !== 'undefined' &&
    !window.matchMedia('(min-width: 1024px)').matches
  )
    return {}
  return { panels: { ...state.panels, rightOpen: true } }
}

function enterTourCue(
  state: WorkspaceState,
  position: Pick<Tour, 'stops' | 'index' | 'cueIndex' | 'desktop'>,
  revision: number,
): Partial<WorkspaceState> {
  const cue = tourCue(position)
  const view =
    state.view.kind === cue.view.kind &&
    (state.view.kind === 'network' ||
      (cue.view.kind === 'column' && state.view.columnId === cue.view.columnId))
      ? state.view
      : cue.view
  return {
    mode: cue.mode,
    tour: {
      ...position,
      revision,
      surfaces: { scene: 'loading', graph: 'loading' },
    },
    panels: {
      leftOpen: position.desktop,
      rightOpen: !cue.weights && (position.desktop || !!cue.inspector),
    },
    view,
    selectedNodeId: cue.selectedNodeId,
    hoveredTarget: null,
    microcolumn: cue.microcolumn ?? null,
    focusRequest: cue.focus,
    weightTarget: cue.weights
      ? {
          ...cue.weights,
          restoreInspector: position.desktop,
          tourStopId: position.stops[position.index].id,
        }
      : null,
    trainingDetail: cue.detail ? { ...cue.detail, playing: false } : null,
    timeline: {
      ...state.timeline,
      position: cue.position,
      isPlaying: false,
    },
  }
}

export function createWorkspaceStore(
  panels: Panels = { leftOpen: true, rightOpen: false },
) {
  const timeline: Timeline = { position: 0, isPlaying: false, speed: 1 }
  let tourRevision = 0
  return createStore<WorkspaceState>()((set, get) => ({
    graph: null,
    supportId: null,
    inference: null,
    training: null,
    trainingDetail: null,
    selectedNodeId: null,
    hoveredTarget: null,
    focusRequest: null,
    view: { kind: 'network' },
    microcolumn: null,
    mode: 'explore',
    timeline,
    panels,
    weightTarget: null,
    setWeightTarget: (weightTarget) =>
      set((state) => {
        if (state.weightTarget && weightTarget) return { weightTarget }
        const restoreInspector =
          state.panels.rightOpen || !!state.weightTarget?.restoreInspector
        return {
          weightTarget: weightTarget
            ? { ...weightTarget, restoreInspector }
            : null,
          panels: {
            ...state.panels,
            rightOpen: !weightTarget && restoreInspector,
          },
        }
      }),
    tour: null,
    openTrainingDetail: (id) => {
      const state = get()
      const { mode, training, timeline } = state
      if (
        mode !== 'training' ||
        !training ||
        !trainingDetailAt(
          training,
          trainingFrameAt(training, timeline.position),
          id,
        )
      )
        return
      set({
        ...leaveTour(state),
        trainingDetail: { id, position: 0, playing: false },
        timeline: { ...timeline, isPlaying: false },
      })
    },
    closeTrainingDetail: () =>
      set({ ...leaveTour(get()), trainingDetail: null }),
    playTrainingDetail: () => {
      const { trainingDetail, tour, togglePlayback } = get()
      if (tour) {
        togglePlayback()
        return
      }
      if (!trainingDetail) return
      set({
        trainingDetail: {
          ...trainingDetail,
          position: trainingDetail.position === 1 ? 0 : trainingDetail.position,
          playing: !trainingDetail.playing,
        },
      })
    },
    seekTrainingDetail: (position) => {
      const { trainingDetail } = get()
      if (!trainingDetail || !Number.isFinite(position)) return
      set({
        ...leaveTour(get()),
        trainingDetail: {
          ...trainingDetail,
          position: Math.max(0, Math.min(position, 1)),
          playing: false,
        },
      })
    },
    inspectTrainingTarget: ({ nodeId, shell, slot }) => {
      const { graph, mode, timeline, trainingDetail } = get()
      if (mode !== 'training') return
      const node = graph?.nodes.find(({ id }) => id === nodeId)
      if (!node) return
      const column = graph?.columnBank?.columns.find(
        ({ id }) => id === node.group,
      )
      if (!column) return
      const slice = microcolumnShells(node).find((entry) => entry.id === shell)
      const channel =
        slice && slot !== undefined && slot >= 0 && slot < slice.width
          ? slice.start + slot
          : null
      set({
        ...leaveTour(get()),
        weightTarget: null,
        view: { kind: 'column', columnId: column.id },
        selectedNodeId: nodeId,
        hoveredTarget: null,
        focusRequest: { kind: 'node', nodeId },
        microcolumn:
          shell && microcolumnKind(node.visual)
            ? { nodeId, shell, detail: 'anatomy', channel }
            : null,
        timeline: { ...timeline, isPlaying: false },
        trainingDetail: trainingDetail && { ...trainingDetail, playing: false },
      })
    },
    startTour: (nextPanels) => {
      const state = get()
      if (!state.graph || !state.inference || state.tour) return
      const stops = buildTour(state.graph, state.inference, state.training)
      if (stops)
        set(
          enterTourCue(
            state,
            { stops, index: 0, cueIndex: 0, desktop: nextPanels.leftOpen },
            ++tourRevision,
          ),
        )
    },
    moveTour: (direction) => {
      const state = get()
      const { tour } = state
      if (!tour || (direction !== -1 && direction !== 1)) return
      const index = tour.index + direction
      if (tour.stops[index])
        set(
          enterTourCue(state, { ...tour, index, cueIndex: 0 }, ++tourRevision),
        )
    },
    jumpToTourChapter: (chapter) => {
      const state = get()
      const { tour } = state
      const index =
        tour?.stops.findIndex((stop) => stop.chapter === chapter) ?? -1
      if (tour && index >= 0)
        set(
          enterTourCue(state, { ...tour, index, cueIndex: 0 }, ++tourRevision),
        )
    },
    selectTourCue: (cueIndex) => {
      const state = get()
      const { tour } = state
      if (
        tour &&
        tour.cueIndex !== cueIndex &&
        tour.stops[tour.index].cues[cueIndex]
      )
        set(enterTourCue(state, { ...tour, cueIndex }, ++tourRevision))
    },
    endTour: () => {
      const state = get()
      if (state.tour) set(leaveTour(state))
    },
    reportTourSurface: (revision, surface, status) => {
      const { tour } = get()
      if (
        !tour ||
        tour.revision !== revision ||
        tour.surfaces[surface] === status
      )
        return
      set({
        tour: { ...tour, surfaces: { ...tour.surfaces, [surface]: status } },
      })
    },
    setGraph: (graph) => {
      const supportId = graph.columnBank?.defaultSupportId ?? null
      set({
        graph,
        supportId,
        inference: buildInference(graph, supportId),
        training: buildTrainingRun(graph),
        trainingDetail: null,
        weightTarget: null,
        selectedNodeId: null,
        hoveredTarget: null,
        focusRequest: null,
        view: { kind: 'network' },
        microcolumn: null,
        mode: 'explore',
        tour: null,
        timeline,
      })
    },
    selectSupport: (id) => {
      const { graph, mode, supportId, timeline } = get()
      if (
        !graph ||
        id === supportId ||
        !graph.columnBank?.supports.some((support) => support.id === id)
      )
        return
      set({
        ...leaveTour(get()),
        supportId: id,
        inference: buildInference(graph, id),
        ...(mode === 'inference'
          ? { timeline: { ...timeline, position: 0, isPlaying: false } }
          : {}),
      })
    },
    openNetwork: () =>
      set({
        ...leaveTour(get()),
        weightTarget: null,
        view: { kind: 'network' },
        hoveredTarget: null,
        focusRequest: null,
        microcolumn: null,
      }),
    openColumn: (id) => {
      const { graph, view } = get()
      if (!graph || !physicalColumns(graph).some((column) => column.id === id))
        return
      if (view.kind === 'column' && view.columnId === id) return
      set({
        ...leaveTour(get()),
        ...inspectSelection(get()),
        weightTarget: null,
        view: { kind: 'column', columnId: id },
        selectedNodeId: id,
        hoveredTarget: null,
        focusRequest: null,
        microcolumn: null,
      })
    },
    toggleMicrocolumn: (id) => {
      const { graph, view, microcolumn } = get()
      if (!graph || view.kind !== 'column') return
      const node = graph.nodes.find(
        (entry) => entry.id === id && entry.group === view.columnId,
      )
      if (!node || !microcolumnKind(node.visual)) return
      const closing = microcolumn?.nodeId === id
      set({
        ...(!closing && inspectSelection(get())),
        ...leaveTour(get()),
        weightTarget: null,
        selectedNodeId: id,
        hoveredTarget: null,
        focusRequest: closing ? null : { kind: 'node', nodeId: id },
        microcolumn: closing
          ? null
          : { nodeId: id, shell: 'kernel', detail: 'anatomy', channel: null },
      })
    },
    closeMicrocolumn: () => {
      const open = get().microcolumn
      if (open)
        set({
          ...leaveTour(get()),
          weightTarget: null,
          microcolumn: null,
          selectedNodeId: open.nodeId,
          hoveredTarget: null,
          focusRequest: null,
        })
    },
    selectShell: (id, shell) => {
      const state = get()
      const open = state.microcolumn
      if (open?.nodeId === id)
        set({
          ...pauseForInspection(
            state,
            open.shell !== shell || open.channel !== null,
          ),
          ...inspectSelection(state),
          weightTarget: null,
          microcolumn: { ...open, shell, channel: null },
          selectedNodeId: id,
        })
    },
    selectSlot: (id, shell, channel) => {
      const { graph, microcolumn, weightTarget } = get()
      if (microcolumn?.nodeId !== id || !Number.isInteger(channel)) return
      const node = graph?.nodes.find((entry) => entry.id === id)
      const slice =
        node && microcolumnShells(node).find((entry) => entry.id === shell)
      if (!slice || channel < slice.start || channel >= slice.end) return
      set({
        ...pauseForInspection(
          get(),
          microcolumn.shell !== shell || microcolumn.channel !== channel,
        ),
        ...(!weightTarget && inspectSelection(get())),
        weightTarget:
          weightTarget?.kind === 'neuron' && weightTarget.nodeId === id
            ? weightTarget
            : null,
        microcolumn: { ...microcolumn, shell, channel },
        selectedNodeId: id,
      })
    },
    setMicrocolumnView: (detail) => {
      const open = get().microcolumn
      if (open && open.detail !== detail)
        set({ microcolumn: { ...open, detail } })
    },
    selectNode: (id) => {
      const state = get()
      if (id === null || state.graph?.nodes.some((node) => node.id === id))
        set({
          ...pauseForInspection(state, state.selectedNodeId !== id),
          ...(id &&
            id !== state.weightTarget?.nodeId &&
            inspectSelection(state)),
          weightTarget:
            state.weightTarget?.nodeId === id ? state.weightTarget : null,
          selectedNodeId: id,
          focusRequest: id === null ? null : { kind: 'node', nodeId: id },
        })
    },
    previewTarget: (target) => {
      const { graph, hoveredTarget, microcolumn } = get()
      if (samePreview(hoveredTarget, target)) return
      if (target.shell !== undefined && microcolumn?.nodeId !== target.nodeId)
        return
      if (graph?.nodes.some((node) => node.id === target.nodeId))
        set({ hoveredTarget: target })
    },
    clearPreview: (target) => {
      const current = get().hoveredTarget
      if (current && (!target || samePreview(current, target)))
        set({ hoveredTarget: null })
    },
    frameView: () => set({ focusRequest: { kind: 'frame' } }),
    setMode: (mode) => {
      if (get().mode !== mode) {
        set((state) => ({
          ...leaveTour(state),
          mode,
          trainingDetail: null,
          ...(mode === 'training' && state.training
            ? {
                view: { kind: 'network' },
                ...inspectSelection(state),
                weightTarget: null,
                microcolumn: null,
                selectedNodeId: 'teacher',
                hoveredTarget: null,
                focusRequest: { kind: 'frame' },
              }
            : {}),
          timeline: { ...state.timeline, position: 0, isPlaying: false },
        }))
      }
    },
    setPanelOpen: (panel, open) =>
      set((state) => ({
        panels: { ...state.panels, [panel]: open },
        ...(panel === 'rightOpen' && !open && !state.tour && !state.weightTarget
          ? { trainingDetail: null }
          : {}),
      })),
    togglePlayback: () => {
      const {
        mode,
        timeline,
        inference,
        training,
        tour,
        panels,
        trainingDetail,
      } = get()
      if (
        mode === 'explore' ||
        (mode === 'inference' && !inference) ||
        (mode === 'training' && !training)
      )
        return
      if (tour) {
        const { clip, detail } = tourCue(tour)
        const playing = detail ? trainingDetail?.playing : timeline.isPlaying
        if (!playing && !tourIsReady(tour, panels.leftOpen)) return
        if (detail && trainingDetail) {
          set({
            trainingDetail: {
              ...trainingDetail,
              position:
                trainingDetail.position >= clip.end
                  ? clip.start
                  : trainingDetail.position,
              playing: !playing,
            },
          })
          return
        }
        set({
          timeline: {
            ...timeline,
            position:
              timeline.position >= clip.end ? clip.start : timeline.position,
            isPlaying: !timeline.isPlaying,
          },
        })
        return
      }
      set({
        trainingDetail: null,
        timeline: {
          ...timeline,
          position: timeline.position === 1 ? 0 : timeline.position,
          isPlaying: !timeline.isPlaying,
        },
      })
    },
    setSpeed: (speed) =>
      set((state) => ({ timeline: { ...state.timeline, speed } })),
    seek: (position) => {
      const { mode, inference, training } = get()
      if (
        !Number.isFinite(position) ||
        mode === 'explore' ||
        (mode === 'inference' && !inference) ||
        (mode === 'training' && !training)
      )
        return
      set((state) => ({
        ...leaveTour(state),
        trainingDetail: null,
        timeline: {
          ...state.timeline,
          position: Math.max(0, Math.min(1, position)),
          isPlaying: false,
        },
      }))
    },
    step: (direction) => {
      const { mode, timeline, seek, inference, training } = get()
      if (mode === 'inference' && inference) {
        const next = stepInference(inference, timeline.position, direction)
        if (next !== undefined) seek(next)
        return
      }
      if (mode === 'training' && training) {
        const next = stepTraining(training, timeline.position, direction)
        if (next !== undefined) seek(next)
      }
    },
    advance: (milliseconds) => {
      const { mode, timeline, tour, training, trainingDetail } = get()
      if (!Number.isFinite(milliseconds) || milliseconds <= 0) return
      const clip = tour && tourCue(tour).clip
      if (mode === 'training' && training && trainingDetail?.playing) {
        const detail = training.details.get(trainingDetail.id)
        if (!detail) return
        const end = clip?.end ?? 1
        const position = Math.min(
          end,
          trainingDetail.position +
            (milliseconds * timeline.speed) /
              (clip?.durationMs ?? detail.durationMs),
        )
        set({
          trainingDetail: {
            ...trainingDetail,
            position,
            playing: position < end,
          },
        })
        return
      }
      if (!timeline.isPlaying) return
      const duration =
        clip?.durationMs ??
        (mode === 'inference' ? inferenceDurationMs : training?.durationMs)
      if (!duration) return
      const next =
        timeline.position + (milliseconds / duration) * timeline.speed
      if (clip) {
        set({
          timeline: {
            ...timeline,
            position: Math.min(next, clip.end),
            isPlaying: next < clip.end,
          },
        })
        return
      }
      const position = next % 1
      set({
        timeline: { ...timeline, position, isPlaying: true },
      })
    },
  }))
}

export type WorkspaceStore = ReturnType<typeof createWorkspaceStore>
