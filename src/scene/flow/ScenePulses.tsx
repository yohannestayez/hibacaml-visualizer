import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { Color, Object3D, type InstancedMesh } from 'three'
import { signalProgress, toneColors, type Phase } from '@/data/inference'
import { distances, sample } from '@/layout/layout-transition'
import type { SceneSignal } from '@/layout/playback-routes'
import { workspaceStore } from '@/store/use-workspace'
import { visualPosition } from '@/store/workspace-store'

export function ScenePulses({
  phase,
  routes,
}: {
  phase: Phase
  routes: readonly SceneSignal[]
}) {
  const mesh = useRef<InstancedMesh>(null)
  const invalidate = useThree((state) => state.invalidate)
  const scratch = useRef(new Object3D())
  const paths = useMemo(
    () =>
      routes.map((route) => ({
        ...route,
        stations: distances(route.points),
        color: new Color(toneColors[route.signal.tone]).multiplyScalar(2.5),
      })),
    [routes],
  )

  useEffect(() => {
    invalidate()
    return workspaceStore.subscribe((state, previous) => {
      if (visualPosition(state) !== visualPosition(previous)) invalidate()
    })
  }, [invalidate, phase, paths])

  useFrame(() => {
    const instance = mesh.current
    if (!instance) return
    const cursor = visualPosition(workspaceStore.getState())
    const matrix = scratch.current
    let used = 0
    for (const path of paths) {
      const progress = signalProgress(phase, path.signal, cursor)
      if (progress === undefined) continue
      matrix.position.set(...sample(path.points, path.stations, progress))
      matrix.scale.setScalar(path.signal.tone === 'offset' ? 0.63 : 1)
      matrix.updateMatrix()
      instance.setMatrixAt(used, matrix.matrix)
      instance.setColorAt(used, path.color)
      used++
    }
    instance.count = used
    instance.instanceMatrix.needsUpdate = true
    if (instance.instanceColor) instance.instanceColor.needsUpdate = true
  })

  return (
    <instancedMesh
      ref={mesh}
      args={[undefined, undefined, paths.length]}
      frustumCulled={false}
      raycast={() => {}}
    >
      <sphereGeometry args={[0.057, 12, 8]} />
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
  )
}
