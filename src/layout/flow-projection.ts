import { physicalColumns } from '../model/column-bank.ts'
import { architectureEdges, type Dependency } from '../model/dependencies.ts'
import type { ShellSection } from '../data/inference.ts'
import type { ColumnEntry, Graph, GraphNode } from '../model/graph-schema.ts'
import {
  compactShapeMath,
  dimensionMath,
  type MathText,
} from '../model/notation.ts'
import {
  microcolumnKind,
  microcolumnInputLabel,
  microcolumnShells,
  shellSizeLabel,
  type ShellId,
} from '../model/microcolumn.ts'
import type { View } from '../store/workspace-store.ts'
import {
  columnOwners,
  networkAliases,
  projectGraph,
  type LinkKind,
} from './projection.ts'

export const modelKey = (id: string) => `model:${id}`
const detailKey = (id: string, part: string) => `detail:${id}:${part}`
export const roleKey = (role: string) => `role:${role}`

export type FlowAddress = { nodeId: string; shell?: ShellId }
export type FlowDisclosure = 'bank' | 'teacher' | 'column' | 'microcolumn'
export type FlowItem = {
  id: string
  parent?: string
  label: string
  detail?: MathText
  color?: string
  address?: FlowAddress
  disclosure?: FlowDisclosure
  expanded?: boolean
  skipPort?: boolean
  role?: ColumnEntry['role']
  kind: 'operation' | 'group' | 'column' | 'shell' | 'terminal'
}
export type FlowOrigin = Dependency
export { architectureEdges } from '../model/dependencies.ts'
export type FlowWire = {
  id: string
  from: string
  to: string
  kind: LinkKind
  origins: FlowOrigin[]
  cutaway?: { nodeId: string; section: ShellSection }
  label?: string
}
export type FlowProjection = {
  items: FlowItem[]
  wires: FlowWire[]
  representatives: Map<string, string>
  bankColumns: ColumnEntry[]
  columnId?: string
  openMicrocolumn?: string
}
export type FlowOptions = {
  bankOpen: boolean
  teacherOpen: boolean
  routerOpen?: boolean
  training: boolean
  microcolumnId: string | null
}
export const otherColumnsKey = 'terminal:other-k2'

export function resolveFlowTarget(
  projection: FlowProjection | undefined,
  nodeId?: string | null,
  shell?: ShellId,
) {
  if (!projection || !nodeId) return undefined
  if (shell && projection.openMicrocolumn === nodeId) {
    const key = detailKey(nodeId, shell)
    if (projection.items.some((item) => item.id === key)) return key
  }
  return projection.representatives.get(nodeId)
}

function modelItem(node: GraphNode): FlowItem {
  return {
    id: modelKey(node.id),
    kind: node.type === 'group' ? 'group' : 'operation',
    label: node.label,
    detail: node.outputShape.length
      ? [compactShapeMath(node.outputShape)]
      : undefined,
    color: node.visual.color,
    address: { nodeId: node.id },
  }
}

function addWire(
  collection: Map<string, FlowWire>,
  from: string,
  to: string,
  kind: LinkKind,
  origin?: FlowOrigin,
) {
  // JSON-encode endpoints so authored IDs never collide with an edge delimiter.
  const id = JSON.stringify([from, to, kind])
  let wire = collection.get(id)
  if (!wire) {
    wire = { id, from, to, kind, origins: [] }
    collection.set(id, wire)
  }
  if (origin) wire.origins.push(origin)
  return wire
}

function networkItems(graph: Graph, options: FlowOptions) {
  const stages = projectGraph(graph, { kind: 'network' }).nodes
  const items = stages
    .filter(({ trainingOnly }) => options.training || !trainingOnly)
    .map(({ node, label }) => {
      const item = modelItem(node)
      if (node.id === 'bank')
        return {
          ...item,
          label: 'Column bank',
          disclosure: 'bank' as const,
          expanded: options.bankOpen,
          detail: undefined,
        }
      if (node.id === 'teacher')
        return {
          ...item,
          label: node.label,
          disclosure: 'teacher' as const,
          expanded: options.teacherOpen,
          detail: undefined,
        }
      return { ...item, label }
    })
  const columns = physicalColumns(graph)
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))
  if (options.bankOpen) {
    for (const role of ['shared', 'adaptive', 'reserve'] as const) {
      const members = columns.filter((column) => column.role === role)
      if (!members.length) continue
      items.push({
        id: roleKey(role),
        kind: 'group',
        parent: modelKey('bank'),
        label: `${role[0].toUpperCase()}${role.slice(1)} · ${members.length}`,
        expanded: true,
      })
      for (const column of members) {
        const node = byId.get(column.id)
        if (!node) continue
        items.push({
          ...modelItem(node),
          kind: 'column',
          role,
          // The short physical ID fits the five-column adaptive row.
          label: String(columns.indexOf(column)).padStart(2, '0'),
          detail: undefined,
          parent: roleKey(role),
          disclosure: 'column',
        })
      }
    }
  }
  if (options.training && options.teacherOpen) {
    items.push(
      ...graph.nodes
        .filter(({ group }) => group === 'teacher')
        .map((node) => ({
          ...modelItem(node),
          parent: modelKey('teacher'),
        })),
    )
  }
  if (options.training && options.routerOpen) {
    for (const node of graph.nodes) {
      if (
        ['router-image', 'saved-supports', 'prototype-bank'].includes(node.id)
      ) {
        items.push(modelItem(node))
      }
    }
  }
  return items
}

function columnItems(graph: Graph, id: string, openId: string | null) {
  const column = graph.nodes.find((node) => node.id === id)
  if (!column) return []
  const items: FlowItem[] = [
    { ...modelItem(column), expanded: true, detail: undefined },
  ]
  for (const node of graph.nodes) {
    const local = node.group === id
    if (!local && node.id !== 'tokens' && node.id !== 'support-mask') continue
    const item: FlowItem = {
      ...modelItem(node),
      parent: local ? modelKey(id) : undefined,
    }
    if (microcolumnKind(node.visual)) {
      item.disclosure = 'microcolumn'
      item.expanded = openId === node.id
      item.skipPort =
        item.expanded && microcolumnKind(node.visual) === 'lateral'
    }
    items.push(item)
    if (!item.expanded) continue
    const parent = item.id
    const kind = microcolumnKind(node.visual)
    items.push(
      {
        id: detailKey(node.id, 'in'),
        kind: 'terminal',
        label: microcolumnInputLabel(kind),
        parent,
      },
      {
        id: detailKey(node.id, 'concat'),
        kind: 'terminal',
        label: 'Concatenate',
        detail: [compactShapeMath(node.outputShape)],
        parent,
      },
    )
    if (kind === 'lateral')
      items.push({
        id: detailKey(node.id, 'merge'),
        kind: 'terminal',
        label: 'Add local skips',
        parent,
      })
    for (const shell of microcolumnShells(node)) {
      items.push({
        id: detailKey(node.id, shell.id),
        kind: 'shell',
        label: shell.short,
        detail: shell.dimension
          ? [{ ...dimensionMath(shell.dimension), text: shellSizeLabel(shell) }]
          : `${shellSizeLabel(shell)} · ${shell.start}–${shell.end - 1}`,
        color: shell.color,
        address: { nodeId: node.id, shell: shell.id },
        parent,
      })
    }
  }
  const lateral = graph.nodes.find(
    (node) => node.group === id && node.type === 'lateral-sum',
  )
  if (lateral) {
    items.push({
      id: otherColumnsKey,
      label: `${lateral.inputs.length} other K₂ stages`,
      kind: 'terminal',
    })
  }
  return items
}

function addCutawayWires(
  wires: Map<string, FlowWire>,
  node: GraphNode,
  origins: FlowOrigin[],
) {
  const parent = modelKey(node.id)
  const input = detailKey(node.id, 'in')
  const concat = detailKey(node.id, 'concat')
  const recurrent = origins.find(
    (edge) =>
      edge.kind === 'state' && edge.from === node.id && edge.to === node.id,
  )
  const internal = (
    from: string,
    to: string,
    section: ShellSection,
    origin?: FlowOrigin,
  ) => {
    addWire(wires, from, to, origin?.kind ?? 'data', origin).cutaway = {
      nodeId: node.id,
      section,
    }
  }
  internal(parent, input, 'entrance')
  for (const shell of microcolumnShells(node)) {
    const branch = detailKey(node.id, shell.id)
    internal(input, branch, 'branches')
    internal(branch, concat, 'join')
    if (recurrent) addWire(wires, branch, branch, 'state', recurrent)
  }
  if (node.type === 'lateral') {
    const merge = detailKey(node.id, 'merge')
    internal(concat, merge, 'merge')
    for (const origin of origins.filter(
      (edge) => edge.to === node.id && edge.kind === 'skip',
    )) {
      internal(parent, merge, 'merge', origin)
    }
    internal(merge, parent, 'exit')
  } else {
    internal(concat, parent, 'exit')
  }
}

export function makeFlowProjection(
  graph: Graph,
  view: View,
  options: FlowOptions,
): FlowProjection {
  const network = view.kind === 'network'
  const profile = graph.columnBank !== undefined
  const items = !profile
    ? graph.nodes.map((node) => ({
        ...modelItem(node),
        parent: node.group ? modelKey(node.group) : undefined,
        expanded: node.type === 'group',
      }))
    : network
      ? networkItems(graph, options)
      : columnItems(graph, view.columnId, options.microcolumnId)
  const shown = new Set(items.map(({ id }) => id))
  const owners = columnOwners(graph)
  const representatives = new Map<string, string>()
  for (const node of graph.nodes) {
    const direct = modelKey(node.id)
    const owner = network ? owners.get(node.id) : undefined
    const alias = network ? networkAliases[node.id] : undefined
    const choices = [
      direct,
      ...(owner ? [modelKey(owner), modelKey('bank')] : []),
      ...(node.group === 'teacher' ? [modelKey('teacher')] : []),
      ...(alias ? [modelKey(alias)] : []),
    ]
    const visible = choices.find((id) => shown.has(id))
    if (visible) representatives.set(node.id, visible)
  }

  const wires = new Map<string, FlowWire>()
  const origins = architectureEdges(graph)
  for (const edge of origins) {
    let from = representatives.get(edge.from)
    let to = representatives.get(edge.to)
    if (
      profile &&
      edge.kind === 'state' &&
      !options.training &&
      edge.from !== edge.to
    )
      continue
    if (profile && network) {
      if (edge.kind === 'lateral') continue
      // Forward readouts and their input rails meet the bank boundary. Physical
      // columns remain individually selectable inside the bank.
      if (owners.has(edge.from)) from = modelKey('bank')
      if (owners.has(edge.to)) to = modelKey('bank')
    } else if (profile && edge.kind === 'lateral' && to && !from) {
      from = otherColumnsKey
    }
    if (!from || !to || !shown.has(from) || !shown.has(to)) continue
    if (
      edge.kind === 'state' &&
      from === to &&
      edge.from === options.microcolumnId
    )
      continue
    if (from === to && !(edge.from === edge.to && from === modelKey(edge.from)))
      continue
    addWire(wires, from, to, edge.kind, edge)
  }
  const open = network
    ? undefined
    : graph.nodes.find(({ id }) => id === options.microcolumnId)
  if (open && shown.has(detailKey(open.id, 'in')))
    addCutawayWires(wires, open, origins)
  return {
    items,
    wires: [...wires.values()],
    representatives,
    bankColumns:
      profile && network && options.bankOpen ? physicalColumns(graph) : [],
    columnId: profile && view.kind === 'column' ? view.columnId : undefined,
    openMicrocolumn: open?.id,
  }
}

export function incidentLateralBundles(
  graph: Graph,
  projection: FlowProjection,
  selectedId: string | null,
) {
  const columns = projection.bankColumns
  if (!selectedId || !columns.some(({ id }) => id === selectedId)) return []
  const roleById = new Map(columns.map(({ id, role }) => [id, role]))
  const owners = columnOwners(graph)
  const bundles = new Map<string, FlowWire>()
  for (const edge of architectureEdges(graph)) {
    if (edge.kind !== 'lateral') continue
    const from = owners.get(edge.from)
    const to = owners.get(edge.to)
    if (from === selectedId && to && roleById.has(to)) {
      addWire(
        bundles,
        modelKey(from),
        roleKey(roleById.get(to)!),
        'lateral',
        edge,
      )
    } else if (to === selectedId && from && roleById.has(from)) {
      addWire(
        bundles,
        roleKey(roleById.get(from)!),
        modelKey(to),
        'lateral',
        edge,
      )
    }
  }
  return [...bundles.values()]
}
