import { Grid, RoundedBox } from '@react-three/drei'
import { useMemo, useEffect } from 'react'
import { CanvasTexture } from 'three'
import type { SceneLayout } from '@/layout/elk-layout'

/** A shared smooth contact falloff, baked once instead of a shadow pass per frame. */
function contactMap() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 96
  const ctx = canvas.getContext('2d')!
  const gradient = ctx.createRadialGradient(48, 48, 0, 48, 48, 48)
  gradient.addColorStop(0, '#000')
  gradient.addColorStop(0.43, '#000a')
  gradient.addColorStop(1, '#0000')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 96, 96)
  return new CanvasTexture(canvas)
}

export function SceneEnvironment({
  layout,
  network,
  training,
}: {
  layout: SceneLayout | null
  network: boolean
  training: boolean
}) {
  const shadow = useMemo(() => contactMap(), [])
  useEffect(() => () => shadow.dispose(), [shadow])
  const bank = layout?.bank
  return (
    <>
      <hemisphereLight args={['#daebff', '#28334a', 1.26]} />
      <directionalLight
        position={[-5, 9, 6]}
        intensity={2.65}
        color="#e0eeff"
      />
      <directionalLight position={[5, 4, -5]} intensity={2.1} color="#a6c4ff" />
      <directionalLight
        position={[-4, 1, -2]}
        intensity={0.8}
        color="#67c7cb"
      />
      <fog attach="fog" args={['#0a1018', 42, 84]} />
      <Grid
        position={[0, network ? -0.15 : -6.2, 0]}
        args={[56, 56]}
        cellSize={0.6}
        cellThickness={0.43}
        cellColor="#19222e"
        sectionSize={3}
        sectionThickness={0.6}
        sectionColor="#24313f"
        fadeDistance={25}
        fadeStrength={2.6}
      />
      {bank && (
        <group position={bank.position}>
          <RoundedBox
            args={[bank.width, 0.135, bank.depth]}
            radius={0.06}
            smoothness={2}
            position={[0, -0.076, 0]}
          >
            <meshStandardMaterial
              color="#1d2b3c"
              metalness={0.53}
              roughness={0.7}
            />
          </RoundedBox>
          <RoundedBox
            args={[bank.width - 0.06, 0.03, bank.depth - 0.06]}
            radius={0.014}
            position={[0, -0.014, 0]}
          >
            <meshStandardMaterial
              color="#15202c"
              metalness={0.25}
              roughness={0.78}
            />
          </RoundedBox>
        </group>
      )}
      {network &&
        layout?.blocks
          .filter((block) => training || !block.trainingOnly)
          .map(({ node, position: [x, , z], size: [w, , d], kind }) => (
            <mesh
              key={node.id}
              position={[x, kind === 'tower' ? 0.008 : -0.14, z]}
              rotation={[-Math.PI / 2, 0, 0]}
              raycast={() => {}}
            >
              <planeGeometry args={[w * 2.25, d * 2.15]} />
              <meshBasicMaterial
                map={shadow}
                transparent
                opacity={0.91}
                depthWrite={false}
              />
            </mesh>
          ))}
    </>
  )
}
