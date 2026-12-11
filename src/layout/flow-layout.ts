import type {
  ElkExtendedEdge,
  ElkNode,
  ElkPoint,
} from 'elkjs/lib/elk.bundled.js'
import { layoutEngine } from './engine.ts'
import type { Graph } from '../model/graph-schema.ts'
import type { View } from '../store/workspace-store.ts'
import {
  makeFlowProjection,
  modelKey,
  otherColumnsKey,
  type FlowItem,
  type FlowOptions,
  type FlowProjection,
  type FlowWire,
} from './flow-projection.ts'

export type FlowBox = { x: number; y: number; width: number; height: number }
export type PositionedItem = FlowItem & FlowBox
export type RoutedWire = FlowWire & {
  paths: ElkPoint[][]
  targetHandle?: 'skip'
  labelOffset?: number
}
export type FlowLayout = {
  projection: FlowProjection
  nodes: PositionedItem[]
  absolute: Map<string, FlowBox>
  wires: RoutedWire[]
}

const cache = new WeakMap<Graph, Map<string, Promise<FlowLayout>>>()
const header = 32
const inset = 13

export function flowLayoutKey(view: View, options: FlowOptions) {
  return JSON.stringify(
    view.kind === 'network'
      ? [
          'network',
          options.bankOpen,
          options.training,
          options.training && options.teacherOpen,
          !!(options.training && options.routerOpen),
        ]
      : ['column', view.columnId, options.microcolumnId],
  )
}

function size(item: FlowItem): FlowBox {
  const width =
    item.kind === 'column'
      ? 51
      : item.kind === 'shell'
        ? 72
        : item.kind === 'terminal'
          ? 124
          : 133
  const height =
    item.kind === 'column'
      ? 27
      : item.kind === 'shell'
        ? 38
        : item.detail
          ? 36
          : 33
  return { x: 0, y: 0, width, height }
}

function output(box: FlowBox) {
  return { x: box.x + box.width / 2, y: box.y + box.height }
}
function input(box: FlowBox) {
  return { x: box.x + box.width / 2, y: box.y }
}
function skipInput(box: FlowBox) {
  return { x: box.x, y: box.y + box.height * 0.76 }
}
function translate(point: ElkPoint, origin: ElkPoint): ElkPoint {
  return { x: point.x + origin.x, y: point.y + origin.y }
}

function elkBox(
  item: FlowItem,
  box: FlowBox,
  exterior: ReadonlySet<string>,
): ElkNode {
  return {
    id: item.id,
    width: box.width,
    height: box.height,
    layoutOptions: {
      'elk.portConstraints': 'FIXED_POS',
      ...(exterior.has(item.id)
        ? { 'elk.layered.layering.layerConstraint': 'FIRST' }
        : {}),
    },
    ports: [
      {
        id: `${item.id}:in`,
        x: box.width / 2,
        y: 0,
        width: 0,
        height: 0,
        layoutOptions: { 'elk.port.side': 'NORTH' },
      },
      {
        id: `${item.id}:out`,
        x: box.width / 2,
        y: box.height,
        width: 0,
        height: 0,
        layoutOptions: { 'elk.port.side': 'SOUTH' },
      },
      ...(item.skipPort
        ? [
            {
              id: `${item.id}:skip`,
              x: 0,
              y: box.height * 0.76,
              width: 0,
              height: 0,
              layoutOptions: { 'elk.port.side': 'WEST' },
            },
          ]
        : []),
    ],
  }
}

function overlayPath(
  wire: FlowWire,
  boxes: ReadonlyMap<string, FlowBox>,
  items: ReadonlyMap<string, FlowItem>,
): ElkPoint[] {
  const from = boxes.get(wire.from)
  const to = boxes.get(wire.to)
  if (!from || !to)
    throw new Error('The projected wire has a missing endpoint.')
  if (wire.from === wire.to) {
    const end = input(to)
    const start = output(from)
    const side = from.x + from.width + 9
    return [
      start,
      { x: start.x, y: start.y + 6 },
      { x: side, y: start.y + 6 },
      { x: side, y: end.y - 5 },
      { x: end.x, y: end.y - 5 },
      end,
    ]
  }
  if (items.get(wire.to)?.parent === wire.from) {
    const end = input(to)
    if (wire.kind === 'skip') {
      const start = skipInput(from)
      const rail = start.x + 7
      const approach = end.y - 7
      return [
        start,
        { x: rail, y: start.y },
        { x: rail, y: approach },
        { x: end.x, y: approach },
        end,
      ]
    }
    const start = input(from)
    return [
      start,
      { x: start.x, y: end.y - 7 },
      { x: end.x, y: end.y - 7 },
      end,
    ]
  }
  if (items.get(wire.from)?.parent === wire.to) {
    const start = output(from)
    const end = output(to)
    return [
      start,
      { x: start.x, y: end.y - 7 },
      { x: end.x, y: end.y - 7 },
      end,
    ]
  }
  const start = output(from)
  const end =
    items.get(wire.to)?.skipPort && wire.kind === 'skip'
      ? skipInput(to)
      : input(to)
  if (wire.kind === 'lateral' && items.get(wire.from)?.kind !== 'terminal') {
    const side = (from.x + to.x) / 2 - 12
    return [
      start,
      { x: start.x, y: start.y + 7 },
      { x: side, y: start.y + 7 },
      { x: side, y: end.y - 7 },
      { x: end.x, y: end.y - 7 },
      end,
    ]
  }
  if (end.y <= start.y) {
    const side = Math.max(from.x + from.width, to.x + to.width) + 19
    return [
      start,
      { x: start.x, y: start.y + 10 },
      { x: side, y: start.y + 10 },
      { x: side, y: end.y - 10 },
      { x: end.x, y: end.y - 10 },
      end,
    ]
  }
  const mid = (start.y + end.y) / 2
  return [start, { x: start.x, y: mid }, { x: end.x, y: mid }, end]
}

export function routeOverlay(wire: FlowWire, layout: FlowLayout): RoutedWire {
  return {
    ...wire,
    paths: [
      overlayPath(
        wire,
        layout.absolute,
        new Map(layout.nodes.map((item) => [item.id, item])),
      ),
    ],
  }
}

async function buildLayout(projection: FlowProjection): Promise<FlowLayout> {
  const column =
    projection.columnId === undefined
      ? undefined
      : modelKey(projection.columnId)
  // Route local operations together with their outside inputs, then place the
  // column frame around the operations without changing any wire endpoints.
  const directMembers = new Set(
    column
      ? projection.items
          .filter((item) => item.parent === column)
          .map(({ id }) => id)
      : [],
  )
  const authoredFrame = projection.items.find(({ id }) => id === column)
  const working = projection.items
    .filter((item) => item.id !== column)
    .map((item) =>
      directMembers.has(item.id) ? { ...item, parent: undefined } : item,
    )
  const children = new Map<string | undefined, FlowItem[]>()
  for (const item of working) {
    const members = children.get(item.parent) ?? []
    members.push(item)
    children.set(item.parent, members)
  }
  const items = new Map(working.map((item) => [item.id, item]))
  const positions = new Map(working.map((item) => [item.id, size(item)]))
  const localRoutes = new Map<
    string,
    { scope?: string; paths: ElkPoint[][]; targetHandle?: 'skip' }
  >()

  async function layoutScope(scope?: string): Promise<void> {
    const members = children.get(scope) ?? []
    if (!members.length) return
    for (const { id } of members) await layoutScope(id)
    if (scope === modelKey('bank')) {
      let y = 32
      for (const item of members) {
        const box = positions.get(item.id)!
        positions.set(item.id, { ...box, x: 11, y })
        y += box.height + 5
      }
      positions.set(scope, { x: 0, y: 0, width: 304, height: y + 4 })
      return
    }
    if (scope?.startsWith('role:')) {
      for (const [i, item] of members.entries()) {
        const box = positions.get(item.id)!
        positions.set(item.id, {
          ...box,
          x: 8 + (i % 5) * 54,
          y: 24 + Math.floor(i / 5) * 31,
        })
      }
      positions.set(scope, {
        x: 0,
        y: 0,
        width: 282,
        height: 24 + Math.ceil(members.length / 5) * 31,
      })
      return
    }

    const ids = new Set(members.map(({ id }) => id))
    const edges: ElkExtendedEdge[] = projection.wires.flatMap((wire) => {
      if (
        (wire.kind === 'lateral' && wire.from !== otherColumnsKey) ||
        wire.kind === 'state' ||
        !ids.has(wire.from) ||
        !ids.has(wire.to)
      )
        return []
      const skip = wire.kind === 'skip' && items.get(wire.to)?.skipPort
      return [
        {
          id: wire.id,
          sources: [`${wire.from}:out`],
          targets: [`${wire.to}:${skip ? 'skip' : 'in'}`],
        },
      ]
    })
    const exterior = new Set(
      column && scope === undefined
        ? [modelKey('tokens'), modelKey('support-mask'), otherColumnsKey]
        : [],
    )
    const input: ElkNode = {
      id: scope ?? 'flow',
      layoutOptions: {
        'elk.algorithm': 'layered',
        'elk.direction': 'DOWN',
        'elk.edgeRouting': 'ORTHOGONAL',
        'elk.spacing.nodeNode': '16',
        'elk.layered.spacing.nodeNodeBetweenLayers': '22',
        'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
        'elk.padding': scope
          ? '[top=36,left=13,bottom=14,right=13]'
          : '[top=12,left=13,bottom=14,right=13]',
      },
      children: members.map((item) =>
        elkBox(item, positions.get(item.id)!, exterior),
      ),
      edges,
    }
    const placed = await (await layoutEngine()).layout(input)
    for (const child of placed.children ?? []) {
      if (
        child.x === undefined ||
        child.y === undefined ||
        !Number.isFinite(child.x) ||
        !Number.isFinite(child.y)
      ) {
        throw new Error(
          `ELK did not position "${items.get(child.id)?.label ?? child.id}".`,
        )
      }
      positions.set(child.id, {
        ...positions.get(child.id)!,
        x: child.x,
        y: child.y,
      })
    }
    if (scope)
      positions.set(scope, {
        x: 0,
        y: 0,
        width: placed.width ?? 148,
        height: placed.height ?? 80,
      })
    for (const edge of placed.edges ?? []) {
      const paths = edge.sections?.map((section) => [
        section.startPoint,
        ...(section.bendPoints ?? []),
        section.endPoint,
      ])
      if (
        !paths?.length ||
        paths
          .flat()
          .some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))
      ) {
        throw new Error('ELK returned an incomplete connection.')
      }
      localRoutes.set(edge.id, {
        scope,
        paths,
        targetHandle: edge.targets[0]?.endsWith(':skip') ? 'skip' : undefined,
      })
    }
  }

  await layoutScope()
  const absolute = new Map<string, FlowBox>()
  function absoluteFor(id: string): FlowBox {
    const cached = absolute.get(id)
    if (cached) return cached
    const box = positions.get(id)!
    const parent = items.get(id)?.parent
    const origin = parent === undefined ? undefined : absoluteFor(parent)
    const result = {
      ...box,
      x: box.x + (origin?.x ?? 0),
      y: box.y + (origin?.y ?? 0),
    }
    absolute.set(id, result)
    return result
  }
  const nodes: PositionedItem[] = working.map((item) => {
    absoluteFor(item.id)
    return { ...item, ...positions.get(item.id)! }
  })
  if (authoredFrame && directMembers.size) {
    const local = [...directMembers].map((id) => absolute.get(id)!)
    const x = Math.min(...local.map((box) => box.x)) - inset
    const y = Math.min(...local.map((box) => box.y)) - header
    const frame = {
      x,
      y,
      width: Math.max(...local.map((box) => box.x + box.width)) - x + inset,
      height: Math.max(...local.map((box) => box.y + box.height)) - y + inset,
    }
    absolute.set(authoredFrame.id, frame)
    for (const entry of nodes) {
      if (!directMembers.has(entry.id)) continue
      entry.parent = authoredFrame.id
      entry.x -= x
      entry.y -= y
    }
    nodes.unshift({ ...authoredFrame, ...frame })
    items.set(authoredFrame.id, authoredFrame)
  }
  const ordered: PositionedItem[] = []
  const added = new Set<string>()
  const byId = new Map(nodes.map((item) => [item.id, item]))
  function place(item: PositionedItem) {
    if (added.has(item.id)) return
    const parent = item.parent && byId.get(item.parent)
    if (parent) place(parent)
    ordered.push(item)
    added.add(item.id)
  }
  nodes.forEach(place)
  return {
    projection,
    nodes: ordered,
    absolute,
    wires: projection.wires.map((wire) => {
      const route = localRoutes.get(wire.id)
      if (!route)
        return { ...wire, paths: [overlayPath(wire, absolute, items)] }
      const offset = route.scope ? absolute.get(route.scope) : undefined
      return {
        ...wire,
        targetHandle: route.targetHandle,
        paths: route.paths.map((path) =>
          offset ? path.map((point) => translate(point, offset)) : path,
        ),
      }
    }),
  }
}

export function layoutFlow(
  graph: Graph,
  view: View,
  options: FlowOptions,
): Promise<FlowLayout> {
  const key = flowLayoutKey(view, options)
  let layouts = cache.get(graph)
  if (!layouts) {
    layouts = new Map()
    cache.set(graph, layouts)
  }
  const known = layouts.get(key)
  if (known) return known
  const request = buildLayout(makeFlowProjection(graph, view, options))
  layouts.set(key, request)
  void request.catch(() => layouts.delete(key))
  return request
}
