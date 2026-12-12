import {
  BaseEdge,
  Handle,
  Position,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { memo, useId, type CSSProperties } from 'react'
import { MathProse } from '@/components/math/Math'
import { toneColors, type Signal, type Tone } from '@/data/inference'
import { poolProjectionColor } from '@/data/pool-weights'
import type { PositionedItem, RoutedWire } from '@/layout/flow-layout'
import { plainText } from '@/model/notation'
import { useWorkspace } from '@/store/use-workspace'
import type { HoverTarget } from '@/store/workspace-store'
import { dashPatterns, flowColors } from './connection-style'

export type DiagramNode = Node<
  {
    item: PositionedItem
    active?: boolean
    preview?: boolean
    hovered: boolean
    cue?: Tone
    disclose: (item: PositionedItem) => void
  },
  'architecture'
>

export type DiagramEdge = Edge<
  {
    wire: RoutedWire
    emphasized: boolean
    projection?: boolean
    signal?: Signal
  },
  'connection'
>

export const FlowCard = memo(function FlowCard({
  data,
  selected,
}: NodeProps<DiagramNode>) {
  const { item, active, hovered, cue, disclose } = data
  const { address, label } = item
  const detailId = useId()
  const select = useWorkspace((state) => state.selectNode)
  const selectShell = useWorkspace((state) => state.selectShell)
  const preview = useWorkspace((state) => state.previewTarget)
  const clear = useWorkspace((state) => state.clearPreview)
  const compactName = label
    .replace('Class probabilities', 'Probabilities')
    .replace('Composer correction', 'Composer')
    .replace('K₁ · First kernel stage', 'K₁ · First stage')
    .replace('K₂ · Final kernel stage', 'K₂ · Final stage')
    .replace('L · Lateral refinement', 'L · Refinement')
  const name = item.kind === 'column' ? `Column ${label}` : label
  const accessibleName =
    item.kind === 'column'
      ? `${name}, ${item.role}, ${active === undefined ? 'support pending' : active ? 'active' : 'outside support'}${data.preview ? ', in preview' : ''}`
      : item.kind === 'shell'
        ? `${label}, ${item.detail ? plainText(item.detail) : ''}`
        : name
  const previewAddress: HoverTarget | undefined = address && {
    ...address,
    owner: 'flow',
  }

  function activate() {
    if (!address) return
    if (address.shell) selectShell(address.nodeId, address.shell)
    else select(address.nodeId)
  }

  return (
    <div
      className="flow-card"
      data-kind={item.kind}
      data-expanded={item.expanded || undefined}
      data-active={active}
      data-trial-preview={data.preview || undefined}
      data-hovered={hovered}
      data-selected={selected}
      data-cue={cue}
      style={
        {
          '--node-accent': item.color,
          '--cue-color': cue && toneColors[cue],
        } as CSSProperties
      }
    >
      <Handle type="target" position={Position.Top} isConnectable={false} />
      {item.skipPort && (
        <Handle
          id="skip"
          type="target"
          position={Position.Left}
          style={{ top: '76%' }}
          isConnectable={false}
        />
      )}
      <div className="flow-card-heading">
        {address ? (
          <button
            id={address.shell ? undefined : `graph-node-${address.nodeId}`}
            type="button"
            className="flow-card-label nodrag nopan"
            aria-pressed={selected}
            aria-label={accessibleName}
            aria-describedby={
              item.detail && item.kind !== 'shell' ? detailId : undefined
            }
            onClick={activate}
            onPointerEnter={() => previewAddress && preview(previewAddress)}
            onPointerLeave={() => previewAddress && clear(previewAddress)}
            onFocus={(event) => {
              if (
                previewAddress &&
                event.currentTarget.matches(':focus-visible')
              )
                preview({ ...previewAddress, source: 'keyboard' })
            }}
            onBlur={() =>
              previewAddress && clear({ ...previewAddress, source: 'keyboard' })
            }
          >
            <span title={label}>{compactName}</span>
            {item.detail && (
              <>
                <small aria-hidden="true">
                  <MathProse content={item.detail} />
                </small>
                {item.kind !== 'shell' && (
                  <span id={detailId} className="sr-only">
                    {plainText(item.detail)}
                  </span>
                )}
              </>
            )}
          </button>
        ) : (
          <span className="flow-card-label">
            <span title={label}>{compactName}</span>
            {item.detail && (
              <small>
                <MathProse content={item.detail} />
              </small>
            )}
          </span>
        )}
        {item.disclosure && (
          <button
            type="button"
            className="flow-disclose nodrag nopan"
            aria-expanded={
              item.disclosure === 'column' ? undefined : !!item.expanded
            }
            aria-label={`${item.disclosure === 'column' ? 'Open' : item.expanded ? 'Collapse' : 'Expand'} ${name}`}
            onClick={() => {
              if (previewAddress) clear(previewAddress)
              disclose(item)
            }}
          >
            {item.expanded ? (
              <ChevronDown aria-hidden="true" />
            ) : (
              <ChevronRight aria-hidden="true" />
            )}
          </button>
        )}
      </div>
      <Handle type="source" position={Position.Bottom} isConnectable={false} />
    </div>
  )
})

export const FlowConnection = memo(function FlowConnection({
  id,
  data,
  markerEnd,
}: EdgeProps<DiagramEdge>) {
  if (!data) return null
  const { wire, emphasized, signal, projection } = data
  const color = projection
    ? poolProjectionColor
    : signal
      ? toneColors[signal.tone]
      : flowColors[wire.kind]
  return wire.paths.map((points, index) => {
    const [first, second = first] = points.slice(
      Math.floor((points.length - 1) / 2),
    )
    const count =
      index === 0 && wire.origins.length > 1 ? wire.origins.length : undefined
    const path = points
      .map(({ x, y }, i) => `${i ? 'L' : 'M'}${x},${y}`)
      .join(' ')
    return (
      <BaseEdge
        key={index}
        id={`${id}:${index}`}
        path={path}
        label={index === 0 ? (wire.label ?? count?.toString()) : undefined}
        labelX={(first.x + second.x) / 2}
        labelY={(first.y + second.y) / 2 - 3 + (wire.labelOffset ?? 0)}
        labelStyle={{
          fill: color,
          fontSize: 10,
          fontWeight: 650,
        }}
        labelBgStyle={{ fill: '#111a24' }}
        labelBgPadding={[4, 2]}
        markerEnd={index === wire.paths.length - 1 ? markerEnd : undefined}
        interactionWidth={0}
        data-weight-projection={projection || undefined}
        style={{
          stroke: color,
          strokeWidth: projection ? 3 : signal || emphasized ? 1.95 : 1.2,
          strokeDasharray:
            signal?.tone === 'offset' || signal?.tone === 'gradient'
              ? '3 5'
              : dashPatterns[wire.kind],
          opacity: projection
            ? 1
            : signal
              ? signal.tone === 'offset'
                ? 0.67
                : 1
              : emphasized
                ? 1
                : wire.kind === 'data'
                  ? 0.65
                  : 0.8,
        }}
      />
    )
  })
})
