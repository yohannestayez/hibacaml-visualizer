import type { Edit } from '@/data/training/replay'
import { useMemo } from 'react'
import { animated, useSpring } from '@react-spring/three'
import { Edges, Line, RoundedBox } from '@react-three/drei'

import { useReducedMotion } from 'motion/react'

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
import { ShellAssembly } from './ShellAssembly'
import { ScenePulses } from '../flow/ScenePulses'
import { useBlockGlow } from './use-block-glow'

const front = 0.42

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
            <group position={vertex(-0.31, y)}>
              {[-1, 0, 1].map((offset) => (
                <mesh
                  key={offset}
                  position={[offset * radius * 0.13, 0, 0.045]}
                >
                  <boxGeometry args={[0.045, radius * 0.1, 0.01]} />
                  <meshBasicMaterial color={shell.color} />
                </mesh>
              ))}
            </group>
            <mesh position={vertex(0.66, y)}>
              <boxGeometry args={[radius * 0.1, radius * 0.13, 0.07]} />
              <meshStandardMaterial
                color={shell.color}
                emissive={shell.color}
                emissiveIntensity={0.24}
              />
            </mesh>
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
  const cutawayScale = 0.6 + 0.4 * reveal
  const reduced = useReducedMotion()
  const [transition] = useSpring(
    {
      from: { scale: 0.87 },
      scale: 1,
      reset: expanded,
      immediate: !!reduced,
      config: { duration: 325 },
    },
    [detail, expanded, reduced],
  )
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
      {expanded && detail === 'anatomy' ? (
        <group rotation={[Math.PI / 2, 0, 0]}>
          <mesh>
            <cylinderGeometry args={[radius * 1.03, radius * 1.06, 0.32, 96]} />
            <meshStandardMaterial
              color="#162638"
              roughness={0.5}
              metalness={0.4}
            />
          </mesh>
          <mesh position={[0, 0.16, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[radius * 0.99, radius * 0.014, 8, 96]} />
            <meshStandardMaterial
              color="#8193ac"
              roughness={0.4}
              metalness={0.6}
            />
          </mesh>
        </group>
      ) : (
        <RoundedBox args={[width, height, depth]} radius={0.075} smoothness={2}>
          {expanded ? (
            <meshStandardMaterial
              color="#152131"
              metalness={0.3}
              roughness={0.52}
            />
          ) : (
            <animated.meshStandardMaterial
              color="#2b4059"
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
      )}
      {expanded ? (
        <animated.group scale={transition.scale}>
          <group scale={[cutawayScale, cutawayScale, cutawayScale]}>
            {detail === 'anatomy' ? (
              <ShellAssembly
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
        </animated.group>
      ) : (
        <CompactGlyph kind={kind} width={width} height={height} color={color} />
      )}
    </group>
  )
}
