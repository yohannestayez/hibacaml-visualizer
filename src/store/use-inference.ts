import { phaseAt } from '@/data/inference'
import { useWorkspace } from './use-workspace'

export function useInference() {
  const inference = useWorkspace((state) =>
    state.mode === 'inference' ? state.inference : null,
  )
  const phase = useWorkspace((state) =>
    state.mode === 'inference' && state.inference
      ? phaseAt(state.inference, state.timeline.position)
      : undefined,
  )
  const complete = useWorkspace(
    (state) => state.mode === 'inference' && state.timeline.position === 1,
  )
  return {
    inference,
    phase,
    complete,
    pendingSupport: phase?.id === 'image' || phase?.id === 'route',
  }
}
