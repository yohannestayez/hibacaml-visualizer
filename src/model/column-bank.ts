import type { ColumnEntry, Graph } from './graph-schema.ts'

export function physicalColumns(graph: Graph): ColumnEntry[] {
  if (graph.columnBank) return graph.columnBank.columns
  return graph.nodes.flatMap(({ id, group, type, params }) => {
    const role = params.role
    return type === 'group' &&
      group === undefined &&
      (role === 'shared' || role === 'adaptive' || role === 'reserve')
      ? [{ id, role }]
      : []
  })
}

export function activeColumns(
  graph: Graph,
  supportId: string | null,
): ReadonlySet<string> {
  const bank = graph.columnBank
  if (!bank) return new Set()
  const support =
    bank.supports.find(({ id }) => id === supportId) ??
    bank.supports.find(({ id }) => id === bank.defaultSupportId)
  return new Set([
    ...bank.columns.filter(({ role }) => role === 'shared').map(({ id }) => id),
    ...(support?.nonshared ?? []),
  ])
}
