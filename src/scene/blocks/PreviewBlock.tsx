import { ColumnTower } from './ColumnTower'
import { ProcessingBlock } from './ProcessingBlock'
import type { Tone } from '@/data/inference'
import type { GraphNode } from '@/model/graph-schema'
import { useWorkspace } from '@/store/use-workspace'

type Point = [number, number, number]

export function PreviewBlock({
  node,
  position,
  size,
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
      {kind === 'tower' ? (
        <ColumnTower
          size={size}
          selected={selected}
          hovered={hovered}
          muted={muted}
          cue={cue}
          trialPreview={trialPreview}
        />
      ) : (
        <ProcessingBlock
          node={node}
          size={size}
          selected={selected}
          hovered={hovered}
          cue={cue}
        />
      )}
    </group>
  )
}
