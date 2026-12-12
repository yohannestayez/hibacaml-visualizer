import { useMemo } from 'react'
import {
  trainingContext,
  trainingFrameAt,
  trainingPhaseAt,
} from '@/data/training/replay'
import { activeColumns } from '@/model/column-bank'
import type { Graph } from '@/model/graph-schema'
import { useInference } from './use-inference'
import { useWorkspace } from './use-workspace'
import { visualPosition } from './workspace-store'

export function useTraining() {
  const run = useWorkspace((state) =>
    state.mode === 'training' ? state.training : null,
  )
  const main = useWorkspace((state) =>
    state.mode === 'training' && state.training
      ? trainingFrameAt(state.training, state.timeline.position)
      : null,
  )
  const detail = useWorkspace((state) =>
    state.mode === 'training' && state.trainingDetail && state.training
      ? state.training.details.get(state.trainingDetail.id)
      : undefined,
  )
  const at = useWorkspace((state) =>
    detail && state.trainingDetail
      ? trainingFrameAt(detail, state.trainingDetail.position)
      : main,
  )
  const phase = useWorkspace((state) =>
    at ? trainingPhaseAt(at, visualPosition(state)) : undefined,
  )
  const context = useMemo(
    () =>
      main
        ? trainingContext(main, detail ? (at ?? undefined) : undefined)
        : null,
    [main, detail, at],
  )
  return { run, main, detail, at, phase, context }
}

export function usePlaybackVisuals(graph: Graph) {
  const ordinary = useInference()
  const training = useTraining()
  const supportId = useWorkspace((state) => state.supportId)
  const example = useMemo(
    () => activeColumns(graph, supportId),
    [graph, supportId],
  )
  return training.context
    ? {
        inference: training.context.at.illustration,
        phase: training.phase,
        complete: false,
        pendingSupport: false,
        support: training.context.support,
        preview: training.context.preview,
        training,
      }
    : { ...ordinary, support: example, preview: null, training }
}
