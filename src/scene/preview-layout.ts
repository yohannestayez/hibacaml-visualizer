import type { Graph, GraphNode } from '../model/graph-schema.ts'
import type { View } from '../store/workspace-store.ts'

type Point = [number, number, number]

type Block = {
  node: GraphNode
  label: string
  position: Point
  size: Point
  kind?: 'tower'
  muted?: boolean
}

export type PreviewLink = {
  points: Point[]
  kind: 'data' | 'control' | 'lateral'
}

function link(kind: PreviewLink['kind'], ...points: Point[]): PreviewLink {
  return { points, kind }
}

function networkPreview(graph: Graph) {
  const input = graph.nodes.find(({ id }) => id === 'input')
  const selector = graph.nodes.find(({ id }) => id === 'selector')
  const composer = graph.nodes.find(({ id }) => id === 'composer')
  const output = graph.nodes.find(({ id }) => id === 'output')
  if (!input || !selector || !composer || !output)
    return { blocks: [], links: [] }

  const active = selector.params.exampleActive
  const towers: Block[] = graph.nodes
    .filter((node) => node.type === 'group' && node.group === undefined)
    .map((node, index) => ({
      node,
      label:
        typeof node.params.role === 'string' ? node.params.role : node.label,
      position: [-1.42 + index * 1.42, 0, 0],
      size: [0.91, 2.04, 0.96],
      kind: 'tower',
      muted: Array.isArray(active) && !active.includes(node.id),
    }))
  const selectedTowers = towers.filter((tower) => !tower.muted)
  const blocks: Block[] = [
    {
      node: input,
      label: 'Input',
      position: [-4.82, 0, 0.64],
      size: [1.08, 0.23, 1.12],
    },
    {
      node: selector,
      label: 'Selector',
      position: [-3.26, 0, 0.64],
      size: [1.28, 0.43, 1.24],
    },
    ...towers,
    {
      node: composer,
      label: 'Composer',
      position: [3.25, 0, 0.64],
      size: [1.27, 0.49, 1.3],
    },
    {
      node: output,
      label: 'Output',
      position: [4.82, 0, 0.64],
      size: [1.08, 0.23, 1.12],
    },
  ]
  const links = [
    link('data', [-4.29, 0.12, 0.64], [-3.9, 0.12, 0.64]),
    link('data', [3.89, 0.13, 0.64], [4.28, 0.13, 0.64]),
  ]
  const lastTower = towers.at(-1)
  if (lastTower) {
    links.push(
      link(
        'control',
        [-3.26, 0.3, 0.02],
        [-3.26, 0.3, -0.87],
        [lastTower.position[0], 0.3, -0.87],
      ),
    )
    for (const {
      position: [x],
    } of towers) {
      links.push(link('control', [x, 0.3, -0.87], [x, 0.3, -0.47]))
    }
  }
  const lastSelected = selectedTowers.at(-1)
  if (lastSelected) {
    links.push(
      link(
        'data',
        [-4.82, 0.09, 1.2],
        [-4.82, 0.09, 1.53],
        [lastSelected.position[0], 0.09, 1.53],
      ),
    )
    links.push(
      link(
        'data',
        [selectedTowers[0].position[0], 0.2, 0.87],
        [2.65, 0.2, 0.87],
        [2.65, 0.2, 0.64],
      ),
    )
    for (const {
      position: [x],
    } of selectedTowers) {
      links.push(link('data', [x, 0.09, 1.53], [x, 0.09, 0.48]))
      links.push(link('data', [x, 0.2, 0.48], [x, 0.2, 0.87]))
    }
  }
  return { blocks, links }
}

function columnPreview(graph: Graph, columnId: string) {
  const members = graph.nodes.filter((node) => node.group === columnId)
  const bridge = members.find(({ type }) => type === 'bridge')
  const [firstK, secondK] = members.filter(({ type }) => type === 'group')
  const lateral = members.find(({ type }) => type === 'lateral')
  const pool = members.find(({ type }) => type === 'pool')
  if (!bridge || !firstK || !secondK || !lateral || !pool)
    return { blocks: [], links: [] }

  const blocks: Block[] = [
    {
      node: bridge,
      label: 'B · Bridge',
      position: [-0.84, 0.05, 0],
      size: [1.48, 0.44, 1.36],
    },
    {
      node: firstK,
      label: 'K₁',
      position: [-0.84, 0.95, 0],
      size: [1.48, 0.48, 1.36],
    },
    {
      node: secondK,
      label: 'K₂',
      position: [-0.84, 1.85, 0],
      size: [1.48, 0.48, 1.36],
    },
    {
      node: lateral,
      label: 'L · Lateral',
      position: [1.5, 0.95, 0],
      size: [1.42, 0.48, 1.35],
    },
    {
      node: pool,
      label: 'Feature pool',
      position: [0.33, 2.79, 0],
      size: [1.61, 0.33, 1.34],
    },
  ]
  const links = [
    link('data', [-0.84, 0.49, 0], [-0.84, 0.95, 0]),
    link('data', [-0.84, 1.43, 0], [-0.84, 1.85, 0]),
    link('data', [2.78, 1.2, -0.34], [2.2, 1.2, -0.34]),
    ...[0.29, 1.19, 2.09].map((y, index) =>
      link(
        'lateral',
        [-0.1, y, 0],
        [0.35, y, 0],
        [0.79, 1.18, (index - 1) * 0.24],
      ),
    ),
    ...blocks
      .slice(0, -1)
      .map(({ position: [x, y], size: [, height] }, index) =>
        link(
          'data',
          [x, y + height, -0.34],
          [x, y + height, -1.08 - index * 0.14],
          [0.33, 2.79, -1.08 - index * 0.14],
          [0.33, 2.79, -0.34],
        ),
      ),
  ]
  return { blocks, links }
}

export function getPreview(graph: Graph, view: View) {
  return view.kind === 'network'
    ? networkPreview(graph)
    : columnPreview(graph, view.columnId)
}
