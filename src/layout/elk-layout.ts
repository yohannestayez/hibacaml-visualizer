import type { ElkNode, ElkPoint } from 'elkjs/lib/elk.bundled.js'
import { layoutEngine } from './engine.ts'
import { physicalColumns } from '../model/column-bank.ts'
import { inputKey, stateKey } from '../model/dependencies.ts'
import type { Graph, GraphNode } from '../model/graph-schema.ts'
import { microcolumnKind } from '../model/microcolumn.ts'
import type { View } from '../store/workspace-store.ts'
import {
  columnOwners,
  projectGraph,
  type LinkKind,
  type Projection,
} from './projection.ts'

export type Point = [number, number, number]
export type SceneBlock = {
  node: GraphNode
  label: string
  position: Point
  size: Point
  kind?: 'tower'
  muted?: boolean
  trainingOnly?: boolean
}
export type SceneLink = {
  id: string
  points: Point[]
  kind: LinkKind
  trainingOnly?: boolean
  columnId?: string
  lateralColumns?: [string, string]
  nodeIds?: [string, string]
  inputIds?: readonly string[]
}
export type SceneLabel = { id: string; label: string; point: Point }
export type SceneLayout = {
  blocks: SceneBlock[]
  links: SceneLink[]
  labels: SceneLabel[]
  bank?: { position: Point; width: number; depth: number }
}

const worldScale = 80
const layouts = new WeakMap<Graph, Map<string, Promise<SceneLayout>>>()
const laneHeight: Record<LinkKind, number> = {
  data: 0.16,
  control: 0.35,
  skip: 0.16,
  lateral: 0.48,
  state: 0.52,
}

export function toElkGraph(projection: Projection, view: View): ElkNode {
  const network = view.kind === 'network'
  return {
    id: 'view',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': network ? 'RIGHT' : 'UP',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.spacing.nodeNode': network ? '75' : '68',
      'elk.layered.spacing.nodeNodeBetweenLayers': network ? '65' : '43',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
    },
    children: projection.nodes.map(({ node, width, depth }) => ({
      id: node.id,
      width,
      height: depth,
      layoutOptions: { 'elk.portConstraints': 'FIXED_SIDE' },
      ports: [
        {
          id: `${node.id}:in`,
          layoutOptions: { 'elk.port.side': network ? 'WEST' : 'SOUTH' },
        },
        {
          id: `${node.id}:out`,
          layoutOptions: { 'elk.port.side': network ? 'EAST' : 'NORTH' },
        },
      ],
    })),
    edges: projection.edges.map(({ id, from, to }) => ({
      id,
      sources: [`${from}:out`],
      targets: [`${to}:in`],
    })),
  }
}

function checkedNumber(value: number | undefined, id: string) {
  if (value === undefined || !Number.isFinite(value))
    throw new Error(`ELK did not position "${id}"`)
  return value
}

function addBank(
  graph: Graph,
  bank: NonNullable<SceneLayout['bank']>,
  scene: SceneLayout,
) {
  const columns = physicalColumns(graph)
  const modelNodes = new Map(graph.nodes.map((node) => [node.id, node]))
  const shared = columns.filter(({ role }) => role === 'shared')
  const adaptive = columns.filter(({ role }) => role === 'adaptive')
  const reserves = columns.filter(({ role }) => role === 'reserve')
  const rows = [
    { columns: shared, label: `Shared · ${shared.length}` },
    ...Array.from({ length: Math.ceil(adaptive.length / 5) }, (_, row) => ({
      columns: adaptive.slice(row * 5, (row + 1) * 5),
      label: row === 0 ? `Adaptive · ${adaptive.length}` : '',
    })),
    { columns: reserves, label: `Reserve · ${reserves.length}` },
  ].filter((row) => row.columns.length > 0)
  const [bankX, , bankZ] = bank.position
  const left = bankX - bank.width / 2
  const right = bankX + bank.width / 2
  const rowPitch = (bank.depth - 0.42) / rows.length
  const columnPitch = (bank.width - 0.58) / 5
  const columnsById = new Map<string, SceneBlock>()

  rows.forEach((row, rowIndex) => {
    const z = bankZ + ((rows.length - 1) / 2 - rowIndex) * rowPitch
    if (row.label)
      scene.labels.push({
        id: row.label,
        label: row.label,
        point:
          row.columns === reserves
            ? [bankX, 2.3, z - 0.8]
            : row.columns === shared
              ? [bankX, 0.16, z + 1.34]
              : [bankX - 2.4 * columnPitch, 0.2, z + 1.35],
      })
    row.columns.forEach(({ id }, index) => {
      const node = modelNodes.get(id)
      if (!node) throw new Error(`Missing physical column "${id}"`)
      const block: SceneBlock = {
        node,
        label: node.label.replace('Column ', 'C'),
        position: [
          bankX + (index - (row.columns.length - 1) / 2) * columnPitch,
          0,
          z,
        ],
        size: [columnPitch * 0.7, 1.7, rowPitch * 0.59],
        kind: 'tower',
      }
      scene.blocks.push(block)
      columnsById.set(id, block)
    })
  })

  const projectedEdges = [...scene.links]
  const owners = columnOwners(graph)
  const byInput = new Map(
    graph.nodes.flatMap((node) =>
      node.inputs.map(
        (source, index) =>
          [
            inputKey(node.id, index),
            [owners.get(source), owners.get(node.id)],
          ] as const,
      ),
    ),
  )
  const routes = [
    { id: 'tokens>bank:data', side: 'in', lane: laneHeight.data, kind: 'data' },
    {
      id: 'support-mask>bank:control',
      side: 'in',
      lane: laneHeight.control,
      kind: 'control',
    },
    {
      id: 'bank>base-logits:data',
      side: 'out',
      lane: laneHeight.data,
      kind: 'data',
    },
    { id: 'bank>composer:data', side: 'out', lane: 0.35, kind: 'data' },
    { id: 'bank>active-features:data', side: 'out', lane: 0.26, kind: 'data' },
  ] as const
  for (const route of routes) {
    const parent = projectedEdges.find(({ id }) => id === route.id)
    if (!parent) continue
    const point = route.side === 'in' ? parent.points.at(-1) : parent.points[0]
    if (!point) continue
    const rail = route.side === 'in' ? left + 0.18 : right - 0.14
    for (const block of columnsById.values()) {
      const [x, , z] = block.position
      const endpoint = x + ((route.side === 'in' ? -1 : 1) * block.size[0]) / 2
      const cableZ = z + (route.side === 'in' ? 0.6 : -0.6)
      const points: Point[] = [
        point,
        [rail, route.lane, point[2]],
        [rail, route.lane, cableZ],
        [endpoint, route.lane, cableZ],
        [endpoint, route.lane, z],
      ]
      if (route.side === 'out') points.reverse()
      scene.links.push({
        id: `${route.id}/${block.node.id}`,
        kind: route.kind,
        trainingOnly: parent.trainingOnly,
        points,
        columnId: block.node.id,
        inputIds: parent.inputIds?.filter((key) =>
          byInput.get(key)?.includes(block.node.id),
        ),
      })
    }
  }

  for (const node of graph.nodes) {
    node.inputs.forEach((source, index) => {
      if (node.inputKinds?.[index] !== 'lateral') return
      const from = owners.get(source)
      const to = owners.get(node.id)
      const origin = from === undefined ? undefined : columnsById.get(from)
      const destination = to === undefined ? undefined : columnsById.get(to)
      if (!from || !to || !origin || !destination) return
      const [x1, , z1] = origin.position
      const [x2, , z2] = destination.position
      scene.links.push({
        id: `${source}>${node.id}:${index}`,
        kind: 'lateral',
        points: [
          [x1, 1.71, z1],
          [x1, 1.99, z1],
          [x2, 1.99, z2],
          [x2, 1.71, z2],
        ],
        lateralColumns: [from, to],
        nodeIds: [from, to],
        inputIds: [inputKey(node.id, index)],
      })
    })
  }
}

// Feedback runs against execution order. Lay these paths over the fixed bank
// so recording a support or reading a certificate cannot move any columns.
function addTrainingFeedback(graph: Graph, scene: SceneLayout) {
  const bank = scene.bank
  if (!bank) return
  const teacher = scene.blocks.find(({ node }) => node.id === 'teacher')
  const router = scene.blocks.find(({ node }) => node.id === 'router')
  const mask = scene.blocks.find(({ node }) => node.id === 'support-mask')
  const evidence: string[] = []
  graph.stateLinks?.forEach(({ from, to }, index) => {
    if (to === 'teacher/screen' && from.endsWith('/certificate'))
      evidence.push(stateKey(index))
    if (from === 'support-mask' && to === 'saved-supports' && mask && router) {
      const [x, , z] = mask.position
      const [rx, , rz] = router.position
      scene.links.push({
        id: 'support-mask>router:state',
        kind: 'state',
        trainingOnly: true,
        nodeIds: ['support-mask', 'router'],
        inputIds: [stateKey(index)],
        points: [
          [x, 0.45, z],
          [x, 1, z],
          [rx, 1, rz],
          [rx, 0.45, rz],
        ],
      })
    }
  })
  if (teacher && evidence.length) {
    const [x, , z] = teacher.position
    const edge = bank.position[0] - bank.width / 2
    scene.links.push({
      id: 'bank>teacher:state',
      kind: 'state',
      trainingOnly: true,
      nodeIds: ['bank', 'teacher'],
      inputIds: evidence,
      points: [
        [edge, 0.35, bank.depth / 2 - 0.35],
        [edge, 0.35, z],
        [x + teacher.size[0] / 2, 0.35, z],
      ],
    })
  }
}

function addColumnState(graph: Graph, scene: SceneLayout) {
  const blocks = new Map(scene.blocks.map((block) => [block.node.id, block]))
  for (const { from, to } of graph.stateLinks ?? []) {
    if (from !== to) continue
    const target = blocks.get(to)
    if (!target) continue
    const [x, y, z] = target.position
    const side = x + target.size[0] / 2
    const mid = y + target.size[1] / 2
    scene.links.push({
      id: `${to}:recurrent-state`,
      kind: 'state',
      nodeIds: [to, to],
      points: [
        [side, mid - 0.1, z],
        [side + 0.22, mid - 0.1, z],
        [side + 0.22, mid + 0.1, z],
        [side, mid + 0.1, z],
      ],
    })
  }
  const sum = scene.blocks.find(({ node }) => node.type === 'lateral-sum')
  if (sum) {
    const [x, y, z] = sum.position
    const start = x - sum.size[0] / 2
    const height = y + sum.size[1] / 2
    scene.labels.push({
      id: 'lateral-inputs',
      label: `${sum.node.inputs.length} other K₂`,
      point: [start - 0.53, height, z],
    })
    scene.links.push({
      id: 'lateral-inputs',
      kind: 'lateral',
      nodeIds: [sum.node.id, sum.node.id],
      inputIds: sum.node.inputs.map((_, index) => inputKey(sum.node.id, index)),
      points: [
        [start - 0.45, height, z - 0.12],
        [start, height, z - 0.12],
      ],
    })
  }
}

async function buildSceneLayout(
  graph: Graph,
  view: View,
  expandedId?: string,
): Promise<SceneLayout> {
  const projection = projectGraph(graph, view, expandedId)
  const positioned = await (
    await layoutEngine()
  ).layout(toElkGraph(projection, view))
  const midX = checkedNumber(positioned.width, 'view width') / 2
  const midY = checkedNumber(positioned.height, 'view height') / 2
  const byId = new Map(projection.nodes.map((entry) => [entry.node.id, entry]))
  const edges = new Map(projection.edges.map((edge) => [edge.id, edge]))
  const network = view.kind === 'network'
  const scene: SceneLayout = { blocks: [], links: [], labels: [] }
  const convert = ({ x, y }: ElkPoint, level: number): Point => {
    const horizontal = ((x - midX) / worldScale) * (network ? 1 : 1.14)
    const vertical = (y - midY) / worldScale
    return network
      ? [horizontal, level, vertical]
      : [horizontal, -vertical, level]
  }

  for (const box of positioned.children ?? []) {
    const entry = byId.get(box.id)
    if (!entry) continue
    const { width, depth } = entry
    const [x, y, z] = convert(
      {
        x: checkedNumber(box.x, box.id) + width / 2,
        y: checkedNumber(box.y, box.id) + depth / 2,
      },
      0,
    )
    if (box.id === 'bank') {
      scene.bank = {
        position: [x, y, z],
        width: width / worldScale,
        depth: depth / worldScale,
      }
      continue
    }
    const height = network ? 0.46 : depth / worldScale
    scene.blocks.push({
      node: entry.node,
      label: entry.label,
      position: [x, y - (network ? 0 : height / 2), z],
      size: [
        (width / worldScale) * (network ? 0.9 : 1),
        height,
        network ? (depth / worldScale) * 0.78 : 0.76,
      ],
      trainingOnly: entry.trainingOnly,
    })
  }

  // Keep the two readout branches and the decision path on their own depth
  // lanes. ELK supplies execution order and horizontal spacing.
  const lanes: Record<string, number> = {
    image: 0,
    tokens: -2.05,
    router: 1.35,
    'support-mask': 2.15,
    teacher: 3.95,
    composer: 1.65,
    'base-logits': -0.85,
    'combined-logits': 0.15,
    output: 0.15,
    'active-features': -3.05,
    'hier-mid': -4.12,
    'hier-global': -2.42,
  }
  const centers = new Map<string, Point>()
  if (scene.bank) {
    const [bx] = scene.bank.position
    scene.bank.position = [bx, 0, 0]
    centers.set('bank', scene.bank.position)
    for (const block of scene.blocks) {
      block.position[2] = lanes[block.node.id] ?? block.position[2]
      centers.set(block.node.id, block.position)
    }
  }
  for (const route of positioned.edges ?? []) {
    const edge = edges.get(route.id)
    if (!edge) continue
    if (!route.sections?.length)
      throw new Error(`ELK did not route "${route.id}"`)
    for (const [index, section] of route.sections.entries()) {
      const level = network ? laneHeight[edge.kind] : 0
      let points = [
        section.startPoint,
        ...(section.bendPoints ?? []),
        section.endPoint,
      ].map((point) => convert(point, level))
      if (network && scene.bank) {
        const source = centers.get(edge.from)
        const target = centers.get(edge.to)
        if (source && target) {
          const start = points[0][0]
          const end = points[points.length - 1][0]
          const startZ = edge.from === 'bank' ? target[2] : source[2]
          const endZ = edge.to === 'bank' ? source[2] : target[2]
          const rail = start + (end - start) * 0.45
          points =
            startZ === endZ
              ? [
                  [start, level, startZ],
                  [end, level, endZ],
                ]
              : [
                  [start, level, startZ],
                  [rail, level, startZ],
                  [rail, level, endZ],
                  [end, level, endZ],
                ]
        }
      }
      if (
        points.some((point) =>
          point.some((coordinate) => !Number.isFinite(coordinate)),
        )
      ) {
        throw new Error(`ELK returned an invalid route for "${route.id}"`)
      }
      scene.links.push({
        id: index ? `${route.id}/${index}` : route.id,
        kind: edge.kind,
        points,
        trainingOnly: edge.trainingOnly,
        nodeIds: [edge.from, edge.to],
        inputIds: edge.inputIds,
      })
    }
  }

  if (scene.bank) {
    addBank(graph, scene.bank, scene)
    addTrainingFeedback(graph, scene)
  }
  if (!network) addColumnState(graph, scene)
  return scene
}

function anchorExpansion(
  compact: SceneLayout,
  expanded: SceneLayout,
  id: string,
): SceneLayout {
  const before = compact.blocks.find(({ node }) => node.id === id)
  const after = expanded.blocks.find(({ node }) => node.id === id)
  if (!before || !after)
    throw new Error('The microcolumn was missing from its column layout.')
  const [x, y, z] = before.position
  const [ax, ay, az] = after.position
  const dx = x - ax
  const dy = y + before.size[1] / 2 - (ay + after.size[1] / 2)
  const dz = z - az
  const move = ([x, y, z]: Point): Point => [x + dx, y + dy, z + dz]
  return {
    ...expanded,
    blocks: expanded.blocks.map((block) => ({
      ...block,
      position: move(block.position),
    })),
    links: expanded.links.map((link) => ({
      ...link,
      points: link.points.map(move),
    })),
    labels: expanded.labels.map((label) => ({
      ...label,
      point: move(label.point),
    })),
  }
}

export function layoutGraph(
  graph: Graph,
  view: View,
  expandedId?: string,
): Promise<SceneLayout> {
  if (expandedId !== undefined) {
    const node = graph.nodes.find(({ id }) => id === expandedId)
    if (
      view.kind !== 'column' ||
      node?.group !== view.columnId ||
      !microcolumnKind(node.visual)
    ) {
      return Promise.reject(
        new Error('The selected microcolumn is outside this column.'),
      )
    }
  }
  const key =
    view.kind === 'network'
      ? 'network'
      : `column:${view.columnId}/${expandedId ?? ''}`
  let cache = layouts.get(graph)
  if (!cache) {
    cache = new Map()
    layouts.set(graph, cache)
  }
  const existing = cache.get(key)
  if (existing) return existing
  const pending =
    expandedId === undefined
      ? buildSceneLayout(graph, view)
      : Promise.all([
          layoutGraph(graph, view),
          buildSceneLayout(graph, view, expandedId),
        ]).then(([compact, expanded]) =>
          anchorExpansion(compact, expanded, expandedId),
        )
  cache.set(key, pending)
  void pending.catch(() => cache.delete(key))
  return pending
}
