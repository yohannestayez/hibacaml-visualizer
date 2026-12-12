import type { TrainingFrame } from './training/replay.ts'
import type { GraphNode } from '../model/graph-schema.ts'
import {
  microcolumnKind,
  microcolumnShells,
  type Shell,
  type ShellId,
} from '../model/microcolumn.ts'

export type WeightFamily = 'incoming' | 'recurrent'
type Feature = { id: string; label: string; group: string; color: string }

export type NeuronWeights = {
  incoming: readonly number[]
  recurrent: readonly number[]
  bias: number
  logPrecision: number
}

type WeightRow = {
  channel: number
  shell: ShellId
  before: NeuronWeights
  after: NeuronWeights
}

const markersPerGroup = 3
const tokenFeatureCount = 12
export const weightScale = 1

export function sampleWeight(key: string) {
  let hash = 2166136261
  for (const symbol of key)
    hash = Math.imul(hash ^ symbol.charCodeAt(0), 16777619)
  return ((hash >>> 0) % 10000) / 5000 - 1
}

export const roundWeight = (value: number) => Math.round(value * 1000) / 1000
export const precisionGate = (logPrecision: number) =>
  1 / (1 + Math.exp(-logPrecision))

function featureSet(
  node: GraphNode,
  shell: Shell,
  family: WeightFamily,
): Feature[] {
  const grouped = family === 'recurrent' ? [shell] : microcolumnShells(node)
  return family === 'incoming' && microcolumnKind(node.visual) === 'bridge'
    ? Array.from({ length: tokenFeatureCount }, (_, i) => ({
        id: `token-${i + 1}`,
        label: `Token feature ${i + 1}`,
        group: 'Token features',
        color: '#83eee0',
      }))
    : grouped.flatMap((group) =>
        Array.from({ length: markersPerGroup }, (_, i) => ({
          id: `${group.id}-${i + 1}`,
          label: `${group.short} · ${i + 1}`,
          group: group.short,
          color: group.color,
        })),
      )
}

function startingWeights(node: GraphNode, channel: number): NeuronWeights {
  const key = `${node.id}:${channel}`
  return {
    incoming: Array.from({ length: tokenFeatureCount }, (_, i) =>
      roundWeight(0.74 * sampleWeight(`${key}:incoming:${i}`)),
    ),
    recurrent:
      microcolumnKind(node.visual) === 'kernel'
        ? Array.from({ length: markersPerGroup }, (_, i) =>
            roundWeight(0.57 * sampleWeight(`${key}:recurrent:${i}`)),
          )
        : [],
    bias: roundWeight(0.27 * sampleWeight(`${key}:bias`)),
    logPrecision: roundWeight(0.65 * sampleWeight(`${key}:precision`)),
  }
}

export function inspectWeights(
  node: GraphNode,
  shellId: ShellId,
  channel: number,
  family: WeightFamily,
  frame?: TrainingFrame | null,
) {
  const shells = microcolumnShells(node)
  const shell = shells.find(({ id }) => id === shellId)
  const kind = microcolumnKind(node.visual)
  if (
    !kind ||
    !shell ||
    channel < shell.start ||
    channel >= shell.end ||
    (family === 'recurrent' && kind !== 'kernel')
  )
    return null

  // Preserve the edited slot in each shell and include the currently selected
  // neuron when a concrete fixture has more markers than the schematic grid.
  const channels = (entry: Shell) => {
    const visible = Array.from(
      { length: Math.min(entry.width, 4) },
      (_, i) => entry.start + i,
    )
    if (entry.id === shell.id && !visible.includes(channel))
      visible[visible.length - 1] = channel
    return visible
  }
  const byChannel = new Map(
    shells.flatMap((entry) =>
      channels(entry).map(
        (slot) => [slot, startingWeights(node, slot)] as const,
      ),
    ),
  )
  let before = byChannel
  for (const operation of frame?.state.weightChanges ?? []) {
    if (operation === frame?.weightChange) before = new Map(byChannel)
    if (operation.kind === 'update') {
      if (node.group && operation.columns.has(node.group)) {
        for (const [slot, values] of byChannel) {
          const key = `${node.id}:${slot}:${operation.step}`
          byChannel.set(slot, {
            ...values,
            incoming: values.incoming.map((weight, i) =>
              roundWeight(weight + 0.065 * sampleWeight(`${key}:${i}`)),
            ),
            bias: roundWeight(
              values.bias + 0.032 * sampleWeight(`${key}:bias`),
            ),
            logPrecision: roundWeight(
              values.logPrecision + 0.046 * sampleWeight(`${key}:precision`),
            ),
          })
        }
      }
      continue
    }

    const edit = operation.edit
    if (edit.nodeId !== node.id) continue
    const source = shells.find(({ id }) => id === edit.shell)
    const slot = edit.slot ?? 0
    if (!source || slot >= source.width) continue
    const index = source.start + slot
    const current = byChannel.get(index)
    if (!current) continue
    if (edit.kind === 'inhibition') {
      byChannel.set(index, {
        ...current,
        logPrecision: roundWeight(current.logPrecision - 0.65),
      })
    } else if (edit.kind === 'prune') {
      byChannel.set(index, {
        ...current,
        incoming: current.incoming.map(() => 0),
        bias: 0,
        logPrecision: -8,
      })
    } else {
      const partner = shells.find(({ id }) => id === edit.partner)
      if (!partner || slot >= partner.width) continue
      const otherIndex = partner.start + slot
      const other = byChannel.get(otherIndex)
      if (!other) continue
      byChannel.set(index, { ...other, recurrent: current.recurrent })
      byChannel.set(otherIndex, { ...current, recurrent: other.recurrent })
    }
  }
  const rows: WeightRow[] = channels(shell).map((slot) => ({
    channel: slot,
    shell: shell.id,
    before: before.get(slot)!,
    after: byChannel.get(slot)!,
  }))
  const selected = rows.find((row) => row.channel === channel)!
  const latestEdit = frame?.event.edit
  const editSlot = latestEdit?.slot ?? 0
  const hasPartner =
    latestEdit?.nodeId === node.id &&
    latestEdit.kind === 'exchange' &&
    (shell.id === latestEdit.shell || shell.id === latestEdit.partner) &&
    channel === shell.start + editSlot
  const partnerShell = hasPartner
    ? shells.find(
        ({ id }) =>
          id ===
          (shell.id === latestEdit.shell
            ? latestEdit.partner
            : latestEdit.shell),
      )
    : undefined
  return {
    kind,
    shell,
    rows,
    selected,
    features: featureSet(node, shell, family),
    inputWidth:
      family === 'recurrent'
        ? (shell.dimension ?? 'd_s')
        : kind === 'bridge'
          ? 'D_in'
          : 'D_col',
    partner: partnerShell
      ? {
          shell: partnerShell,
          channel: partnerShell.start + editSlot,
          before: before.get(partnerShell.start + editSlot)!,
          after: byChannel.get(partnerShell.start + editSlot)!,
        }
      : undefined,
    editApplies:
      frame?.weightChange?.kind === 'shell-edit' &&
      frame.weightChange.edit.nodeId === node.id,
  }
}
