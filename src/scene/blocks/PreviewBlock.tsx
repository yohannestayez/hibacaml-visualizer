import { animated } from '@react-spring/three'
import { Edges, RoundedBox } from '@react-three/drei'
import { toneColors, type Tone } from '@/data/inference'
import type { GraphNode } from '@/model/graph-schema'
import { useWorkspace } from '@/store/use-workspace'
import { useBlockGlow } from './use-block-glow'

type Point = [number, number, number]

export function PreviewBlock({
  node,
  position,
  size: [width, height, depth],
  kind,
  selected,
  hovered,
  muted = false,
  cue,
  trialPreview,
}: {
  node: GraphNode
  position: Point
  size: Point
  kind?: 'tower'
  selected: boolean
  hovered: boolean
  muted?: boolean
  cue?: Tone
  trialPreview?: boolean
}) {
  const select = useWorkspace((state) => state.selectNode)
  const preview = useWorkspace((state) => state.previewTarget)
  const clearPreview = useWorkspace((state) => state.clearPreview)
  const color = node.visual.color
  const emissiveIntensity = useBlockGlow(
    selected
      ? 0.42
      : cue
        ? cue === 'offset'
          ? 0.12
          : 0.45
        : hovered
          ? 0.23
          : muted
            ? 0.015
            : 0.085,
  )

  return (
    <group
      position={position}
      onClick={(event) => {
        event.stopPropagation()
        if (event.delta <= 4) select(node.id)
      }}
      onPointerOver={(event) => {
        event.stopPropagation()
        preview({ nodeId: node.id })
      }}
      onPointerOut={() => clearPreview({ nodeId: node.id })}
    >
      <RoundedBox
        args={[width, height, depth]}
        radius={0.055}
        smoothness={2}
        position={[0, height / 2 + 0.035, 0]}
      >
        <animated.meshStandardMaterial
          color={color}
          roughness={0.48}
          metalness={0.27}
          emissive={cue ? toneColors[cue] : color}
          emissiveIntensity={emissiveIntensity}
        />
        {(selected || hovered || trialPreview) && (
          <Edges
            color={trialPreview ? '#c6abff' : selected ? '#b9fff2' : '#829dae'}
          />
        )}
      </RoundedBox>
      {kind === 'tower' && (
        <>
          <RoundedBox
            args={[width + 0.18, 0.12, depth + 0.18]}
            radius={0.035}
            smoothness={2}
            position={[0, 0.075, 0]}
          >
            <meshStandardMaterial
              color="#21313f"
              roughness={0.64}
              metalness={0.37}
            />
          </RoundedBox>
          <mesh position={[0, height / 2 + 0.03, depth / 2 + 0.002]}>
            <planeGeometry args={[width * 0.12, height * 0.72]} />
            <meshBasicMaterial color={muted ? '#283b4c' : '#bcfcf1'} />
          </mesh>
          <mesh
            position={[0, height + 0.038, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
          >
            <planeGeometry args={[width * 0.64, depth * 0.61]} />
            <meshBasicMaterial color={muted ? '#4c6579' : '#b9fff2'} />
          </mesh>
        </>
      )}
      {kind !== 'tower' && node.visual.visualStyle === 'grid' && (
        <gridHelper
          args={[Math.min(width, depth) * 0.77, 5, '#102831', '#244558']}
          position={[0, height + 0.024, 0]}
        />
      )}
      {kind !== 'tower' && node.visual.visualStyle === 'custom' && (
        <mesh
          position={[0, height + 0.037, 0]}
          rotation={[-Math.PI / 2, 0, Math.PI / 4]}
        >
          <ringGeometry args={[0.265, 0.29, 4]} />
          <meshBasicMaterial color="#dfd5ff" />
        </mesh>
      )}
    </group>
  )
}
