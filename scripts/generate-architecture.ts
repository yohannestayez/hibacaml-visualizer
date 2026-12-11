import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { format, resolveConfig } from 'prettier'
import type { GraphNode } from '../src/model/graph-schema.ts'
import {
  makeTwentyColumnGraph,
  type TopologyNode,
} from './twenty-column-architecture.ts'

const shellShape = ['batch', 'T', 'D_col']
const shellParams = {
  kernelWidth: 'd_kernel',
  tierWidths: ['d_1', 'd_2', 'd_3'],
}
const featureShape = ['batch', 'D_feat']
const classShape = ['batch', 'C']
const tokenShape = ['batch', 'T', 'D_in']
const rawShape = ['batch', 'input_axes']

type Metadata = {
  label: string
  outputShape: GraphNode['outputShape']
  params?: GraphNode['params']
}

const network = {
  image: { label: 'Input sample', outputShape: rawShape },
  normalize: { label: 'Prepare input', outputShape: rawShape },
  tokens: { label: 'Input tokens', outputShape: tokenShape },
  'router-image': {
    label: 'Routing representation',
    outputShape: ['batch', 'D_route'],
  },
  'saved-supports': {
    label: 'Saved supports',
    outputShape: ['N_supports', 'S_nonshared'],
  },
  'prototype-bank': {
    label: 'Support prototypes',
    outputShape: ['N_supports', 'P', 'D_route'],
    params: { prototypesPerSupport: 'P' },
  },
  router: { label: 'Support router', outputShape: ['batch', 'S_nonshared'] },
  'support-mask': {
    label: 'Support mask',
    outputShape: ['batch', 'N_columns'],
  },
  teacher: { label: 'Training teacher', outputShape: [] },
  'teacher/audit': { label: 'Audit bundle', outputShape: [] },
  'teacher/screen': {
    label: 'Candidate search',
    outputShape: ['N_candidates'],
    params: { reserves: 'conditional' },
  },
  'teacher/shortlist': {
    label: 'Shortlist',
    outputShape: ['N_shortlist', 'S_nonshared'],
  },
  'teacher/rollout': { label: 'Trial clones', outputShape: [] },
  'teacher/reselect': { label: 'Reselection', outputShape: ['S_nonshared'] },
  'teacher/commit': { label: 'Commit support', outputShape: ['S_nonshared'] },
  bank: { label: 'Column bank', outputShape: [] },
  'base-logits': {
    label: 'Base class scores',
    outputShape: classShape,
    params: { divisor: 'S_active' },
  },
  query: { label: 'Context query', outputShape: ['batch', 'D_ctx'] },
  attention: {
    label: 'Composer attention',
    outputShape: ['batch', 'N_columns'],
    params: { topK: 'k', hiddenWidth: 'D_hidden' },
  },
  composer: { label: 'Composer correction', outputShape: classShape },
  'combined-logits': {
    label: 'Combine class scores',
    outputShape: classShape,
    params: { correctionScale: 'λ' },
  },
  output: { label: 'Class probabilities', outputShape: classShape },
  'active-features': {
    label: 'Mean column features',
    outputShape: featureShape,
    params: { divisor: 'S_active' },
  },
  'hier-mid': {
    label: 'Intermediate hierarchy head',
    outputShape: ['batch', 'N_regions', 'C'],
  },
  'hier-global': { label: 'Global hierarchy head', outputShape: classShape },
} satisfies Record<string, Metadata>

const column = {
  'token-gate': { label: 'Token gate', outputShape: tokenShape },
  b: { label: 'B · Bridge', outputShape: shellShape, params: shellParams },
  k1: {
    label: 'K₁ · First kernel stage',
    outputShape: shellShape,
    params: shellParams,
  },
  k2: {
    label: 'K₂ · Final kernel stage',
    outputShape: shellShape,
    params: shellParams,
  },
  'lateral-sum': { label: 'Lateral message sum', outputShape: shellShape },
  l: {
    label: 'L · Lateral refinement',
    outputShape: shellShape,
    params: shellParams,
  },
  pool: { label: 'Feature pool', outputShape: featureShape },
  'feature-gate': { label: 'Feature gate', outputShape: featureShape },
  logits: { label: 'Column class scores', outputShape: classShape },
  'logit-gate': { label: 'Class-score gate', outputShape: classShape },
  certificate: { label: 'Saved certificate', outputShape: ['D_cert_total'] },
  'certificate-gate': {
    label: 'Certificate gate',
    outputShape: ['batch', 'D_cert'],
  },
} satisfies Record<string, Metadata>

function lookup(entries: Record<string, Metadata>, key: string) {
  return Object.hasOwn(entries, key) ? entries[key] : undefined
}

function author(entry: TopologyNode): GraphNode {
  const { id, group } = entry
  const metadata =
    group === 'bank'
      ? { label: `Column ${id.slice(-2)}`, outputShape: featureShape }
      : (lookup(network, id) ?? lookup(column, id.replace(/^col-\d+\//, '')))
  if (!metadata) throw new Error(`Missing schematic metadata for "${id}"`)
  return {
    ...entry,
    label: metadata.label,
    outputShape: metadata.outputShape,
    params: metadata.params ?? {},
  }
}

export function makeArchitectureGraph() {
  return makeTwentyColumnGraph({
    id: 'hibacaml-architecture',
    label: '20-column schematic',
    supportLabels: ['Adaptive allocation', 'Reserve inclusion'],
    author,
  })
}

if (import.meta.main) {
  const path = fileURLToPath(
    new URL(
      '../src/model/fixtures/hibacaml-architecture.json',
      import.meta.url,
    ),
  )
  const settings = await resolveConfig(path)
  await writeFile(
    path,
    await format(JSON.stringify(makeArchitectureGraph()), {
      ...settings,
      filepath: path,
    }),
  )
}
