import type { Graph, GraphNode, ParameterTensor } from './graph-schema.ts'
import type { Shell, ShellId } from './microcolumn.ts'

export function shapeLabel(shape: (string | number)[]) {
  return shape.length === 0 ? 'scalar' : shape.join(' × ')
}

export function tensorCount(tensors: readonly ParameterTensor[]) {
  return tensors.reduce(
    (sum, tensor) =>
      sum + tensor.shape.reduce((size, dimension) => size * dimension, 1),
    0,
  )
}

export function documentedParameterCount(
  graph: Graph,
  node: GraphNode,
): number | undefined {
  if (node.type !== 'group') {
    return node.parameterTensors === undefined
      ? undefined
      : tensorCount(node.parameterTensors)
  }
  const children = new Map<string, GraphNode[]>()
  for (const entry of graph.nodes) {
    if (entry.group === undefined) continue
    const siblings = children.get(entry.group) ?? []
    siblings.push(entry)
    children.set(entry.group, siblings)
  }
  let total = 0
  const pending = [...(children.get(node.id) ?? [])]
  if (!pending.length) return undefined
  for (const child of pending) {
    if (child.type === 'group') {
      const members = children.get(child.id)
      if (!members?.length) return undefined
      pending.push(...members)
    } else {
      if (child.parameterTensors === undefined) return undefined
      total += tensorCount(child.parameterTensors)
    }
  }
  return total
}

export function shellTensors(
  node: GraphNode,
  shell: ShellId,
  channel: number | null,
) {
  const tensors = node.parameterTensors?.filter(
    (tensor) => tensor.shell === shell,
  )
  if (!tensors?.length) return undefined
  return channel === null
    ? tensors
    : tensors.map((tensor) => ({ ...tensor, shape: tensor.shape.slice(0, -1) }))
}

export function documentedShellTensors(
  shells: Shell[],
  featureWidth: number,
  recurrent: boolean,
): ParameterTensor[] {
  return shells.flatMap(({ id: shell, label, width }) => [
    {
      label: `${label} · Incoming weights`,
      shape: [featureWidth, width],
      shell,
    },
    { label: `${label} · Bias`, shape: [width], shell },
    { label: `${label} · Log precision`, shape: [width], shell },
    ...(recurrent
      ? [
          {
            label: `${label} · Recurrent weights`,
            shape: [width, width],
            shell,
          },
        ]
      : []),
  ])
}
