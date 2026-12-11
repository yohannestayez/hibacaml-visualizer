import { z } from 'zod'
import {
  microcolumnKind,
  shellIds,
  shellParameters,
  symbolicShellParameters,
} from './microcolumn.ts'

const name = z.string().trim().min(1)
const color = z.string().regex(/^#[\da-f]{6}$/i, 'Use a six-digit hex color')
const inputKindSchema = z.enum(['data', 'control', 'skip', 'lateral'])
const supportSchema = z.strictObject({
  id: name,
  label: name,
  nonshared: z.array(name),
})
const bankSchema = z.strictObject({
  columns: z
    .array(
      z.strictObject({
        id: name,
        role: z.enum(['shared', 'adaptive', 'reserve']),
      }),
    )
    .min(1),
  nonsharedCount: z.int().nonnegative(),
  defaultSupportId: name,
  supports: z.array(supportSchema).min(1),
})

const visualSchema = z.discriminatedUnion('visualStyle', [
  z.strictObject({ visualStyle: z.literal('slab'), color }),
  z.strictObject({ visualStyle: z.literal('grid'), color }),
  z.strictObject({
    visualStyle: z.literal('custom'),
    color,
    customComponent: name,
  }),
])

const parameterTensorSchema = z.strictObject({
  label: name,
  shape: z.array(z.int().positive()),
  shell: z.enum(shellIds).optional(),
})

const nodeSchema = z.strictObject({
  id: name,
  type: name,
  label: name,
  inputs: z.array(name),
  inputKinds: z.array(inputKindSchema).optional(),
  outputShape: z.array(z.union([z.int().positive(), name])),
  params: z.record(z.string(), z.json()),
  parameterTensors: z.array(parameterTensorSchema).optional(),
  description: z.string().optional(),
  group: name.optional(),
  children: z.array(name).optional(),
  visual: visualSchema,
})

const graphFields = z.strictObject({
  schemaVersion: z.literal(1),
  id: name,
  label: name,
  nodes: z.array(nodeSchema).min(1),
  columnBank: bankSchema.optional(),
  stateLinks: z
    .array(z.strictObject({ from: name, to: name, label: name.optional() }))
    .optional(),
})

export type GraphNode = z.infer<typeof nodeSchema>
export type ParameterTensor = z.infer<typeof parameterTensorSchema>
export type InputKind = z.infer<typeof inputKindSchema>
export type ColumnEntry = z.infer<typeof bankSchema>['columns'][number]

// The input graph and the containment graph use different edges. Iterative
// traversal keeps long, valid chains off the JavaScript call stack.
function findCycle(
  nodes: Map<string, GraphNode>,
  dependencies: (node: GraphNode) => string[],
) {
  const finished = new Set<string>()
  const visiting = new Set<string>()
  for (const node of nodes.values()) {
    if (finished.has(node.id)) continue
    const path = [{ id: node.id, references: dependencies(node).values() }]
    visiting.add(node.id)

    while (path.length) {
      const frame = path[path.length - 1]
      const edge = frame.references.next()
      if (edge.done) {
        finished.add(frame.id)
        visiting.delete(frame.id)
        path.pop()
        continue
      }

      const next = nodes.get(edge.value)
      if (!next || finished.has(next.id)) continue
      if (visiting.has(next.id)) {
        const start = path.findIndex(({ id }) => id === next.id)
        return [...path.slice(start).map(({ id }) => id), next.id]
      }
      visiting.add(next.id)
      path.push({ id: next.id, references: dependencies(next).values() })
    }
  }
  return null
}

export const graphSchema = graphFields.superRefine((graph, context) => {
  const report = (path: (string | number)[], message: string) =>
    context.addIssue({ code: 'custom', path, message })
  const nodes = new Map<string, GraphNode>()
  const indexes = new Map<string, number>()
  const memberships = new Map<string, string[]>()

  graph.nodes.forEach((node, index) => {
    if (nodes.has(node.id)) {
      report(['nodes', index, 'id'], `Duplicate node ID "${node.id}"`)
      return
    }
    nodes.set(node.id, node)
    indexes.set(node.id, index)
    if (node.group !== undefined) {
      const children = memberships.get(node.group) ?? []
      children.push(node.id)
      memberships.set(node.group, children)
    }
  })
  if (nodes.size !== graph.nodes.length) return

  for (const endpoint of ['input', 'output']) {
    if (!graph.nodes.some((node) => node.type === endpoint)) {
      report(['nodes'], `The graph needs at least one "${endpoint}" node`)
    }
  }

  graph.nodes.forEach((node, index) => {
    const kind = microcolumnKind(node.visual)
    if (kind !== undefined) {
      const params = shellParameters.safeParse(node.params)
      const symbolic = symbolicShellParameters.safeParse(node.params)
      if (node.type !== kind) {
        report(
          ['nodes', index, 'type'],
          `The tagged microcolumn must have type "${kind}"`,
        )
      }
      if (symbolic.success) {
        if (typeof node.outputShape.at(-1) !== 'string') {
          report(
            ['nodes', index, 'outputShape'],
            'The last output dimension must be named for symbolic shell widths',
          )
        }
      } else if (!params.success) {
        report(
          ['nodes', index, 'params'],
          'A microcolumn needs one kernel width and three tier widths, all positive integers or all dimension names',
        )
      } else {
        const width = params.data.tierWidths.reduce(
          (sum, tier) => sum + tier,
          params.data.kernelWidth,
        )
        if (node.outputShape.at(-1) !== width) {
          report(
            ['nodes', index, 'outputShape'],
            `The last output dimension must match the ${width} shell neurons`,
          )
        }
      }
    }
    if (node.inputKinds && node.inputKinds.length !== node.inputs.length) {
      report(
        ['nodes', index, 'inputKinds'],
        'Provide one input kind per input, in the same order',
      )
    }
    node.inputs.forEach((source, inputIndex) => {
      if (!nodes.has(source)) {
        report(
          ['nodes', index, 'inputs', inputIndex],
          `Unknown input node "${source}"`,
        )
      }
    })

    if (node.group !== undefined && nodes.get(node.group)?.type !== 'group') {
      report(
        ['nodes', index, 'group'],
        `Parent "${node.group}" must reference a group node`,
      )
    }

    if (node.children === undefined) return
    if (node.type !== 'group') {
      report(
        ['nodes', index, 'children'],
        'Only group nodes can declare children',
      )
      return
    }

    const declared = new Set<string>()
    node.children.forEach((id, childIndex) => {
      const path = ['nodes', index, 'children', childIndex]
      const child = nodes.get(id)
      if (declared.has(id)) report(path, `Duplicate child "${id}"`)
      if (!child) report(path, `Unknown child node "${id}"`)
      else if (child.group !== node.id)
        report(path, `Child "${id}" must declare group "${node.id}"`)
      declared.add(id)
    })
    for (const id of memberships.get(node.id) ?? []) {
      if (!declared.has(id))
        report(['nodes', index, 'children'], `Missing child "${id}"`)
    }
  })

  graph.stateLinks?.forEach((link, index) => {
    for (const end of ['from', 'to'] as const) {
      if (!nodes.has(link[end])) {
        report(
          ['stateLinks', index, end],
          `Unknown state-link node "${link[end]}"`,
        )
      }
    }
  })

  const bank = graph.columnBank
  if (bank) {
    const roles = new Map<string, ColumnEntry['role']>()
    bank.columns.forEach(({ id, role }, index) => {
      const path = ['columnBank', 'columns', index, 'id']
      if (nodes.get(id)?.type !== 'group')
        report(path, `Physical column "${id}" must reference a group node`)
      if (roles.has(id)) report(path, `Duplicate physical column "${id}"`)
      roles.set(id, role)
    })

    const supportIds = new Set<string>()
    bank.supports.forEach(({ id, nonshared }, index) => {
      if (supportIds.has(id))
        report(
          ['columnBank', 'supports', index, 'id'],
          `Duplicate support "${id}"`,
        )
      supportIds.add(id)
      const path = ['columnBank', 'supports', index, 'nonshared']
      if (nonshared.length !== bank.nonsharedCount) {
        report(
          path,
          `Support "${id}" needs ${bank.nonsharedCount} nonshared columns`,
        )
      }
      const seen = new Set<string>()
      nonshared.forEach((column, slot) => {
        const role = roles.get(column)
        if (!role || role === 'shared')
          report(
            [...path, slot],
            `"${column}" must be a nonshared physical column`,
          )
        if (seen.has(column))
          report([...path, slot], `Duplicate support column "${column}"`)
        seen.add(column)
      })
    })
    if (!supportIds.has(bank.defaultSupportId)) {
      report(
        ['columnBank', 'defaultSupportId'],
        `Unknown default support "${bank.defaultSupportId}"`,
      )
    }
  }

  const forwardCycle = findCycle(nodes, (node) => node.inputs)
  if (forwardCycle) {
    report(
      ['nodes', indexes.get(forwardCycle[0]) ?? 0, 'inputs'],
      `Forward cycle: ${forwardCycle.join(' → ')}`,
    )
  }
  const groupCycle = findCycle(nodes, (node) =>
    node.group === undefined ? [] : [node.group],
  )
  if (groupCycle) {
    report(
      ['nodes', indexes.get(groupCycle[0]) ?? 0, 'group'],
      `Containment cycle: ${groupCycle.join(' → ')}`,
    )
  }
})

export type Graph = z.infer<typeof graphSchema>
