import type { Edit } from '@/data/training/replay'
import { useMemo, useRef, useState } from 'react'
import { animated } from '@react-spring/three'
import { Edges, Instance, Instances, Line, RoundedBox } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useReducedMotion } from 'motion/react'
import { Shape, Vector3, type Group } from 'three'
import {
  shellWindows,
  toneColors,
  type Phase,
  type Tone,
} from '@/data/inference'
import type { Point } from '@/layout/elk-layout'
import type { SceneSignal } from '@/layout/playback-routes'
import type { GraphNode } from '@/model/graph-schema'
import {
  microcolumnShells,
  type MicrocolumnKind,
  type Shell,
  type ShellId,
} from '@/model/microcolumn'
import { useWorkspace, workspaceStore } from '@/store/use-workspace'
import { shouldPickSlots } from '../slot-detail'
import { ScenePulses } from '../flow/ScenePulses'
import { useBlockGlow } from './use-block-glow'

const front = 0.42
const startAngle = 0.17
const endAngle = 5.75

function CompactGlyph({
  kind,
  width,
  height,
  color,
}: {
  kind: MicrocolumnKind
  width: number
  height: number
  color: string
}) {
  const x = width / 2
  const y = height / 2
  const z = front + 0.02
  if (kind === 'bridge') {
    return (
      <>
        <Line
          points={[
            [-x * 0.65, -y * 0.55, z],
            [-x * 0.65, y * 0.35, z],
            [-x * 0.2, y * 0.57, z],
          ]}
          color={color}
          lineWidth={1.3}
        />
        <Line
          points={[
            [x * 0.65, -y * 0.55, z],
            [x * 0.65, y * 0.35, z],
            [x * 0.2, y * 0.57, z],
          ]}
          color={color}
          lineWidth={1.3}
        />
      </>
    )
  }
  if (kind === 'kernel') {
    return (
      <Line
        points={Array.from({ length: 27 }, (_, i): Point => {
          const angle = 0.35 + i * 0.2
          return [x * 0.57 * Math.cos(angle), y * 0.67 * Math.sin(angle), z]
        })}
        color={color}
        lineWidth={1.3}
      />
    )
  }
  return (
    <Line
      points={[
        [-x * 0.66, -y * 0.48, z],
        [0, y * 0.12, z],
        [x * 0.66, -y * 0.48, z],
        [0, y * 0.12, z],
        [0, y * 0.68, z],
      ]}
      color={color}
      lineWidth={1.3}
    />
  )
}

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
  const extrusion = useMemo(
    () => ({ depth: 0.058, bevelEnabled: false, curveSegments: 32 }),
    [],
  )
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
        <mesh position={[0, 0, front + 0.028]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[outer, outer, 0.06, 48]} />
          <meshStandardMaterial
            color={selected ? '#345f58' : '#1b3441'}
            emissive={cue ? toneColors[cue] : shell.color}
            emissiveIntensity={
              cue ? 0.23 : selected ? 0.17 : hover ? 0.115 : 0.045
            }
          />
        </mesh>
      ) : (
        <mesh position={[0, 0, front]}>
          <extrudeGeometry args={[shape, extrusion]} />
          <meshStandardMaterial
            color={selected ? '#344c62' : '#1b2e40'}
            emissive={cue ? toneColors[cue] : shell.color}
            emissiveIntensity={
              cue ? 0.24 : selected ? 0.19 : hover ? 0.115 : 0.035
            }
          />
        </mesh>
      )}
      <Instances limit={shell.width} range={shell.width}>
        <sphereGeometry args={[radius * 0.039, 12, 8]} />
        <meshStandardMaterial
          color="#ffffff"
          emissive={shell.color}
          emissiveIntensity={selected ? 0.27 : 0.09}
          metalness={0.12}
          roughness={0.4}
        />
        {Array.from({ length: shell.width }, (_, slot) => {
          const slotChannel = shell.start + slot
          const editMarker =
            edit &&
            ((edit.shell === shell.id &&
              (slot === 0 ||
                (slot === 1 && edit.label === 'Same-tier inhibition'))) ||
              (edit.partner === shell.id && slot === 0))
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
                front + 0.083,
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

function Anatomy({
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
        .set(offsets[i][0], offsets[i][1], front)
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

const rows = [0.64, 0.21, -0.21, -0.64]

function Computation({
  nodeId,
  kind,
  shells,
  radius,
  selected,
  select,
  phase,
}: {
  nodeId: string
  kind: MicrocolumnKind
  shells: Shell[]
  radius: number
  selected: ShellId
  select: (id: ShellId) => void
  phase?: Phase
}) {
  const hover = useWorkspace((state) =>
    state.hoveredTarget?.nodeId === nodeId
      ? state.hoveredTarget.shell
      : undefined,
  )
  const { previewTarget, clearPreview } = workspaceStore.getState()
  const reduced = useReducedMotion()
  const level = front + 0.02
  const vertex = (x: number, y: number): Point => [
    x * radius,
    y * radius,
    level,
  ]
  const cue = phase?.cutaways.get(nodeId)
  const color = cue ? toneColors[cue] : '#b7d6e8'
  const routes = useMemo(() => {
    if (!cue) return []
    const at = (x: number, y: number): Point => [
      x * radius,
      y * radius,
      level + 0.07,
    ]
    const routes: SceneSignal[] = [
      {
        points: [at(-1.02, 0), at(-0.93, 0)],
        signal: { tone: cue, window: shellWindows.entrance },
      },
      ...rows.flatMap((y): SceneSignal[] => [
        {
          points: [at(-0.93, 0), at(-0.93, y), at(0.78, y)],
          signal: { tone: cue, window: shellWindows.branches },
        },
        {
          points: [at(0.78, y), at(0.78, 0)],
          signal: { tone: cue, window: shellWindows.join },
        },
      ]),
      {
        points: [at(0.78, 0), at(1.02, 0)],
        signal: { tone: cue, window: shellWindows.exit },
      },
    ]
    if (kind === 'lateral')
      routes.push({
        points: [
          at(-0.85, -0.76),
          at(-0.85, -0.93),
          at(0.93, -0.93),
          at(0.93, 0),
        ],
        signal: { tone: cue, window: shellWindows.merge },
      })
    return routes
  }, [cue, kind, level, radius])
  return (
    <>
      <Line points={[vertex(-0.98, 0), vertex(-0.93, 0)]} color={color} />
      <Line
        points={[vertex(-0.93, rows[0]), vertex(-0.93, rows[3])]}
        color={color}
      />
      <Line
        points={[vertex(0.78, rows[0]), vertex(0.78, rows[3])]}
        color={color}
      />
      <Line
        points={[vertex(0.78, 0), vertex(kind === 'lateral' ? 1.02 : 0.99, 0)]}
        color={color}
      />
      {shells.map((shell, i) => {
        const y = rows[i]
        const current = shell.id === selected
        return (
          <group
            key={shell.id}
            onClick={(event) => {
              event.stopPropagation()
              if (event.delta <= 4) select(shell.id)
            }}
            onPointerOver={(event) => {
              event.stopPropagation()
              previewTarget({ nodeId, shell: shell.id })
            }}
            onPointerOut={() => clearPreview({ nodeId, shell: shell.id })}
          >
            <Line
              points={[vertex(-0.93, y), vertex(0.78, y)]}
              color={cue ? color : shell.color}
              lineWidth={current || hover === shell.id || cue ? 2 : 1}
            />
            <RoundedBox
              args={[radius * 0.55, radius * 0.19, 0.08]}
              position={vertex(-0.31, y)}
              radius={0.025}
              smoothness={2}
            >
              <meshStandardMaterial
                color={current ? '#405e6e' : '#244052'}
                emissive={shell.color}
                emissiveIntensity={cue ? 0.32 : current ? 0.27 : 0.07}
              />
            </RoundedBox>
            <RoundedBox
              args={[radius * 0.25, radius * 0.19, 0.08]}
              position={vertex(0.37, y)}
              radius={0.026}
              smoothness={2}
            >
              <meshStandardMaterial
                color={shell.color}
                emissive={shell.color}
                emissiveIntensity={cue ? 0.29 : current ? 0.23 : 0.055}
              />
            </RoundedBox>
            {kind === 'kernel' && (
              <Line
                points={[
                  vertex(0.65, y),
                  vertex(0.65, y + 0.13),
                  vertex(-0.46, y + 0.13),
                  vertex(-0.46, y),
                ]}
                color="#ba9ce7"
                dashed
                dashSize={0.055}
                gapSize={0.04}
              />
            )}
          </group>
        )
      })}
      {kind === 'lateral' && (
        <Line
          points={[
            vertex(-0.85, -0.76),
            vertex(-0.85, -0.93),
            vertex(0.93, -0.93),
            vertex(0.93, 0),
          ]}
          color="#ad9ce8"
          lineWidth={1.2}
        />
      )}
      {phase && !reduced && routes.length > 0 && (
        <ScenePulses phase={phase} routes={routes} />
      )}
    </>
  )
}

export function MicrocolumnBlock({
  node,
  kind,
  position: [x, y, z],
  size: [width, height, depth],
  reveal,
  cue,
  edit,
  phase,
}: {
  node: GraphNode
  kind: MicrocolumnKind
  position: Point
  size: Point
  reveal: number
  cue?: Tone
  edit?: Edit
  phase?: Phase
}) {
  const focus = useWorkspace((state) => state.microcolumn)
  const selected = useWorkspace((state) => state.selectedNodeId === node.id)
  const hovered = useWorkspace(
    (state) => state.hoveredTarget?.nodeId === node.id,
  )
  const toggle = useWorkspace((state) => state.toggleMicrocolumn)
  const preview = useWorkspace((state) => state.previewTarget)
  const clearPreview = useWorkspace((state) => state.clearPreview)
  const select = useWorkspace((state) => state.selectShell)
  const shells = useMemo(() => microcolumnShells(node), [node])
  const radius = Math.min(width, height) * 0.45
  const shell = focus?.nodeId === node.id ? focus.shell : 'kernel'
  const detail = focus?.nodeId === node.id ? focus.detail : 'anatomy'
  const color = node.visual.color
  const expanded = reveal > 0.26
  const cutawayScale = 0.62 + 0.38 * reveal
  const glow = useBlockGlow(
    cue
      ? cue === 'offset'
        ? 0.12
        : 0.39
      : selected
        ? 0.19
        : hovered
          ? 0.12
          : 0.035,
  )

  return (
    <group
      position={[x, y + height / 2, z]}
      onClick={(event) => {
        event.stopPropagation()
        if (event.delta <= 4) toggle(node.id)
      }}
      onPointerOver={(event) => {
        event.stopPropagation()
        preview({ nodeId: node.id })
      }}
      onPointerOut={() => clearPreview({ nodeId: node.id })}
    >
      <RoundedBox args={[width, height, depth]} radius={0.05} smoothness={2}>
        {expanded ? (
          <meshBasicMaterial color="#142334" />
        ) : (
          <animated.meshStandardMaterial
            color="#34556c"
            emissive={cue ? toneColors[cue] : color}
            emissiveIntensity={glow}
            roughness={0.54}
            metalness={0.16}
          />
        )}
        {(selected || hovered) && (
          <Edges color={selected ? '#92d9cb' : '#718b9f'} />
        )}
      </RoundedBox>
      {expanded ? (
        <group scale={[cutawayScale, cutawayScale, 1]}>
          {detail === 'anatomy' ? (
            <Anatomy
              nodeId={node.id}
              shells={shells}
              radius={radius}
              selected={shell}
              channel={focus?.nodeId === node.id ? focus.channel : null}
              cue={phase?.cutaways.get(node.id)}
              edit={edit}
            />
          ) : (
            <Computation
              nodeId={node.id}
              kind={kind}
              shells={shells}
              radius={radius}
              selected={shell}
              select={(id) => select(node.id, id)}
              phase={phase}
            />
          )}
        </group>
      ) : (
        <CompactGlyph kind={kind} width={width} height={height} color={color} />
      )}
    </group>
  )
}
