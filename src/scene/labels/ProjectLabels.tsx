import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Vector3 } from 'three'
import type { SceneBlock, SceneLabel } from '@/layout/elk-layout'
import type { Tone } from '@/data/inference'

type LabelRefs = RefObject<Map<string, HTMLSpanElement>>
export type Label = SceneLabel & {
  selected?: boolean
  hovered?: boolean
  column?: boolean
  tower?: boolean
  size?: number
  muted?: boolean
  group?: boolean
  color?: string
  cue?: Tone
}

export function ProjectLabels({
  labels,
  elements,
  blocks,
}: {
  blocks: SceneBlock[]
  labels: Label[]
  elements: LabelRefs
}) {
  const point = useRef(new Vector3())
  const canvas = useThree((state) => state.gl.domElement)
  const invalidate = useThree((state) => state.invalidate)
  const reserved = useRef<
    { left: number; top: number; right: number; bottom: number }[]
  >([])

  useEffect(() => {
    const frame = canvas.closest('.scene-frame')
    if (!frame) return
    const overlays = Array.from(
      frame.querySelectorAll(
        '.scene-heading > *, .frame-view, .scene-controls',
      ),
    )
    function measure() {
      const area = canvas.getBoundingClientRect()
      reserved.current = overlays.map((overlay) => {
        const rect = overlay.getBoundingClientRect()
        return {
          left: rect.left - area.left - 4,
          top: rect.top - area.top - 4,
          right: rect.right - area.left + 4,
          bottom: rect.bottom - area.top + 4,
        }
      })
      invalidate()
    }
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    for (const overlay of overlays) observer.observe(overlay)
    measure()
    return () => observer.disconnect()
  }, [canvas, invalidate])
  const ordered = useMemo(() => {
    const priority = (label: Label) =>
      label.selected || label.hovered
        ? 5
        : label.group || label.id.startsWith('cutaway-')
          ? 4
          : label.cue
            ? 3
            : label.tower
              ? 0
              : 2
    return [...labels].sort((a, b) => priority(b) - priority(a))
  }, [labels])
  useFrame(({ camera, size }) => {
    const obstacles = blocks.map(
      ({ node, position: [x, y, z], size: [width, height, depth] }) => {
        const center = point.current.set(x, y + height / 2, z)
        const scale = size.height / (center.distanceTo(camera.position) * 0.73)
        const projected = center.project(camera)
        return {
          id: node.id,
          x: ((projected.x + 1) * size.width) / 2,
          y: ((1 - projected.y) * size.height) / 2,
          halfWidth: scale * width * 0.42,
          halfHeight: scale * (height * 0.36 + depth * 0.22),
        }
      },
    )
    const entries = ordered.flatMap(
      ({
        id,
        point: coordinates,
        tower,
        group,
        selected,
        hovered,
        column,
        size: span,
      }) => {
        const element = elements.current.get(id)
        if (!element) return []
        const distance = point.current
          .set(...coordinates)
          .distanceTo(camera.position)
        const pixelSpan = ((span ?? 1) * size.height) / (distance * 0.73)
        const secondary = [
          'hier-mid',
          'hier-global',
          'active-features',
          'combined-logits',
        ].includes(id)
        if (
          !selected &&
          !hovered &&
          ((tower && pixelSpan < 70) || (secondary && size.width < 530))
        ) {
          element.style.visibility = 'hidden'
          return []
        }
        const projected = point.current.project(camera)
        const cutaway = id.startsWith('cutaway-')
        const above =
          id === 'tokens' ||
          id === 'image' ||
          id === 'hier-mid' ||
          id === 'base-logits'
        const portrait = size.width / size.height < 0.82
        const offset =
          group || cutaway || column
            ? 0
            : tower
              ? -20
              : above
                ? -(19 + pixelSpan * 0.88)
                : 17
        const leftLane = [
          'lateral-sum',
          'l',
          'certificate',
          'certificate-gate',
          'feature-gate',
          'support-mask',
        ].includes(id.split('/').at(-1) ?? id)
        let nudge = 0
        if (column && !group) nudge = leftLane ? -1 : 1
        if (portrait && (id === 'router' || id === 'support-mask')) nudge = -1
        const x = ((projected.x + 1) * size.width) / 2
        const halfWidth = element.offsetWidth / 2 + 3
        const side = nudge * (halfWidth + pixelSpan * 0.5 + 9)
        const fits = (dx: number) =>
          x + dx > halfWidth && x + dx < size.width - halfWidth
        const shift = fits(side) ? side : fits(-side) ? -side : 0
        if (element.dataset.near !== String(pixelSpan > 95))
          element.dataset.near = String(pixelSpan > 95)
        return [
          {
            element,
            id,
            cutaway,
            pinned: selected || hovered,
            preferAbove:
              id === 'cutaway-projection' || id === 'cutaway-precision',
            offset,
            x: Math.max(
              halfWidth + 3,
              Math.min(size.width - halfWidth - 3, x + shift),
            ),
            shift,
            y: ((1 - projected.y) * size.height) / 2,
            inFrame:
              Math.abs(projected.x) < 1 &&
              Math.abs(projected.y) < 1 &&
              Math.abs(projected.z) < 1,
            halfWidth: element.offsetWidth / 2 + 2,
            halfHeight: element.offsetHeight / 2 + 2,
          },
        ]
      },
    )
    const positions: {
      x: number
      y: number
      halfWidth: number
      halfHeight: number
    }[] = []
    for (const {
      element,
      id,
      cutaway,
      pinned,
      preferAbove,
      x,
      y,
      offset,
      shift,
      inFrame,
      halfWidth,
      halfHeight,
    } of entries) {
      const shifted =
        inFrame && x >= halfWidth && x <= size.width - halfWidth
          ? (preferAbove
              ? [0, -22, -44, -66]
              : [
                  offset,
                  offset + 22,
                  offset - 22,
                  offset + 44,
                  offset - 44,
                  offset + 66,
                  offset - 66,
                ]
            )
              .map((offset) => y + offset)
              .find(
                (candidate) =>
                  candidate >= halfHeight &&
                  candidate <= size.height - halfHeight &&
                  reserved.current.every(
                    (area) =>
                      x + halfWidth <= area.left ||
                      x - halfWidth >= area.right ||
                      candidate + halfHeight <= area.top ||
                      candidate - halfHeight >= area.bottom,
                  ) &&
                  (cutaway ||
                    pinned ||
                    obstacles.every(
                      (block) =>
                        (shift && block.id === id) ||
                        Math.abs(x - block.x) >= halfWidth + block.halfWidth ||
                        Math.abs(candidate - block.y) >=
                          halfHeight + block.halfHeight,
                    )) &&
                  positions.every(
                    (placed) =>
                      Math.abs(x - placed.x) >= halfWidth + placed.halfWidth ||
                      Math.abs(candidate - placed.y) >=
                        halfHeight + placed.halfHeight,
                  ),
              )
          : undefined
      element.style.visibility = shifted === undefined ? 'hidden' : 'visible'
      if (shifted === undefined) continue
      positions.push({ x, y: shifted, halfWidth, halfHeight })
      element.style.setProperty(
        '--leader',
        shift
          ? '0px'
          : Math.max(0, Math.abs(shifted - y) - halfHeight + 1) + 'px',
      )
      element.dataset.side = shift > 0 ? 'right' : shift < 0 ? 'left' : ''
      element.dataset.below = String(shifted > y)
      element.style.left = `${x}px`
      element.style.top = `${shifted}px`
    }
  })
  return null
}
