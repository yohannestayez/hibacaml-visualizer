import { useMemo, useRef, useState } from 'react'
import { animated } from '@react-spring/three'
import { Instance, Instances } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { Shape, Vector3, type Group } from 'three'
import { toneColors, type Tone } from '@/data/inference'
import type { Edit } from '@/data/training/replay'
import type { Shell, ShellId } from '@/model/microcolumn'
import { useWorkspace, workspaceStore } from '@/store/use-workspace'
import { shouldPickSlots } from '../slot-detail'
import { useBlockGlow } from './use-block-glow'

const front = 0.18
const startAngle = 0.27
const endAngle = 5.78
function shellRadii(radius: number, index: number) {
  return [
    [0, 0.28],
    [0.34, 0.48],
    [0.55, 0.7],
    [0.77, 0.93],
  ][index].map((fraction) => fraction * radius)
}

function ShellBand({
  nodeId,
  shell,
  index,
  radius,
  selected,
  channel,
  pickSlots,
  cue,
  edit,
}: {
  nodeId: string
  shell: Shell
  index: number
  radius: number
  selected: boolean
  channel: number | null
  pickSlots: boolean
  cue?: Tone
  edit?: Edit
}) {
  const hover = useWorkspace((state) =>
    state.hoveredTarget?.nodeId === nodeId &&
    state.hoveredTarget.shell === shell.id
      ? state.hoveredTarget
      : null,
  )
  const { previewTarget, clearPreview, selectShell, selectSlot } =
    workspaceStore.getState()
  const shellTarget = { nodeId, shell: shell.id }
  const [inner, outer] = shellRadii(radius, index)
  const isKernel = shell.id === 'kernel'
  const shape = useMemo(() => {
    const outline = new Shape()
    outline.absarc(0, 0, outer, startAngle, endAngle, false)
    outline.lineTo(inner * Math.cos(endAngle), inner * Math.sin(endAngle))
    outline.absarc(0, 0, inner, endAngle, startAngle, true)
    outline.closePath()
    return outline
  }, [inner, outer])
  const depth = (0.44 - index * 0.085) * radius
  const extrusion = useMemo(
    () => ({
      depth,
      bevelEnabled: true,
      bevelThickness: radius * 0.011,
      bevelSize: radius * 0.01,
      bevelSegments: 3,
      curveSegments: 48,
    }),
    [depth, radius],
  )
  const face = front + depth
  const emphasis = useBlockGlow(
    cue ? 0.32 : selected ? 0.21 : hover ? 0.14 : 0.04,
  )
  const rim = cue ? toneColors[cue] : shell.color
  const markerRadius = isKernel ? outer * 0.61 : (inner + outer) / 2
  return (
    <group
      onClick={(event) => {
        event.stopPropagation()
        if (event.delta <= 4) selectShell(nodeId, shell.id)
      }}
      onPointerOver={(event) => {
        event.stopPropagation()
        previewTarget(shellTarget)
      }}
      onPointerOut={() => clearPreview(shellTarget)}
    >
      {isKernel ? (
        <mesh
          position={[0, 0, front + depth / 2]}
          rotation={[Math.PI / 2, 0, 0]}
        >
          <cylinderGeometry args={[outer, outer, depth, 64]} />
          <animated.meshStandardMaterial
            color="#234744"
            metalness={0.35}
            roughness={0.37}
            emissive={rim}
            emissiveIntensity={emphasis}
          />
        </mesh>
      ) : (
        <mesh position={[0, 0, front]}>
          <extrudeGeometry args={[shape, extrusion]} />
          <animated.meshStandardMaterial
            color={selected ? '#354e65' : '#263a51'}
            roughness={0.36}
            metalness={0.46}
            emissive={rim}
            emissiveIntensity={emphasis}
          />
        </mesh>
      )}
      <mesh position={[0, 0, face + radius * 0.014]}>
        <ringGeometry
          args={[
            outer - radius * (selected ? 0.015 : 0.009),
            outer,
            96,
            1,
            isKernel ? 0 : startAngle,
            isKernel ? 2 * Math.PI : endAngle - startAngle,
          ]}
        />
        <meshBasicMaterial
          color={rim}
          toneMapped={false}
          transparent
          opacity={selected || hover ? 1 : 0.65}
        />
      </mesh>
      <mesh position={[0, 0, face + radius * 0.015]}>
        <ringGeometry
          args={[
            isKernel ? outer * 0.31 : inner,
            (isKernel ? outer * 0.31 : inner) + radius * 0.006,
            96,
            1,
            isKernel ? 0 : startAngle,
            isKernel ? Math.PI * 2 : endAngle - startAngle,
          ]}
        />
        <meshBasicMaterial color={rim} transparent opacity={0.6} />
      </mesh>
      {!isKernel &&
        [startAngle, endAngle].map((angle) => (
          <group key={angle} rotation={[0, 0, angle]}>
            <mesh position={[(outer + inner) / 2, 0, face + 0.008]}>
              <boxGeometry args={[outer - inner, 0.016, 0.01]} />
              <meshBasicMaterial color={rim} />
            </mesh>
          </group>
        ))}
      <Instances limit={shell.width} range={shell.width}>
        <sphereGeometry args={[radius * 0.042, 20, 14]} />
        <meshStandardMaterial
          color="#eaf7ff"
          emissive={shell.color}
          emissiveIntensity={selected ? 0.42 : 0.18}
          metalness={0.35}
          roughness={0.26}
        />
        {Array.from({ length: shell.width }, (_, slot) => {
          const slotChannel = shell.start + slot
          const editMarker =
            edit &&
            ((edit.shell === shell.id &&
              (slot === (edit.slot ?? 0) ||
                (slot === 1 && edit.label === 'Same-tier inhibition'))) ||
              (edit.partner === shell.id && slot === (edit.slot ?? 0)))
          const pruned =
            editMarker &&
            cue === 'write' &&
            edit?.label === 'Outside-in pruning'
          const active = selected && channel === slotChannel
          const over = pickSlots && hover?.channel === slotChannel
          const target = { ...shellTarget, channel: slotChannel }
          const angle = isKernel
            ? (slot * Math.PI * 2) / shell.width
            : startAngle +
              ((slot + 0.5) / shell.width) * (endAngle - startAngle)
          return (
            <Instance
              key={slot}
              color={
                pruned
                  ? '#607282'
                  : editMarker
                    ? cue === 'write'
                      ? '#f2bc73'
                      : '#c6abff'
                    : active || over
                      ? '#e9fff6'
                      : shell.color
              }
              scale={
                pruned
                  ? 0.65
                  : editMarker || active
                    ? 1.42
                    : over
                      ? 1.31
                      : pickSlots
                        ? 1.08
                        : 1
              }
              position={[
                markerRadius * Math.cos(angle),
                markerRadius * Math.sin(angle),
                face + radius * 0.041,
              ]}
              onClick={
                pickSlots
                  ? (event) => {
                      event.stopPropagation()
                      if (event.delta <= 4)
                        selectSlot(nodeId, shell.id, slotChannel)
                    }
                  : undefined
              }
              onPointerOver={
                pickSlots
                  ? (event) => {
                      event.stopPropagation()
                      previewTarget(target)
                    }
                  : undefined
              }
              onPointerOut={pickSlots ? () => clearPreview(target) : undefined}
            />
          )
        })}
      </Instances>
    </group>
  )
}

export function ShellAssembly({
  nodeId,
  shells,
  radius,
  selected,
  channel,
  cue,
  edit,
}: {
  nodeId: string
  shells: Shell[]
  radius: number
  selected: ShellId
  channel: number | null
  cue?: Tone
  edit?: Edit
}) {
  const group = useRef<Group>(null)
  const detail = useRef(false)
  const [pickSlots, setPickSlots] = useState(false)
  const ends = useMemo(() => Array.from({ length: 4 }, () => new Vector3()), [])
  useFrame(({ camera, size }) => {
    const anchor = group.current
    if (!anchor) return
    const span = radius * 0.93
    const offsets = [
      [-span, 0],
      [span, 0],
      [0, -span],
      [0, span],
    ]
    anchor.updateWorldMatrix(true, false)
    ends.forEach((point, i) =>
      point
        .set(offsets[i][0], offsets[i][1], front + radius * 0.18)
        .applyMatrix4(anchor.matrixWorld)
        .project(camera),
    )
    const pixels = (a: Vector3, b: Vector3) =>
      Math.hypot(
        ((a.x - b.x) * size.width) / 2,
        ((a.y - b.y) * size.height) / 2,
      )
    const close = shouldPickSlots(
      detail.current,
      Math.min(pixels(ends[0], ends[1]), pixels(ends[2], ends[3])),
    )
    if (close === detail.current) return
    detail.current = close
    setPickSlots(close)
    if (!close) {
      const state = workspaceStore.getState()
      const target = state.hoveredTarget
      if (target?.nodeId === nodeId && target.channel !== undefined)
        state.clearPreview(target)
    }
  })
  return (
    <group ref={group}>
      {shells.map((shell, index) => (
        <ShellBand
          key={shell.id}
          nodeId={nodeId}
          shell={shell}
          index={index}
          radius={radius}
          selected={shell.id === selected}
          channel={channel}
          pickSlots={pickSlots}
          cue={cue}
          edit={edit}
        />
      ))}
    </group>
  )
}
