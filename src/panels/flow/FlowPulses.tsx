import { ViewportPortal } from '@xyflow/react'
import { useEffect, useMemo, useRef } from 'react'
import { signalProgress, toneColors, type Phase } from '@/data/inference'
import type { Point } from '@/layout/elk-layout'
import { distances, sample } from '@/layout/layout-transition'
import { workspaceStore } from '@/store/use-workspace'
import { visualPosition } from '@/store/workspace-store'
import type { DiagramEdge } from './FlowElements'

export function FlowPulses({
  phase,
  edges,
}: {
  phase: Phase
  edges: DiagramEdge[]
}) {
  const elements = useRef(new Map<string, SVGCircleElement>())
  const pulses = useMemo(
    () =>
      edges.flatMap(({ id, data }) => {
        if (!data?.signal) return []
        const source = data.wire.paths.at(-1)
        if (!source?.length) return []
        const points: Point[] = source.map(({ x, y }) => [x, y, 0])
        return [
          { id, points, stations: distances(points), signal: data.signal },
        ]
      }),
    [edges],
  )

  useEffect(() => {
    if (!pulses.length) return
    function update(position: number) {
      for (const { id, points, stations, signal } of pulses) {
        const el = elements.current.get(id)
        if (!el) continue
        const progress = signalProgress(phase, signal, position)
        el.style.visibility = progress === undefined ? 'hidden' : 'visible'
        if (progress === undefined) continue
        const [x, y] = sample(points, stations, progress)
        el.setAttribute('cx', String(x))
        el.setAttribute('cy', String(y))
      }
    }
    update(visualPosition(workspaceStore.getState()))
    return workspaceStore.subscribe((state, previous) => {
      if (visualPosition(state) !== visualPosition(previous))
        update(visualPosition(state))
    })
  }, [phase, pulses])

  return (
    <ViewportPortal>
      <svg className="flow-pulses" aria-hidden="true">
        {pulses.map(({ id, signal }) => (
          <circle
            key={id}
            visibility="hidden"
            r={signal.tone === 'offset' ? 2 : 3}
            fill={toneColors[signal.tone]}
            ref={(el) => {
              if (el) elements.current.set(id, el)
              else elements.current.delete(id)
            }}
          />
        ))}
      </svg>
    </ViewportPortal>
  )
}
