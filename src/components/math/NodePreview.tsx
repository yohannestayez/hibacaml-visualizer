import type { GraphNode } from '@/model/graph-schema'
import {
  microcolumnShells,
  neuronLabel,
  type ShellId,
} from '@/model/microcolumn'
import { dimensionMath, shapeMath } from '@/model/notation'
import { MathInline } from './Math'

export function NodePreview({
  node,
  shellId,
  channel,
  className,
}: {
  node: GraphNode
  shellId?: ShellId
  channel?: number
  className: string
}) {
  const shell =
    shellId && microcolumnShells(node).find(({ id }) => id === shellId)
  return (
    <div className={`node-preview ${className}`} aria-hidden="true">
      <strong>{node.label}</strong>
      {shell ? (
        channel !== undefined ? (
          <span>
            {neuronLabel(shell, channel)} · {shell.label}
          </span>
        ) : (
          <span>
            {shell.label} ·{' '}
            <MathInline value={dimensionMath(shell.dimension ?? shell.width)} />{' '}
            neurons
          </span>
        )
      ) : (
        node.outputShape.length > 0 && (
          <MathInline value={shapeMath(node.outputShape)} />
        )
      )}
    </div>
  )
}
