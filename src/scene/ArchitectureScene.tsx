import {
  Component,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { SceneEnvironment } from './SceneEnvironment'
import { ProjectLabels, type Label } from './labels/ProjectLabels'
import { Cable } from './connections/Cable'
import { softenCorners } from './connections/path'
import { Canvas } from '@react-three/fiber'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import { useReducedMotion } from 'motion/react'

import { NodePreview } from '@/components/math/NodePreview'
import { Button } from '@/components/ui/button'
import {
  signalFor,
  strongerTone,
  toneColors,
  type Tone,
} from '@/data/inference'

import { layoutGraph, type SceneLayout } from '@/layout/elk-layout'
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

const emptyLayout: SceneLayout = { blocks: [], links: [], labels: [] }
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
      if (link.columnId && (pendingSupport || !support.has(link.columnId)))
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
      link: { ...link, points: softenCorners(link.points) },
      signal:
        !complete && link.inputIds
          ? signalFor(phase, link.inputIds)
          : undefined,
    }))
  })()
  const pulseRoutes = links.flatMap(({ link, signal }) =>
    signal ? [{ points: link.points, signal }] : [],
  )
  const sceneLabels: Label[] = (
    shown?.openId ? [] : (layout?.labels ?? [])
  ).map((label) => ({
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
        const laneY = midY + 0.92 * radius
        for (const [index, shell] of microcolumnShells(node).entries()) {
          sceneLabels.push({
            id: 'cutaway-row-' + shell.id,
            label: shell.short,
            selected: shell.id === microcolumn.shell,
            point: [
              x - radius * 1.23,
              midY + [0.64, 0.21, -0.21, -0.64][index] * radius,
              z + 0.5,
            ],
            color: shell.color,
          })
        }
        sceneLabels.push(
          {
            id: 'cutaway-input',
            label: microcolumnInputLabel(microcolumnKind(node.visual)),
            point: [x - 0.92 * radius, midY - 1.03 * radius, z + 0.5],
          },
          {
            id: 'cutaway-projection',
            label: 'Projection',
            point: [x - 0.25 * radius, laneY + 0.12, z + 0.53],
          },
          {
            id: 'cutaway-precision',
            label: 'Gate',
            point: [x + 0.48 * radius, laneY + 0.12, z + 0.53],
          },
          {
            id: 'cutaway-output',
            label: node.type === 'lateral' ? 'Concat + skips' : 'Concat',
            point: [x + 0.78 * radius, midY - 1.03 * radius, z + 0.5],
          },
        )
      } else {
        const anchors = [
          [-0.91, 0.64],
          [0.87, 0.84],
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
      !support.has(node.id)
    )
      continue
    if (
      shown?.openId &&
      shown.reveal > 0.55 &&
      hovered !== node.id &&
      selected !== node.id &&
      !cues.has(node.id)
    )
      continue
    sceneLabels.push({
      id: node.id,
      label: block.label,
      selected: selected === node.id,
      hovered: hovered === node.id,
      tower: kind === 'tower',
      column: view.kind === 'column',
      size: size[0],
      cue: cues.get(node.id),
      muted,
      point: [
        x,
        y +
          (kind === 'tower'
            ? size[1] + 0.08
            : view.kind === 'column'
              ? size[1] / 2
              : 0),
        z + (kind === 'tower' ? 0 : size[2] / 2),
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
        <SceneEnvironment
          layout={layout}
          network={view.kind === 'network'}
          training={training}
        />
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
              muted={muted || (!!(selected || hovered) && !incident && !signal)}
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
        <ProjectLabels
          labels={sceneLabels}
          elements={elements}
          blocks={blocks}
        />
        <EffectComposer multisampling={4}>
          <Bloom intensity={0.31} luminanceThreshold={0.8} mipmapBlur />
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
              data-label-id={id}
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
