import { animated } from '@react-spring/three'
import { Edges } from '@react-three/drei'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { palette } from '../materials/palette'
import { useBlockGlow } from './use-block-glow'
import type { Point } from '@/layout/elk-layout'
import type { Tone } from '@/data/inference'
import { toneColors } from '@/data/inference'

// Shared, normalized geometry keeps the four courses, inlays and ribs to
// one draw per material, even when the support or playback cue changes.
function piece(
  width: number,
  height: number,
  depth: number,
  x: number,
  y: number,
  z: number,
  radius = 0.016,
) {
  return new RoundedBoxGeometry(width, height, depth, 1, radius).translate(
    x,
    y,
    z,
  )
}
const levels = [0.2, 0.405, 0.61, 0.815]
const body = mergeGeometries(
  levels.map((y) => piece(0.94, 0.19, 0.94, 0, y, 0, 0.045)),
)
const shell = mergeGeometries([
  piece(1.14, 0.063, 1.14, 0, 0.035, 0, 0.03),
  piece(1, 0.06, 1, 0, 0.083, 0),
  piece(0.88, 0.85, 0.88, 0, 0.5, 0),
  piece(0.98, 0.065, 0.98, 0, 0.941, 0, 0.028),
  piece(0.67, 0.035, 0.67, 0, 0.978, 0),
])
const strips = mergeGeometries([
  ...levels.flatMap((y) =>
    [-1, 1].flatMap((side) => [
      piece(0.045, 0.145, 0.025, side * 0.32, y, 0.476),
      piece(0.025, 0.145, 0.045, 0.476, y, side * 0.32),
      piece(0.045, 0.145, 0.025, side * 0.32, y, -0.476),
      piece(0.025, 0.145, 0.045, -0.476, y, side * 0.32),
    ]),
  ),
  ...[-1, 1].flatMap((side) => [
    piece(0.8, 0.014, 0.039, 0, 0.982, side * 0.385),
    piece(0.039, 0.014, 0.76, side * 0.385, 0.982, 0),
  ]),
  ...[-1, 0, 1].map((i) => piece(0.078, 0.01, 0.38, i * 0.15, 1, 0)),
])
export function ColumnTower({
  size,
  selected,
  hovered,
  muted,
  trialPreview,
  cue,
}: {
  size: Point
  selected: boolean
  hovered: boolean
  muted: boolean
  trialPreview?: boolean
  cue?: Tone
}) {
  // Keep support membership readable even when L receives lateral data
  // from every column. A transient cue affects the inlays independently.
  const lit = !muted || !!trialPreview
  const signal = cue && cue !== 'offset' ? toneColors[cue] : undefined
  const emphasis = signal ?? (trialPreview ? palette.violet : palette.cyan)
  const glow = useBlockGlow(
    lit
      ? selected || hovered
        ? 0.4
        : signal
          ? 0.35
          : 0.2
      : hovered
        ? 0.09
        : 0.008,
  )
  const trim = lit ? emphasis : hovered ? '#c9d7e5' : '#657d93'
  return (
    <group scale={size}>
      <mesh geometry={shell}>
        <meshStandardMaterial
          color={lit ? '#385560' : '#263343'}
          metalness={0.42}
          roughness={0.48}
        />
      </mesh>
      <mesh geometry={body}>
        <animated.meshStandardMaterial
          color={lit ? '#27666a' : '#40546b'}
          roughness={0.42}
          metalness={0.35}
          emissive={emphasis}
          emissiveIntensity={glow}
        />
      </mesh>
      <mesh geometry={strips}>
        <meshBasicMaterial color={trim} toneMapped={false} />
      </mesh>
      {(selected || hovered || trialPreview) && (
        <mesh position={[0, 0.52, 0]}>
          <boxGeometry args={[1.03, 0.98, 1.03]} />
          <meshBasicMaterial colorWrite={false} depthWrite={false} />
          <Edges
            color={
              selected
                ? palette.bright
                : trialPreview
                  ? palette.violet
                  : palette.cyan
            }
            lineWidth={selected ? 1.8 : 1.2}
            dashed={trialPreview && !selected}
            dashSize={0.105}
            gapSize={0.065}
          />
        </mesh>
      )}
    </group>
  )
}
