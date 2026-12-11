import { z } from 'zod'
import type { GraphNode } from './graph-schema.ts'

export const microcolumnKeys = {
  'microcolumn-bridge': 'bridge',
  'microcolumn-kernel': 'kernel',
  'microcolumn-lateral': 'lateral',
} as const

export type MicrocolumnKind =
  (typeof microcolumnKeys)[keyof typeof microcolumnKeys]
export type MicrocolumnView = 'anatomy' | 'computation'

const shellLabels = [
  { id: 'kernel', label: 'Kernel shell', short: 'Kernel', color: '#b1f3dd' },
  { id: 'tier1', label: 'Tier 1', short: 'Tier 1', color: '#6bd8cf' },
  { id: 'tier2', label: 'Tier 2', short: 'Tier 2', color: '#81b9e6' },
  { id: 'tier3', label: 'Tier 3', short: 'Tier 3', color: '#ae9be3' },
] as const

export type ShellId = (typeof shellLabels)[number]['id']
export const shellIds = [
  'kernel',
  'tier1',
  'tier2',
  'tier3',
] as const satisfies readonly ShellId[]
export type Shell = (typeof shellLabels)[number] & {
  // Numeric shells use model indexes. Schematic shells use marker indexes.
  width: number
  start: number
  end: number
  dimension?: string
}

export const shellParameters = z.object({
  kernelWidth: z.int().positive(),
  tierWidths: z.tuple([
    z.int().positive(),
    z.int().positive(),
    z.int().positive(),
  ]),
})

const dimension = z
  .string()
  .trim()
  .regex(/^[A-Za-z][A-Za-z0-9_]*$/)
export const symbolicShellParameters = z.object({
  kernelWidth: dimension,
  tierWidths: z.tuple([dimension, dimension, dimension]),
})

const schematicMarkerCount = 4

export function microcolumnKind(
  visual: GraphNode['visual'],
): MicrocolumnKind | undefined {
  if (
    visual.visualStyle !== 'custom' ||
    !Object.hasOwn(microcolumnKeys, visual.customComponent)
  )
    return undefined
  return microcolumnKeys[visual.customComponent as keyof typeof microcolumnKeys]
}

export function microcolumnShells(node: GraphNode): Shell[] {
  const numeric = shellParameters.safeParse(node.params)
  const symbolic = symbolicShellParameters.safeParse(node.params)
  const params = numeric.success ? numeric.data : symbolic.data
  if (!params) return []
  const widths = [params.kernelWidth, ...params.tierWidths]
  let start = 0
  return shellLabels.map((shell, index) => {
    const value = widths[index]
    const width = typeof value === 'number' ? value : schematicMarkerCount
    const slice = {
      ...shell,
      width,
      start,
      end: start + width,
      ...(typeof value === 'string' ? { dimension: value } : {}),
    }
    start = slice.end
    return slice
  })
}

export function shellSizeLabel(shell: Shell) {
  return `${shell.dimension ?? shell.width} neurons`
}

export function microcolumnInputLabel(kind: MicrocolumnKind | undefined) {
  if (kind === 'lateral') return 'Lateral sum'
  if (kind === 'bridge') return 'Gated input tokens'
  return 'Incoming features'
}

export function neuronLabel(shell: Shell, channel: number) {
  return shell.dimension
    ? `Representative neuron ${String.fromCharCode(65 + channel - shell.start)}`
    : `Neuron ${channel}`
}
