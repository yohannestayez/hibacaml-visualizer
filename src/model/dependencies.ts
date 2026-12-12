import type { Graph, InputKind } from './graph-schema.ts'

export type Dependency = {
  id: string
  from: string
  to: string
  kind: InputKind | 'state'
  inputIndex?: number
  label?: string
}

export function inputKey(target: string, index: number) {
  return `input:${target}:${index}`
}

export function stateKey(index: number) {
  return `state:${index}`
}

export function architectureEdges(graph: Graph): Dependency[] {
  return [
    ...graph.nodes.flatMap((node) =>
      node.inputs.map((from, index): Dependency => ({
        id: inputKey(node.id, index),
        from,
        to: node.id,
        kind: node.inputKinds?.[index] ?? 'data',
        inputIndex: index,
      })),
    ),
    ...(graph.stateLinks ?? []).map((edge, index): Dependency => ({
      ...edge,
      id: stateKey(index),
      kind: 'state',
    })),
  ]
}
