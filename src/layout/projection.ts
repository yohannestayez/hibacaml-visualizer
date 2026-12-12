import { physicalColumns } from '../model/column-bank.ts'
import { inputKey, stateKey } from '../model/dependencies.ts'
import type { Graph, GraphNode, InputKind } from '../model/graph-schema.ts'
import type { View } from '../store/workspace-store.ts'

export type LinkKind = InputKind | 'state'

export type ProjectedNode = {
  node: GraphNode
  label: string
  width: number
  depth: number
  trainingOnly?: boolean
}

export type ProjectedEdge = {
  id: string
  from: string
  to: string
  kind: LinkKind
  inputIds?: string[]
  trainingOnly?: boolean
}

export type Projection = {
  nodes: ProjectedNode[]
  edges: ProjectedEdge[]
}

const networkStages: Record<
  string,
  [string | undefined, number, number, boolean?]
> = {
  image: ['Input sample', 100, 104],
  tokens: ['Input tokens', 100, 90],
  router: ['Router', 104, 105],
  'support-mask': ['Support mask', 90, 87],
  teacher: ['Teacher', 86, 61, true],
  bank: ['Column bank', 530, 630],
  'base-logits': ['Base scores', 100, 96],
  composer: ['Composer', 112, 110],
  'combined-logits': ['Combine scores', 91, 50],
  output: ['Class probabilities', 106, 104],
  'active-features': ['Feature mean', 85, 57, true],
  'hier-mid': ['Mid head', 71, 53, true],
  'hier-global': ['Global head', 77, 54, true],
}

export const networkAliases: Record<string, string> = {
  normalize: 'tokens',
  'router-image': 'router',
  'saved-supports': 'router',
  'prototype-bank': 'router',
  query: 'composer',
  attention: 'composer',
}

export function visibleRepresentative(
  graph: Graph,
  id: string | null | undefined,
  visible: ReadonlySet<string>,
) {
  if (!id) return undefined
  if (visible.has(id)) return id
  const index = new Map(graph.nodes.map((node) => [node.id, node]))
  let node = index.get(id)
  while (node) {
    if (visible.has(node.id)) return node.id
    const alias = networkAliases[node.id]
    if (alias && visible.has(alias)) return alias
    node = node.group === undefined ? undefined : index.get(node.group)
  }
  return undefined
}

export function columnOwners(graph: Graph): Map<string, string> {
  const bank = new Set(physicalColumns(graph).map(({ id }) => id))
  const index = new Map(graph.nodes.map((node) => [node.id, node]))
  const owners = new Map<string, string>()
  for (const node of graph.nodes) {
    let current: GraphNode | undefined = node
    while (current) {
      if (bank.has(current.id)) {
        owners.set(node.id, current.id)
        break
      }
      current =
        current.group === undefined ? undefined : index.get(current.group)
    }
  }
  return owners
}

function projectEdges(
  graph: Graph,
  representatives: Map<string, string>,
  nodes: ProjectedNode[],
): ProjectedEdge[] {
  const training = new Set(
    nodes.filter(({ trainingOnly }) => trainingOnly).map(({ node }) => node.id),
  )
  const edges = new Map<string, ProjectedEdge>()
  graph.nodes.forEach((node) => {
    const to = representatives.get(node.id)
    if (!to) return
    node.inputs.forEach((source, index) => {
      const from = representatives.get(source)
      if (!from || from === to) return
      const kind = node.inputKinds?.[index] ?? 'data'
      const id = `${from}>${to}:${kind}`
      const existing = edges.get(id)
      const authored = inputKey(node.id, index)
      if (existing) {
        existing.inputIds?.push(authored)
        return
      }
      edges.set(id, {
        id,
        from,
        to,
        kind,
        inputIds: [authored],
        trainingOnly: training.has(from) || training.has(to),
      })
    })
  })
  return [...edges.values()]
}

function networkProjection(graph: Graph): Projection {
  const nodes: ProjectedNode[] = graph.nodes.flatMap((node) => {
    const stage = networkStages[node.id]
    if (!stage) return []
    const [label, width, depth, trainingOnly] = stage
    return [{ node, label: label ?? node.label, width, depth, trainingOnly }]
  })
  const representatives = new Map(nodes.map(({ node }) => [node.id, node.id]))
  for (const [id, owner] of columnOwners(graph)) {
    if (owner) representatives.set(id, 'bank')
  }
  for (const [id, alias] of Object.entries(networkAliases)) {
    if (representatives.has(alias)) representatives.set(id, alias)
  }
  for (const node of graph.nodes) {
    if (node.group === 'teacher') representatives.set(node.id, 'teacher')
  }
  const edges = projectEdges(graph, representatives, nodes)
  const commit =
    graph.stateLinks?.findIndex(
      ({ from, to }) => from === 'teacher/commit' && to === 'support-mask',
    ) ?? -1
  if (commit >= 0)
    edges.push({
      id: 'teacher>support-mask:state',
      from: 'teacher',
      to: 'support-mask',
      kind: 'state',
      inputIds: [stateKey(commit)],
      trainingOnly: true,
    })
  return { nodes, edges }
}

function columnProjection(
  graph: Graph,
  columnId: string,
  expandedId?: string,
): Projection {
  const nodes: ProjectedNode[] = graph.nodes
    .filter(
      ({ group, id }) =>
        group === columnId || id === 'tokens' || id === 'support-mask',
    )
    .map((node) => {
      const label =
        node.type === 'kernel' ? node.label.split(' · ')[0] : node.label
      if (node.id === expandedId) return { node, label, width: 248, depth: 238 }
      // Broad vector and operation blocks, slim mask/gate blocks.
      const output = node.outputShape.at(-1)
      const width =
        typeof output === 'number'
          ? Math.min(120, 63 + 5 * Math.log2(output))
          : 78
      const stage = ['kernel', 'bridge', 'lateral', 'pool'].includes(node.type)
      const depth = node.type === 'support-gate' ? 29 : stage ? 52 : 38
      return { node, label, width: width + (stage ? 56 : 30), depth }
    })
  const representatives = new Map(nodes.map(({ node }) => [node.id, node.id]))
  return { nodes, edges: projectEdges(graph, representatives, nodes) }
}

export function projectGraph(
  graph: Graph,
  view: View,
  expandedId?: string,
): Projection {
  return view.kind === 'network'
    ? networkProjection(graph)
    : columnProjection(graph, view.columnId, expandedId)
}
