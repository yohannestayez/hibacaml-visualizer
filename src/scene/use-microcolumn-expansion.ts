import { useEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { useReducedMotion } from 'motion/react'
import { layoutGraph, type SceneLayout } from '@/layout/elk-layout'
import { cutawayDuration, makeLayoutTween } from '@/layout/layout-transition'
import type { Graph } from '@/model/graph-schema'
import type { View } from '@/store/workspace-store'

type Frame = {
  compact: SceneLayout
  layout: SceneLayout
  cameraLayout: SceneLayout | null
  openId: string | null
  reveal: number
}

function collapsed(layout: SceneLayout): Frame {
  return {
    compact: layout,
    layout,
    cameraLayout: null,
    openId: null,
    reveal: 0,
  }
}

export function useMicrocolumnExpansion(
  graph: Graph,
  view: View,
  compact: SceneLayout | null,
  requestedId: string | null,
  attempt = 0,
) {
  const reduced = useReducedMotion()
  const current = useRef<Frame | null>(null)
  const [frame, setFrame] = useState<Frame | null>(null)
  const [failure, setFailure] = useState<{
    compact: SceneLayout
    id: string
    message: string
    attempt: number
  } | null>(null)

  useEffect(() => {
    if (!compact || view.kind !== 'column') return
    const start =
      current.current?.compact === compact
        ? current.current
        : collapsed(compact)
    let cancelled = false
    let tween: gsap.core.Tween | undefined
    const publish = (next: Frame) => {
      current.current = next
      setFrame(next)
    }

    function animate(from: Frame, to: Frame) {
      const duration = cutawayDuration(from.reveal, to.reveal, reduced)
      if (duration === 0 || from.layout === to.layout) {
        publish(to)
        return Promise.resolve()
      }
      return new Promise<void>((resolve) => {
        const blend = makeLayoutTween(from.layout, to.layout)
        const clock = { progress: 0 }
        const openId = to.openId ?? from.openId
        const update = () => {
          const progress = clock.progress
          publish({
            ...to,
            openId,
            reveal: from.reveal + (to.reveal - from.reveal) * progress,
            layout: blend(progress),
          })
        }
        update()
        tween = gsap.to(clock, {
          progress: 1,
          duration,
          ease: 'power2.inOut',
          onUpdate: update,
          onComplete: () => {
            publish(to)
            resolve()
          },
          onInterrupt: resolve,
        })
      })
    }

    async function run() {
      let from = start
      if (from.openId && from.openId !== requestedId) {
        from = collapsed(start.compact)
        await animate(start, from)
      }
      if (cancelled || !requestedId) return
      // Closing first makes a rapid A → B → C sequence open only the latest node.
      const layout = await layoutGraph(graph, view, requestedId)
      if (cancelled) return
      setFailure(null)
      await animate(from, {
        compact: start.compact,
        layout,
        cameraLayout: layout,
        openId: requestedId,
        reveal: 1,
      })
    }

    void run().catch((error: unknown) => {
      if (!cancelled && requestedId) {
        publish(collapsed(compact))
        setFailure({
          compact,
          id: requestedId,
          attempt,
          message:
            error instanceof Error
              ? error.message
              : 'The expanded view could not be laid out.',
        })
      }
    })
    return () => {
      cancelled = true
      tween?.kill()
    }
  }, [compact, graph, reduced, requestedId, view, attempt])

  const shown =
    frame?.compact === compact ? frame : compact ? collapsed(compact) : null
  const error =
    failure?.compact === compact &&
    failure?.id === requestedId &&
    failure?.attempt === attempt
      ? failure.message
      : undefined
  return { shown, error }
}
