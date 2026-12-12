import { animated } from '@react-spring/three'
import { Edges, RoundedBox } from '@react-three/drei'
import { toneColors, type Tone } from '@/data/inference'
import type { GraphNode } from '@/model/graph-schema'
import type { Point } from '@/layout/elk-layout'
import { palette } from '../materials/palette'
import { useBlockGlow } from './use-block-glow'

function Surface({ node, accent }: { node: GraphNode; accent: string }) {
  if (node.type === 'route' || node.type === 'composer') {
    return (
      <group position={[0, 0.6, 0]} rotation={[0, Math.PI / 8, 0]}>
        <mesh>
          <cylinderGeometry args={[0.4, 0.44, 0.28, 8]} />
          <meshStandardMaterial
            color="#51467d"
            metalness={0.48}
            roughness={0.35}
          />
          <Edges color={accent} />
        </mesh>
        <mesh position={[0, 0.16, 0]}>
          <cylinderGeometry args={[0.29, 0.3, 0.08, 8]} />
          <meshStandardMaterial color="#231e38" />
        </mesh>
        <mesh position={[0, 0.25, 0]}>
          <cylinderGeometry
            args={[0.16, 0.19, 0.12, node.type === 'route' ? 6 : 3]}
          />
          <meshBasicMaterial color={accent} toneMapped={false} />
        </mesh>
      </group>
    )
  }
  if (node.type === 'input')
    return (
      <group position={[0, 0.65, 0]}>
        {[-1, 0, 1].flatMap((x) =>
          [-1, 0, 1].map((z) => (
            <mesh key={x + ':' + z} position={[x * 0.255, 0, z * 0.255]}>
              <boxGeometry args={[0.208, 0.13, 0.208]} />
              <meshStandardMaterial
                color={accent}
                emissive={accent}
                emissiveIntensity={0.21}
              />
            </mesh>
          )),
        )}
      </group>
    )
  if (
    node.type === 'output' ||
    node.type === 'control' ||
    node.type === 'tokenize'
  ) {
    return (
      <group>
        {[-2, -1, 0, 1, 2].map((i) => {
          const height =
            node.type === 'output' ? 0.23 + (2 - Math.abs(i)) * 0.3 : 0.28
          return (
            <mesh key={i} position={[i * 0.16, 0.55 + height / 2, 0]}>
              <boxGeometry args={[0.108, height, 0.72]} />
              <meshStandardMaterial
                color={accent}
                emissive={accent}
                emissiveIntensity={0.28}
              />
            </mesh>
          )
        })}
      </group>
    )
  }
  if (node.type === 'add')
    return (
      <group position={[0, 0.72, 0]}>
        <mesh>
          <boxGeometry args={[0.58, 0.08, 0.14]} />
          <meshBasicMaterial color={accent} />
        </mesh>
        <mesh>
          <boxGeometry args={[0.12, 0.08, 0.68]} />
          <meshBasicMaterial color={accent} />
        </mesh>
      </group>
    )
  return (
    <>
      {[0, 1, 2].map((i) => {
        const extent = node.type === 'pool' ? 0.92 - 0.11 * i : 0.86
        return (
          <RoundedBox
            key={i}
            args={[extent, 0.095, extent]}
            radius={0.025}
            smoothness={1}
            position={[0, 0.62 + 0.155 * i, 0]}
          >
            <meshStandardMaterial
              color={accent}
              roughness={0.52}
              metalness={0.3}
              emissive={accent}
              emissiveIntensity={0.1}
            />
          </RoundedBox>
        )
      })}
    </>
  )
}

export function ProcessingBlock({
  node,
  size,
  selected,
  hovered,
  cue,
}: {
  node: GraphNode
  size: Point
  selected: boolean
  hovered: boolean
  cue?: Tone
}) {
  const glow = useBlockGlow(
    cue ? 0.52 : selected ? 0.26 : hovered ? 0.18 : 0.05,
  )
  const accent = cue ? toneColors[cue] : node.visual.color
  return (
    <group scale={size}>
      <RoundedBox
        args={[1, 0.55, 1]}
        position={[0, 0.275, 0]}
        radius={0.07}
        smoothness={2}
      >
        <animated.meshStandardMaterial
          color="#314051"
          metalness={0.37}
          roughness={0.45}
          emissive={accent}
          emissiveIntensity={glow}
        />
        <Edges
          color={selected ? palette.bright : hovered ? palette.cyan : accent}
          lineWidth={selected ? 2 : 1}
          transparent
          opacity={selected || hovered ? 1 : 0.56}
        />
      </RoundedBox>
      <mesh position={[0, 0.37, 0.505]}>
        <boxGeometry args={[0.7, 0.052, 0.012]} />
        <meshBasicMaterial color={accent} toneMapped={false} />
      </mesh>
      <Surface node={node} accent={accent} />
    </group>
  )
}
