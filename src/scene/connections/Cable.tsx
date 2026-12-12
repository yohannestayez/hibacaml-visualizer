import { Line } from '@react-three/drei'
import { Quaternion, Vector3 } from 'three'
import { poolProjectionColor } from '@/data/pool-weights'
import { toneColors, type Tone } from '@/data/inference'
import type { SceneLink } from '@/layout/elk-layout'
import { connections } from '../materials/palette'
import { animated } from '@react-spring/three'
import { useBlockGlow } from '../blocks/use-block-glow'

const Stroke = animated(Line)

export function Cable({
  link,
  muted,
  highlighted,
  projection,
  cue,
}: {
  link: SceneLink
  muted: boolean
  highlighted: boolean
  projection: boolean
  cue?: Tone
}) {
  const { kind, points, lateralColumns, columnId } = link
  const color = projection
    ? poolProjectionColor
    : cue
      ? toneColors[cue]
      : connections[kind]
  const opacity = useBlockGlow(
    projection
      ? 1
      : cue
        ? cue === 'offset'
          ? 0.55
          : 0.95
        : highlighted
          ? muted
            ? 0.26
            : 0.96
          : muted
            ? 0.19
            : lateralColumns
              ? 0.52
              : 0.8,
  )
  const arrow =
    cue !== 'gradient' &&
    !lateralColumns &&
    !columnId &&
    (kind === 'data' || kind === 'lateral')
  const end = points.at(-1)
  const before = points.at(-2)
  const direction =
    end && before ? new Vector3(...end).sub(new Vector3(...before)) : null
  const rotation = direction?.lengthSq()
    ? new Quaternion().setFromUnitVectors(
        new Vector3(0, 1, 0),
        direction.normalize(),
      )
    : null
  const tip =
    rotation && direction && end
      ? new Vector3(...end).addScaledVector(
          direction.clone().normalize(),
          -0.04,
        )
      : null
  return (
    <>
      <Stroke
        points={points}
        color={color}
        lineWidth={
          projection
            ? 3
            : cue
              ? 2
              : highlighted
                ? 1.9
                : lateralColumns
                  ? 1
                  : kind === 'data'
                    ? 1.35
                    : 1.05
        }
        transparent
        opacity={opacity}
        dashed={
          cue === 'gradient' ||
          kind === 'control' ||
          kind === 'skip' ||
          kind === 'state' ||
          cue === 'offset' ||
          cue === 'saved'
        }
        dashSize={kind === 'skip' ? 0.26 : 0.12}
        gapSize={0.09}
      />
      {arrow && tip && rotation && direction && (
        <mesh position={tip} quaternion={rotation}>
          <coneGeometry args={[0.035, 0.09, 7]} />
          <meshBasicMaterial color={color} transparent opacity={0.74} />
        </mesh>
      )}
    </>
  )
}
