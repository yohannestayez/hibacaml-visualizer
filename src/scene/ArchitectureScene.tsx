import {
  Component,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import { Grid, Line } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import { useReducedMotion } from 'motion/react'
import { Quaternion, Vector3 } from 'three'
import { NodePreview } from '@/components/math/NodePreview'
import { Button } from '@/components/ui/button'
import {
  signalFor,
  strongerTone,
  toneColors,
  type Tone,
} from '@/data/inference'
import { poolProjectionColor } from '@/data/pool-weights'
import {
  layoutGraph,
  type SceneLabel,
  type SceneLayout,
  type SceneLink,
} from '@/layout/elk-layout'
import { visibleRepresentative } from '@/layout/projection'
import { sceneLateralRoutes } from '@/layout/playback-routes'
import type { Graph } from '@/model/graph-schema'
import {
  microcolumnKind,
  microcolumnInputLabel,
  microcolumnShells,
} from '@/model/microcolumn'
import { useWorkspace } from '@/store/use-workspace'
import { usePlaybackVisuals } from '@/store/use-training'
import type { TourSurfaceStatus, View } from '@/store/workspace-store'
import { useTourSurface } from '@/tour/use-tour-surface'
import { PreviewBlock } from './blocks/PreviewBlock'
import { MicrocolumnBlock } from './blocks/MicrocolumnBlock'
import { getPreview } from './preview-layout'
import { useMicrocolumnExpansion } from './use-microcolumn-expansion'
import { SceneCamera } from './SceneCamera'
import { ScenePulses } from './flow/ScenePulses'

const colors = {
  data: '#79c3c4',
  control: '#ac96e8',
  lateral: '#8caed9',
  skip: '#84b1cc',
  state: '#c2a5f0',
}
const emptyLayout: SceneLayout = { blocks: [], links: [], labels: [] }
type LabelRefs = RefObject<Map<string, HTMLSpanElement>>
type Label = SceneLabel & {
  selected?: boolean
  muted?: boolean
  group?: boolean
  color?: string
  cue?: Tone
}

function SceneMessage({ title, detail }: { title: string; detail?: string }) {
  return (
    <div className="scene-unavailable" role="status">
      <strong>{title}</strong>
      {detail && <span>{detail}</span>}
    </div>
  )
}

class SceneBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

function SceneReadiness({ status }: { status: TourSurfaceStatus }) {
  useTourSurface('scene', status)
  return null
}

function SceneFallback({ retry }: { retry: () => void }) {
  useTourSurface('scene', 'fallback')
  return (
    <div className="scene-unavailable" role="status">
      <strong>3D preview is unavailable</strong>
      <span>Continue with the graph, Inspector, and timeline.</span>
      <Button type="button" variant="outline" size="sm" onClick={retry}>
        Retry 3D preview
      </Button>
    </div>
  )
}

function ProjectLabels({
  labels,
  elements,
}: {
  labels: Label[]
  elements: LabelRefs
}) {
  const point = useRef(new Vector3())
  const canvas = useThree((state) => state.gl.domElement)
  const invalidate = useThree((state) => state.invalidate)
  const reserved = useRef<
    { left: number; top: number; right: number; bottom: number }[]
  >([])

  useEffect(() => {
    const frame = canvas.closest('.scene-frame')
    if (!frame) return
    const overlays = Array.from(
      frame.querySelectorAll(
        '.scene-heading > *, .frame-view, .scene-controls',
      ),
    )
    function measure() {
      const area = canvas.getBoundingClientRect()
      reserved.current = overlays.map((overlay) => {
        const rect = overlay.getBoundingClientRect()
        return {
          left: rect.left - area.left - 4,
          top: rect.top - area.top - 4,
          right: rect.right - area.left + 4,
          bottom: rect.bottom - area.top + 4,
        }
      })
      invalidate()
    }
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    for (const overlay of overlays) observer.observe(overlay)
    measure()
    return () => observer.disconnect()
  }, [canvas, invalidate])
  const ordered = useMemo(() => {
    const priority = (label: Label) =>
      label.selected ? 2 : label.group ? 1 : 0
    return [...labels].sort((a, b) => priority(b) - priority(a))
  }, [labels])
  useFrame(({ camera, size }) => {
    const entries = ordered.flatMap(({ id, point: coordinates }) => {
      const element = elements.current.get(id)
      if (!element) return []
      const projected = point.current.set(...coordinates).project(camera)
      return [
        {
          element,
          x: ((projected.x + 1) * size.width) / 2,
          y: ((1 - projected.y) * size.height) / 2,
          inFrame:
            Math.abs(projected.x) < 1 &&
            Math.abs(projected.y) < 1 &&
            Math.abs(projected.z) < 1,
          halfWidth: element.offsetWidth / 2 + 2,
          halfHeight: element.offsetHeight / 2 + 2,
        },
      ]
    })
    const positions: {
      x: number
      y: number
      halfWidth: number
      halfHeight: number
    }[] = []
    for (const { element, x, y, inFrame, halfWidth, halfHeight } of entries) {
      const shifted =
        inFrame && x >= halfWidth && x <= size.width - halfWidth
          ? [0, -16, 16, -32, 32]
              .map((offset) => y + offset)
              .find(
                (candidate) =>
                  candidate >= halfHeight &&
                  candidate <= size.height - halfHeight &&
                  reserved.current.every(
                    (area) =>
                      x + halfWidth <= area.left ||
                      x - halfWidth >= area.right ||
                      candidate + halfHeight <= area.top ||
                      candidate - halfHeight >= area.bottom,
                  ) &&
                  positions.every(
                    (placed) =>
                      Math.abs(x - placed.x) >= halfWidth + placed.halfWidth ||
                      Math.abs(candidate - placed.y) >=
                        halfHeight + placed.halfHeight,
                  ),
              )
          : undefined
      element.style.visibility = shifted === undefined ? 'hidden' : 'visible'
      if (shifted === undefined) continue
      positions.push({ x, y: shifted, halfWidth, halfHeight })
      element.style.left = `${x}px`
      element.style.top = `${shifted}px`
    }
  })
  return null
}

function Cable({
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
      : colors[kind]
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
      <Line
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
        opacity={
          projection
            ? 1
            : cue
              ? cue === 'offset'
                ? 0.55
                : 0.95
              : highlighted
                ? muted
                  ? 0.49
                  : 0.96
                : muted
                  ? 0.27
                  : lateralColumns
                    ? 0.52
                    : 0.72
        }
        dashed={
          cue === 'gradient' ||
          kind === 'control' ||
          kind === 'state' ||
          cue === 'offset' ||
          cue === 'saved'
        }
        dashSize={0.14}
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

type Request = {
  graph: Graph
  view: View
  layout: SceneLayout | null
  attempt: number
  error?: string
}

function useArchitectureLayout(graph: Graph, view: View, attempt: number) {
  const [ready, setReady] = useState<Request | null>(null)
  useEffect(() => {
    if (!graph.columnBank) return
    let current = true
    void layoutGraph(graph, view).then(
      (layout) => {
        if (current) setReady({ graph, view, layout, attempt })
      },
      (error: unknown) => {
        if (current)
          setReady({
            graph,
            view,
            attempt,
            layout: null,
            error:
              error instanceof Error ? error.message : 'Unknown layout error',
          })
      },
    )
    return () => {
      current = false
    }
  }, [graph, view, attempt])

  const legacy = useMemo<SceneLayout>(() => {
    if (graph.columnBank) return emptyLayout
    const { blocks, links } = getPreview(graph, view)
    return {
      blocks,
      links: links.map((link, i) => ({ ...link, id: `preview-${i}` })),
      labels: [],
    }
  }, [graph, view])
  if (!graph.columnBank) return { layout: legacy, error: undefined }
  return ready?.graph === graph &&
    ready.view === view &&
    ready.attempt === attempt
    ? ready
    : { layout: null, error: undefined }
}

export default function ArchitectureScene({
  graph,
  highlightedInputId,
}: {
  graph: Graph
  highlightedInputId?: string
}) {
  const view = useWorkspace((state) => state.view)
  const selectedNodeId = useWorkspace((state) => state.selectedNodeId)
  const hoveredTarget = useWorkspace((state) => state.hoveredTarget)
  const mode = useWorkspace((state) => state.mode)
  const microcolumn = useWorkspace((state) => state.microcolumn)
  const selectNode = useWorkspace((state) => state.selectNode)
  const clearPreview = useWorkspace((state) => state.clearPreview)
  const [attempt, setAttempt] = useState(0)
  const retry = () => setAttempt((n) => n + 1)
  const { layout: compact, error } = useArchitectureLayout(graph, view, attempt)
  const { shown, error: cutawayError } = useMicrocolumnExpansion(
    graph,
    view,
    compact,
    microcolumn?.nodeId ?? null,
    attempt,
  )
  const layout = shown?.layout ?? compact
  const elements = useRef(new Map<string, HTMLSpanElement>())
  const training = mode === 'training'
  const reduced = useReducedMotion()
  const {
    inference,
    phase,
    complete,
    pendingSupport,
    support,
    preview,
    training: playback,
  } = usePlaybackVisuals(graph)
  const blocks =
    layout?.blocks.filter((block) => training || !block.trainingOnly) ?? []
  const visible = new Set(blocks.map(({ node }) => node.id))
  const selected = visibleRepresentative(graph, selectedNodeId, visible)
  const hovered = visibleRepresentative(graph, hoveredTarget?.nodeId, visible)
  const focusedColumn = selectedNodeId
    ? inference?.columnByNode.get(selectedNodeId)?.id
    : undefined
  const lateralPhase = phase?.id === 'lateral'
  const signalSupport = playback.detail && preview ? preview : support
  const cues = new Map<string, Tone>()
  for (const [id, tone] of phase?.nodes ?? []) {
    if (complete && id !== 'output') continue
    const target =
      inference?.columnByNode.get(id) && view.kind === 'network'
        ? inference.columnByNode.get(id)?.id
        : id === 'normalize' && visible.has('tokens')
          ? 'tokens'
          : visibleRepresentative(graph, id, visible)
    if (
      target &&
      (phase?.id !== 'mask' ||
        !inference?.columnByNode.has(target) ||
        support.has(target))
    )
      cues.set(target, strongerTone(cues.get(target), tone))
  }
  const links = (() => {
    if (!layout) return []
    const visibleLinks = layout.links.filter((link) => {
      if (link.trainingOnly && !training) return false
      if (
        link.columnId &&
        (pendingSupport || !signalSupport.has(link.columnId))
      )
        return false
      return (
        !link.lateralColumns ||
        (!lateralPhase && !!selected && link.lateralColumns.includes(selected))
      )
    })
    if (lateralPhase && inference && layout.bank) {
      visibleLinks.push(...sceneLateralRoutes(inference, layout, focusedColumn))
    }
    if (lateralPhase && phase) {
      const sum = visibleLinks.find(({ id }) => id === 'lateral-inputs')
      const offset = sum?.inputIds?.filter(
        (key) => phase.inputs.get(key)?.tone === 'offset',
      )
      if (sum && offset?.length)
        visibleLinks.push({
          ...sum,
          id: 'lateral-inputs:offset',
          inputIds: offset,
          points: sum.points.map(([x, y, z]) => [x, y - 0.12, z]),
        })
    }
    return visibleLinks.map((link) => ({
      link,
      signal:
        !complete && link.inputIds
          ? signalFor(phase, link.inputIds)
          : undefined,
    }))
  })()
  const pulseRoutes = links.flatMap(({ link, signal }) =>
    signal ? [{ points: link.points, signal }] : [],
  )
  const sceneLabels: Label[] = (layout?.labels ?? []).map((label) => ({
    ...label,
    group: true,
  }))
  const hoverNode =
    hoveredTarget?.owner !== 'flow'
      ? graph.nodes.find(({ id }) => id === hoveredTarget?.nodeId)
      : undefined

  for (const block of blocks) {
    const {
      node,
      kind,
      size,
      position: [x, y, z],
    } = block
    const muted =
      kind === 'tower' &&
      graph.columnBank !== undefined &&
      (pendingSupport || !support.has(node.id))
    if (shown?.openId === node.id && shown.reveal > 0.55) {
      const radius = Math.min(size[0], size[1]) * 0.45
      const midY = y + size[1] / 2
      if (
        microcolumn?.nodeId === node.id &&
        microcolumn.detail === 'computation'
      ) {
        const lane = microcolumnShells(node).findIndex(
          ({ id }) => id === microcolumn.shell,
        )
        const laneY = ([0.64, 0.21, -0.21, -0.64][lane] ?? 0.64) * radius + midY
        sceneLabels.push(
          {
            id: 'cutaway-input',
            label: microcolumnInputLabel(microcolumnKind(node.visual)),
            point: [x - 0.92 * radius, midY + 0.82 * radius, z + 0.5],
          },
          {
            id: 'cutaway-projection',
            label: 'Projection + tanh',
            point: [x - 0.31 * radius, laneY + 0.12, z + 0.53],
          },
          {
            id: 'cutaway-precision',
            label: 'Precision gate',
            point: [x + 0.37 * radius, laneY + 0.12, z + 0.53],
          },
          {
            id: 'cutaway-output',
            label: node.type === 'lateral' ? 'Concat + skips' : 'Concat',
            point: [x + 0.78 * radius, midY + 0.82 * radius, z + 0.5],
          },
        )
      } else {
        const anchors = [
          [-0.88, 0.91],
          [0.88, 0.91],
          [-0.88, -0.91],
          [0.88, -0.91],
        ]
        for (const [index, shell] of microcolumnShells(node).entries()) {
          const [sx, sy] = anchors[index]
          sceneLabels.push({
            id: `cutaway-${shell.id}`,
            label: shell.short,
            color: shell.color,
            cue: phase?.cutaways.get(node.id),
            selected:
              microcolumn?.nodeId === node.id && microcolumn.shell === shell.id,
            point: [x + sx * radius, midY + sy * radius, z + 0.55],
          })
        }
      }
      continue
    }
    if (
      kind === 'tower' &&
      graph.columnBank &&
      selected !== node.id &&
      hovered !== node.id &&
      (!cues.has(node.id) || !support.has(node.id))
    )
      continue
    sceneLabels.push({
      id: node.id,
      label: block.label,
      selected: selected === node.id,
      cue: cues.get(node.id),
      muted,
      point: [
        x,
        y + (kind === 'tower' ? size[1] + 0.23 : size[1] / 2),
        z + size[2] / 2 + 0.1,
      ],
    })
  }

  const requested = microcolumn?.nodeId
  const settled = requested
    ? shown?.openId === requested && shown.reveal === 1
    : !shown?.openId
  const status =
    error || cutawayError
      ? 'fallback'
      : compact && settled
        ? 'ready'
        : 'loading'
  const fallback = <SceneFallback retry={retry} />
  return (
    <SceneBoundary key={attempt} fallback={fallback}>
      <Canvas
        data-weight-projection={highlightedInputId}
        fallback={fallback}
        data-hovered={
          hoveredTarget !== null &&
          hoveredTarget.source !== 'keyboard' &&
          hoveredTarget.owner !== 'flow'
        }
        aria-label="Interactive 3D architecture"
        dpr={[1, 1.75]}
        frameloop="demand"
        onPointerMissed={() => selectNode(null)}
        onPointerLeave={() => {
          if (
            hoveredTarget &&
            hoveredTarget.source !== 'keyboard' &&
            hoveredTarget.owner !== 'flow'
          )
            clearPreview(hoveredTarget)
        }}
      >
        <SceneReadiness status={status} />
        {compact && (
          <SceneCamera
            graph={graph}
            compact={compact}
            expanded={shown?.cameraLayout ?? null}
            shownId={shown?.openId ?? null}
            wantedId={cutawayError ? null : (microcolumn?.nodeId ?? null)}
            training={training}
            kind={view.kind}
          />
        )}
        <ambientLight intensity={0.8} />
        <directionalLight
          position={[0, 7, 5]}
          intensity={1.9}
          color="#d1e7f8"
        />
        <pointLight position={[-3, 3, -3]} intensity={18} color="#6de2d5" />
        <pointLight position={[4, 3, -2]} intensity={23} color="#9b88fb" />
        <fog attach="fog" args={['#111a24', 22, 55]} />
        <Grid
          position={[0, view.kind === 'network' ? -0.035 : -4.3, 0]}
          args={[43, 43]}
          cellSize={0.44}
          cellThickness={0.5}
          cellColor="#243c4f"
          sectionSize={2.2}
          sectionThickness={0.8}
          sectionColor="#324d62"
          fadeDistance={34}
          fadeStrength={1.8}
        />
        {layout?.bank && (
          <mesh position={layout.bank.position} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[layout.bank.width, layout.bank.depth]} />
            <meshBasicMaterial color="#233746" transparent opacity={0.48} />
          </mesh>
        )}
        {links.map(({ link, signal }) => {
          const lateral = link.lateralColumns
          const muted = lateral?.some((column) => !support.has(column)) ?? false
          const incident = [selected, hovered].some(
            (id) => id && (link.columnId === id || link.nodeIds?.includes(id)),
          )
          return (
            <Cable
              key={link.id}
              link={link}
              muted={muted}
              highlighted={incident}
              projection={
                highlightedInputId !== undefined &&
                !!link.inputIds?.includes(highlightedInputId)
              }
              cue={signal?.tone}
            />
          )
        })}
        {phase && !reduced && pulseRoutes.length > 0 && (
          <ScenePulses phase={phase} routes={pulseRoutes} />
        )}
        {blocks.map(({ node, position, size, kind, muted }) => {
          const microKind =
            view.kind === 'column' ? microcolumnKind(node.visual) : undefined
          return microKind ? (
            <MicrocolumnBlock
              key={node.id}
              node={node}
              kind={microKind}
              position={position}
              size={size}
              reveal={shown?.openId === node.id ? shown.reveal : 0}
              cue={cues.get(node.id)}
              edit={
                playback.at?.event.edit?.nodeId === node.id
                  ? playback.at.event.edit
                  : undefined
              }
              phase={phase?.cutaways.has(node.id) ? phase : undefined}
            />
          ) : (
            <PreviewBlock
              key={node.id}
              node={node}
              position={position}
              size={size}
              kind={kind}
              selected={selected === node.id}
              hovered={hovered === node.id}
              cue={cues.get(node.id)}
              trialPreview={kind === 'tower' && !!preview?.has(node.id)}
              muted={
                graph.columnBank && kind === 'tower'
                  ? pendingSupport || !support.has(node.id)
                  : muted
              }
            />
          )
        })}
        <ProjectLabels labels={sceneLabels} elements={elements} />
        <EffectComposer multisampling={0}>
          <Bloom intensity={0.19} luminanceThreshold={0.66} mipmapBlur />
        </EffectComposer>
      </Canvas>
      {error ? (
        <SceneFallback retry={retry} />
      ) : (
        !layout && <SceneMessage title="Laying out the architecture…" />
      )}
      {cutawayError && (
        <div role="status" className="cutaway-error">
          <p>{cutawayError}</p>
          <Button type="button" variant="outline" size="sm" onClick={retry}>
            Retry cutaway
          </Button>
        </div>
      )}
      <div className="scene-annotations" aria-hidden="true">
        {sceneLabels.map(
          ({ id, label, muted, selected, group, color, cue }) => (
            <span
              key={id}
              data-muted={muted}
              data-group={group}
              data-cue={cue}
              style={
                cue || color
                  ? { color: cue ? toneColors[cue] : color }
                  : undefined
              }
              className={
                selected ? 'scene-label scene-label-active' : 'scene-label'
              }
              ref={(element) => {
                if (element) elements.current.set(id, element)
                else elements.current.delete(id)
              }}
            >
              {label}
            </span>
          ),
        )}
      </div>
      {hoverNode && (
        <NodePreview
          className="scene-hover"
          node={hoverNode}
          shellId={hoveredTarget?.shell}
          channel={hoveredTarget?.channel}
        />
      )}
    </SceneBoundary>
  )
}
