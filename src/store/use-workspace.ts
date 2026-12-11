import { useStore } from 'zustand'
import { createWorkspaceStore, type WorkspaceStore } from './workspace-store.ts'

const desktop =
  typeof window === 'undefined' ||
  window.matchMedia('(min-width: 1024px)').matches
export const workspaceStore = createWorkspaceStore({
  leftOpen: desktop,
  rightOpen: desktop,
})

export function useWorkspace<T>(
  select: (state: ReturnType<WorkspaceStore['getState']>) => T,
) {
  return useStore(workspaceStore, select)
}
