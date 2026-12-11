import { graphSchema, type Graph } from './graph-schema.ts'

export type GraphIssue = {
  path: string
  message: string
  nodeId?: string
}

export type GraphLoadResult =
  { ok: true; graph: Graph } | { ok: false; issues: GraphIssue[] }

function nodeIdAt(data: unknown, index: unknown) {
  if (
    typeof index !== 'number' ||
    typeof data !== 'object' ||
    data === null ||
    !('nodes' in data)
  ) {
    return undefined
  }
  const nodes: unknown = data.nodes
  if (!Array.isArray(nodes)) return undefined
  const node: unknown = nodes[index]
  if (
    typeof node === 'object' &&
    node !== null &&
    'id' in node &&
    typeof node.id === 'string'
  ) {
    return node.id.trim()
  }
  return undefined
}

export function loadGraph(source: string): GraphLoadResult {
  let data: unknown
  try {
    data = JSON.parse(source)
  } catch (error) {
    return {
      ok: false,
      issues: [
        {
          path: 'graph',
          message:
            error instanceof Error
              ? `Invalid JSON. ${error.message}`
              : 'Invalid JSON.',
        },
      ],
    }
  }

  const result = graphSchema.safeParse(data)
  if (result.success) return { ok: true, graph: result.data }
  return {
    ok: false,
    issues: result.error.issues.map((issue) => ({
      path: issue.path.length ? issue.path.map(String).join('.') : 'graph',
      message: issue.message,
      nodeId:
        issue.path[0] === 'nodes' ? nodeIdAt(data, issue.path[1]) : undefined,
    })),
  }
}
