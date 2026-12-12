import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
} from 'react'
import { OrbitControls, PerspectiveCamera } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import gsap from 'gsap'
import { useReducedMotion } from 'motion/react'
import { Box3, Vector3, type PerspectiveCamera as ThreeCamera } from 'three'
import type { SceneBlock, SceneLayout } from '@/layout/elk-layout'
import { visibleRepresentative } from '@/layout/projection'
import type { Graph } from '@/model/graph-schema'
import { useWorkspace } from '@/store/use-workspace'
import type { FocusRequest, View } from '@/store/workspace-store'

type Pose = { position: Vector3; target: Vector3 }

function includeBlock(
  bounds: Box3,
  { position: [x, y, z], size: [w, h, d] }: SceneBlock,
) {
  bounds.expandByPoint(new Vector3(x - w / 2, y, z - d / 2))
  bounds.expandByPoint(new Vector3(x + w / 2, y + h, z + d / 2))
}

function sceneBounds(layout: SceneLayout, training = true) {
  const bounds = new Box3()
  for (const block of layout.blocks) {
    if (training || !block.trainingOnly) includeBlock(bounds, block)
  }
  for (const { point } of layout.labels)
    bounds.expandByPoint(new Vector3(...point))
  return bounds
}

function fit(
  bounds: Box3,
  aspect: number,
  outward: Vector3,
  padding: number,
  minDistance: number,
  objects: Box3[] = [bounds],
) {
  const target = bounds.getCenter(new Vector3())
  const right = new Vector3(0, 1, 0).cross(outward).normalize()
  const up = outward.clone().cross(right)
  const halfFov = Math.tan((40 * Math.PI) / 360)
  let distance = minDistance
  for (const object of objects) {
    for (const x of [object.min.x, object.max.x]) {
      for (const y of [object.min.y, object.max.y]) {
        for (const z of [object.min.z, object.max.z]) {
          const point = new Vector3(x, y, z).sub(target)
          const room = Math.max(
            Math.abs(point.dot(right)) / Math.max(0.3, aspect),
            Math.abs(point.dot(up)),
          )
          distance = Math.max(
            distance,
            point.dot(outward) + (padding * room) / halfFov,
          )
        }
      }
    }
  }
  return {
    position: target.clone().addScaledVector(outward, distance),
    target,
    distance,
  }
}

// Fitting the actual blocks avoids reserving empty corners for a wide,
// shallow network. In portrait the long axis recedes into the scene.
function overview(
  layout: SceneLayout,
  training: boolean,
  aspect: number,
  kind: View['kind'],
) {
  const bounds = sceneBounds(layout, training)
  if (kind === 'column') {
    bounds.max.y += 0.8
    return fit(
      bounds,
      aspect,
      new Vector3(0.24, 0.24, 1).normalize(),
      1.21,
      4.6,
    )
  }
  const direction =
    aspect < 0.82 ? new Vector3(1, 1.46, 0.34) : new Vector3(0.31, 1.12, 1)
  const objects = layout.blocks
    .filter((block) => training || !block.trainingOnly)
    .map((block) => {
      const box = new Box3()
      includeBlock(box, block)
      return box
    })
  if (layout.bank) {
    const { width, depth, position } = layout.bank
    objects.push(
      new Box3().setFromCenterAndSize(
        new Vector3(...position),
        new Vector3(width, 0.36, depth),
      ),
    )
  }
  return fit(
    bounds,
    aspect,
    direction.normalize(),
    aspect < 0.82 ? 1.29 : 1.14,
    4.6,
    objects,
  )
}

export function SceneCamera({
  graph,
  compact,
  expanded,
  shownId,
  wantedId,
  training,
  kind,
}: {
  graph: Graph
  compact: SceneLayout
  expanded: SceneLayout | null
  shownId: string | null
  wantedId: string | null
  training: boolean
  kind: View['kind']
}) {
  const { width, height } = useThree((state) => state.size)
  const invalidate = useThree((state) => state.invalidate)
  const request = useWorkspace((state) => state.focusRequest)
  const reduced = useReducedMotion()
  const camera = useRef<ThreeCamera>(null)
  const orbit = useRef<ComponentRef<typeof OrbitControls>>(null)
  const motion = useRef<gsap.core.Tween | null>(null)
  const observed = useRef<FocusRequest | null>(null)
  const handled = useRef<FocusRequest | null>(null)
  const lastExpansion = useRef<SceneLayout | null>(null)
  const saved = useRef<{
    layout: SceneLayout
    aspect: number
    pose: Pose
  } | null>(null)
  const previousAspect = useRef<number | null>(null)
  const aspect = width && height ? width / height : 1
  const base = useMemo(() => {
    const pose = overview(compact, training, aspect, kind)
    return {
      position: pose.position.toArray(),
      target: pose.target.toArray(),
      distance: pose.distance,
    }
  }, [compact, aspect, kind, training])

  const [initial] = useState(() => {
    if (kind !== 'column' || reduced || request?.kind === 'node') return base
    const position = new Vector3(...base.position)
    position
      .sub(new Vector3(...base.target))
      .multiplyScalar(1.15)
      .add(new Vector3(...base.target))
    return { ...base, position: position.toArray() }
  })
  const entering = useRef(initial !== base)
  useLayoutEffect(
    () => () => {
      motion.current?.kill()
      handled.current = null
      entering.current = true
    },
    [],
  )

  useLayoutEffect(() => {
    const lens = camera.current
    const controls = orbit.current
    if (!lens || !controls) return
    if (saved.current?.layout !== compact || saved.current?.aspect !== aspect)
      saved.current = null
    if (observed.current !== request) {
      motion.current?.kill()
      observed.current = request
    }

    const changed = lastExpansion.current !== expanded
    lastExpansion.current = expanded
    const current: Pose = {
      position: lens.position.clone(),
      target: controls.target.clone(),
    }
    if (expanded) saved.current ??= { layout: compact, aspect, pose: current }

    const direction = current.position.clone().sub(current.target).normalize()
    const showing = expanded ?? compact
    const resized =
      previousAspect.current !== null && previousAspect.current !== aspect
    previousAspect.current = aspect
    const pending = request !== null && (handled.current !== request || resized)
    let destination: Pose | undefined
    let duration = 0.55
    if (entering.current) {
      entering.current = false
      destination = overview(compact, training, aspect, kind)
      duration = 0.68
    }
    if (pending) {
      if (
        (request.kind !== 'node' || request.nodeId === wantedId) &&
        wantedId &&
        (!expanded || shownId !== wantedId)
      )
        return
      handled.current = request
      if (request.kind === 'frame') {
        destination = overview(showing, training, aspect, kind)
      } else {
        const available = showing.blocks.filter(
          ({ trainingOnly }) => training || !trainingOnly,
        )
        const visible = new Set(available.map(({ node }) => node.id))
        const targets =
          request.kind === 'node' ? [request.nodeId] : request.nodeIds
        const represented = new Set(
          targets.map((id) => visibleRepresentative(graph, id, visible)),
        )
        const blocks = available.filter(({ node }) => represented.has(node.id))
        if (!blocks.length) return
        const bounds = new Box3()
        for (const block of blocks) includeBlock(bounds, block)
        const expandedFocus =
          expanded && blocks.some((block) => block.node.id === wantedId)
        bounds.expandByScalar(expandedFocus ? 0.3 : 0.22)
        if (expandedFocus) {
          bounds.max.z += 0.46
          bounds.max.y += 0.24
        }
        destination = fit(
          bounds,
          aspect,
          direction,
          1.27,
          // Leave room around a selected tower for its lateral connections.
          blocks.length === 1 && blocks[0].kind === 'tower' ? 7.6 : 3.4,
        )
      }
    } else if (changed && !expanded && !wantedId && saved.current) {
      destination = saved.current.pose
      saved.current = null
      duration = 0.47
    }
    if (!destination && resized && !request) {
      destination = overview(showing, training, aspect, kind)
      duration = 0.25
    }
    if (!destination) return
    if (!expanded && !wantedId) saved.current = null
    const target = destination
    motion.current?.kill()
    const apply = (progress: number) => {
      lens.position.lerpVectors(current.position, target.position, progress)
      controls.target.lerpVectors(current.target, target.target, progress)
      controls.update()
      invalidate()
    }
    if (reduced) {
      apply(1)
      return
    }
    const clock = { progress: 0 }
    motion.current = gsap.to(clock, {
      progress: 1,
      duration,
      ease: 'power2.inOut',
      onUpdate: () => apply(clock.progress),
      onComplete: () => {
        motion.current = null
      },
    })
  }, [
    aspect,
    compact,
    expanded,
    graph,
    invalidate,
    kind,
    reduced,
    request,
    shownId,
    training,
    wantedId,
  ])

  return (
    <>
      <PerspectiveCamera
        ref={camera}
        makeDefault
        position={initial.position}
        fov={40}
        near={0.1}
        far={250}
      />
      <OrbitControls
        ref={orbit}
        makeDefault
        target={initial.target}
        enableDamping={!reduced}
        minDistance={2.4}
        maxDistance={Math.max(28, base.distance * 2.25)}
        maxPolarAngle={Math.PI / 2 - 0.04}
        onStart={() => {
          motion.current?.kill()
          motion.current = null
          handled.current = request
        }}
      />
    </>
  )
}
