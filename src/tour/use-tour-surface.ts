import { useEffect } from 'react'
import { useWorkspace, workspaceStore } from '@/store/use-workspace'
import type { TourSurface, TourSurfaceStatus } from '@/store/workspace-store'

export function useTourSurface(
  surface: TourSurface,
  status: TourSurfaceStatus,
) {
  const revision = useWorkspace((state) => state.tour?.revision)
  useEffect(() => {
    if (revision === undefined) return
    const report = workspaceStore.getState().reportTourSurface
    report(revision, surface, status)
    return () => report(revision, surface, 'loading')
  }, [revision, surface, status])
}
