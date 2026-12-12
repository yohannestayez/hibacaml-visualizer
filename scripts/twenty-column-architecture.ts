import {
  graphSchema,
  type ColumnEntry,
  type Graph,
  type GraphNode,
} from '../src/model/graph-schema.ts'
import { documentedShellTensors } from '../src/model/inspection.ts'
import { microcolumnShells } from '../src/model/microcolumn.ts'

const mint = '#78d8cc'
const blue = '#88abc8'
const violet = '#b399f3'
const amber = '#f2bb88'
const batch = 'batch'
const shellShape = [batch, 1, 26]
const featureShape = [batch, 64]
const classShape = [batch, 10]
const shellParams = { kernelWidth: 8, tierWidths: [4, 6, 8] }
const parameterFree = new Set([
  'input',
  'normalize',
  'tokenize',
  'transform',
  'state',
  'control',
  'support-gate',
  'lateral-sum',
  'mean',
  'add',
  'output',
  'route',
])

function makeNode(
  id: string,
  type: string,
  label: string,
  inputs: string[],
  outputShape: GraphNode['outputShape'],
  details: Partial<
    Omit<GraphNode, 'id' | 'type' | 'label' | 'inputs' | 'outputShape'>
  > = {},
): GraphNode {
  const entry: GraphNode = {
    id,
    type,
    label,
    inputs,
    outputShape,
    params: {},
    ...(parameterFree.has(type) ? { parameterTensors: [] } : {}),
    visual: { visualStyle: 'slab', color: mint },
    ...details,
  }
  if (type === 'bridge' || type === 'kernel' || type === 'lateral') {
    entry.parameterTensors = documentedShellTensors(
      microcolumnShells(entry),
      type === 'bridge' ? 786 : 26,
      type === 'kernel',
    )
  }
  return entry
}

const columns: ColumnEntry[] = Array.from({ length: 20 }, (_, i) => ({
  id: `col-${String(i).padStart(2, '0')}`,
  role: i < 2 ? 'shared' : i < 17 ? 'adaptive' : 'reserve',
}))

function columnNodes(column: ColumnEntry, node: typeof makeNode): GraphNode[] {
  const { id, role } = column
  const child = (name: string) => `${id}/${name}`
  const [
    tokenGate,
    b,
    k1,
    k2,
    lateralSum,
    l,
    pool,
    featureGate,
    logits,
    logitGate,
    cert,
    certGate,
  ] = [
    'token-gate',
    'b',
    'k1',
    'k2',
    'lateral-sum',
    'l',
    'pool',
    'feature-gate',
    'logits',
    'logit-gate',
    'certificate',
    'certificate-gate',
  ].map(child)
  const shellOutputs = [b, k1, k2, l]
  const children = [
    node(
      tokenGate,
      'support-gate',
      'Token gate',
      ['tokens', 'support-mask'],
      [batch, 1, 786],
      {
        inputKinds: ['data', 'control'],
        description:
          'Masks the image token with this physical column’s support bit.',
      },
    ),
    node(b, 'bridge', 'B · Bridge', [tokenGate], shellShape, {
      params: shellParams,
      visual: {
        visualStyle: 'custom',
        customComponent: 'microcolumn-bridge',
        color: blue,
      },
      description:
        'Projects the gated token into four parallel shells and applies their precision gates.',
    }),
    node(k1, 'kernel', 'K₁ · First K stage', [b], shellShape, {
      params: shellParams,
      visual: {
        visualStyle: 'custom',
        customComponent: 'microcolumn-kernel',
        color: mint,
      },
      description:
        'Processes B across the kernel and three shells. The separate state link represents shell-local predictive-coding recurrence.',
    }),
    node(k2, 'kernel', 'K₂ · Second K stage', [k1], shellShape, {
      params: shellParams,
      visual: {
        visualStyle: 'custom',
        customComponent: 'microcolumn-kernel',
        color: mint,
      },
      description:
        'Processes K₁. This final K stage supplies the lateral messages sent to other columns.',
    }),
    node(
      lateralSum,
      'lateral-sum',
      'Other K₂ sum',
      columns
        .filter((other) => other.id !== id)
        .map((other) => `${other.id}/k2`),
      shellShape,
      {
        inputKinds: Array.from({ length: 19 }, () => 'lateral' as const),
        description:
          'Sums the aligned final-K outputs of the other 19 columns before projection. Outside-support columns can still contribute bias-derived offsets.',
      },
    ),
    node(l, 'lateral', 'L · Lateral', [lateralSum, b, k1, k2], shellShape, {
      inputKinds: ['data', 'skip', 'skip', 'skip'],
      params: shellParams,
      visual: {
        visualStyle: 'custom',
        customComponent: 'microcolumn-lateral',
        color: violet,
      },
      description:
        'Projects the lateral sum and adds the three unprojected local skips after the shell transformation.',
    }),
    node(pool, 'pool', 'Feature pool', shellOutputs, featureShape, {
      params: { projections: 4, projectionShape: [26, 64] },
      parameterTensors: [
        ...['B', 'K₁', 'K₂', 'L'].map((source) => ({
          label: `${source} projection`,
          shape: [26, 64],
        })),
        { label: 'Bias', shape: [64] },
      ],
      description:
        'Flattens each of B, K₁, K₂ and L separately. Four learned projections sum with a bias and pass through tanh.',
    }),
    node(
      featureGate,
      'support-gate',
      'Feature gate',
      [pool, 'support-mask'],
      featureShape,
      {
        inputKinds: ['data', 'control'],
        description:
          'Masks the 64 features before composition and auxiliary aggregation.',
      },
    ),
    node(logits, 'linear', 'Column logits', [pool], classShape, {
      params: { weightShape: [64, 10] },
      parameterTensors: [
        { label: 'Weights', shape: [64, 10] },
        { label: 'Bias', shape: [10] },
      ],
      description: 'Projects the unmasked feature pool into ten class logits.',
    }),
    node(
      logitGate,
      'support-gate',
      'Logit gate',
      [logits, 'support-mask'],
      classShape,
      {
        inputKinds: ['data', 'control'],
        description: 'Masks column logits before the base readout.',
      },
    ),
    node(cert, 'state', 'Saved certificate', [], [14], {
      description:
        'Stored training summaries of shell statistics and column roles. A report-time forward pass reads these summaries.',
      visual: { visualStyle: 'grid', color: violet },
    }),
    node(
      certGate,
      'support-gate',
      'Certificate gate',
      [cert, 'support-mask'],
      [batch, 10],
      {
        inputKinds: ['data', 'control'],
        params: {
          fields: [
            'q_mean',
            'prec_mean',
            'pred_mean',
            'live_frac',
            'tier_q[0]',
            'tier_q[1]',
            'tier_q[2]',
            'shared_abstraction_mass',
            'specificity_load',
            'demotion_pressure',
          ],
        },
        description:
          'Selects and masks the ten certificate fields used by the composer.',
      },
    ),
  ]
  return [
    node(id, 'group', `Column ${id.slice(-2)}`, [], featureShape, {
      group: 'bank',
      children: children.map(({ id }) => id),
      description: `Physical ${role} column. Its B, K₁, K₂ and L microcolumns feed its own feature pool and classifier projection.`,
      visual: {
        visualStyle: 'slab',
        color: role === 'shared' ? blue : role === 'reserve' ? '#7287a0' : mint,
      },
    }),
    ...children.map((member) => ({ ...member, group: id })),
  ]
}

export type TopologyNode = Pick<
  GraphNode,
  'id' | 'type' | 'inputs' | 'inputKinds' | 'group' | 'children' | 'visual'
>

type Profile = {
  id: string
  label: string
  supportLabels: readonly [adaptive: string, reserve: string]
  author?: (entry: TopologyNode) => GraphNode
}

export function makeTwentyColumnGraph(profile: Profile): Graph {
  const node: typeof makeNode = (...args) => {
    if (!profile.author) return makeNode(...args)
    const [id, type, , inputs, , details] = args
    return profile.author({
      id,
      type,
      inputs,
      visual: details?.visual ?? { visualStyle: 'slab', color: mint },
      ...(details?.inputKinds ? { inputKinds: details.inputKinds } : {}),
      ...(details?.group ? { group: details.group } : {}),
      ...(details?.children ? { children: details.children } : {}),
    })
  }
  const columnIds = columns.map(({ id }) => id)
  const gatedFeatures = columnIds.map((id) => `${id}/feature-gate`)
  const gatedCertificates = columnIds.map((id) => `${id}/certificate-gate`)
  const teacherSteps = [
    node('teacher/audit', 'audit', 'Audit bundle', [], [], {
      description:
        'Assemble current-task validation, old-task validation, and current-task fit batches for trials.',
    }),
    node(
      'teacher/screen',
      'search',
      'Adaptive search',
      ['teacher/audit'],
      [455],
      {
        params: { ordinaryCandidates: 455, reserves: 'conditional' },
        description:
          'Screen 455 adaptive triples with the shared columns included. Certificate evidence and switching costs inform ranking. Reserve recruitment is conditional.',
      },
    ),
    node(
      'teacher/shortlist',
      'search',
      'Shortlist',
      ['teacher/screen'],
      [8, 3],
      {
        params: { size: 8 },
        description: 'Keep the leading candidates for short trials.',
      },
    ),
    node(
      'teacher/rollout',
      'audit',
      'Trial clones',
      ['teacher/shortlist'],
      [],
      {
        description:
          'Test supports and shell-controller settings on disposable clones. Score current fit and old-task retention on the resulting states.',
      },
    ),
    node('teacher/reselect', 'audit', 'Reselection', ['teacher/rollout'], [3], {
      description:
        'Compare the rollout winner with eligible local or proposal-bank alternatives.',
    }),
    node(
      'teacher/commit',
      'control',
      'Commit support',
      ['teacher/reselect'],
      [3],
      {
        description:
          'Commit the accepted tuple and shell settings. A later one-swap audit may revise the support during training.',
      },
    ),
  ]

  return graphSchema.parse({
    schemaVersion: 1,
    id: profile.id,
    label: profile.label,
    columnBank: {
      columns,
      nonsharedCount: 3,
      defaultSupportId: 'initial',
      supports: [
        {
          id: 'initial',
          label: profile.supportLabels[0],
          nonshared: ['col-02', 'col-03', 'col-04'],
        },
        {
          id: 'reserve-example',
          label: profile.supportLabels[1],
          nonshared: ['col-04', 'col-09', 'col-17'],
        },
      ],
    },
    nodes: [
      node('image', 'input', 'Image', [], [batch, 28, 28, 1], {
        visual: { visualStyle: 'grid', color: blue },
        description:
          'Raw Split-MNIST image. The classifier and inference router use separate preprocessing paths.',
      }),
      node(
        'normalize',
        'normalize',
        'Normalize image',
        ['image'],
        [batch, 28, 28, 1],
      ),
      node(
        'tokens',
        'tokenize',
        'Image token',
        ['normalize'],
        [batch, 1, 786],
        {
          description:
            'Flattens one normalized image into 784 pixel values and appends two coordinates.',
          visual: { visualStyle: 'grid', color: blue },
        },
      ),
      node(
        'router-image',
        'transform',
        'Straighten image for routing',
        ['image'],
        [batch, 28, 28],
        {
          description: 'Corrects for slant before the router compares images.',
        },
      ),
      node('saved-supports', 'state', 'Saved supports', [], ['supports', 3], {
        description: 'Stores each acquired task’s final nonshared support.',
        visual: { visualStyle: 'grid', color: violet },
      }),
      node(
        'prototype-bank',
        'state',
        'Prototype bank',
        [],
        ['supports', 20, 784],
        {
          params: { prototypesPerSupport: 20 },
          description:
            'Stores 20 representative image patterns for each saved set of columns, learned from that task’s training images.',
          visual: { visualStyle: 'grid', color: violet },
        },
      ),
      node(
        'router',
        'route',
        'Router',
        ['router-image', 'prototype-bank', 'saved-supports'],
        [batch, 3],
        {
          visual: {
            visualStyle: 'custom',
            color: violet,
            customComponent: 'support-selector',
          },
          description:
            'Chooses which saved set of columns to activate for this image. It compares the straightened image with 20 representative patterns per set, allowing small shifts and shape changes. The closest match wins.',
        },
      ),
      node('support-mask', 'control', 'Support mask', ['router'], [batch, 20], {
        inputKinds: ['control'],
        params: { shared: 2, nonshared: 3 },
        description:
          'Adds both shared columns and selects the three nonshared columns. The mask gates tokens, features, logits and certificate inputs.',
        visual: { visualStyle: 'slab', color: violet },
      }),
      node('teacher', 'group', 'Training teacher', [], [], {
        children: teacherSteps.map(({ id }) => id),
        description:
          'At searched task boundaries the teacher audits, shortlists and trials candidate supports, then commits a choice. At inference, the router chooses from saved supports for each image.',
        visual: { visualStyle: 'slab', color: violet },
      }),
      ...teacherSteps.map((step) => ({ ...step, group: 'teacher' })),
      node('bank', 'group', 'Physical column bank', [], [], {
        children: columnIds,
        description:
          'Two shared, fifteen adaptive and three reserve columns. The same physical bank stays in place as support changes.',
      }),
      ...columns.flatMap((column) => columnNodes(column, node)),
      node(
        'base-logits',
        'mean',
        'Base logits',
        columnIds.map((id) => `${id}/logit-gate`),
        classShape,
        {
          params: { divisor: 5 },
          description:
            'Sums the masked column logits and divides by the configured support size.',
          visual: { visualStyle: 'slab', color: blue },
        },
      ),
      node('query', 'input', 'Zero query', [], [batch, 5], {
        description: 'The composer’s query is zero in this Class-IL profile.',
      }),
      node(
        'attention',
        'attention',
        'Composer attention',
        [...gatedFeatures, ...gatedCertificates, 'query'],
        [batch, 20],
        {
          params: { topK: 3, hiddenWidth: 64 },
          description:
            'Uses masked features and a learned prior over masked certificates. Retains at most three attention weights independently of the five-column support.',
          visual: { visualStyle: 'slab', color: violet },
        },
      ),
      node(
        'composer',
        'composer',
        'Composer correction',
        ['attention', ...gatedFeatures],
        classShape,
        {
          description:
            'Projects the attention-weighted sum of column features into ten correction logits.',
          parameterTensors: [
            { label: 'Output weights', shape: [64, 10] },
            { label: 'Output bias', shape: [10] },
          ],
          visual: { visualStyle: 'slab', color: violet },
        },
      ),
      node(
        'combined-logits',
        'add',
        'Combine logits',
        ['base-logits', 'composer'],
        classShape,
        {
          params: { correctionScale: 0.42 },
          description:
            'Adds 0.42 times the composer correction to the base logits.',
        },
      ),
      node(
        'output',
        'output',
        'Ten-way softmax',
        ['combined-logits'],
        classShape,
        {
          description:
            'Outputs a distribution over all ten digits in the Class-IL profile.',
          visual: { visualStyle: 'grid', color: amber },
        },
      ),
      node(
        'active-features',
        'mean',
        'Mean column features',
        gatedFeatures,
        featureShape,
        {
          params: { divisor: 5 },
          description:
            'Supplies the same masked feature mean to both auxiliary hierarchy heads.',
        },
      ),
      node(
        'hier-mid',
        'auxiliary',
        'Mid hierarchy',
        ['active-features'],
        [batch, 4, 10],
        {
          description:
            'Four auxiliary class distributions trained with quadrant-aware soft targets.',
        },
      ),
      node(
        'hier-global',
        'auxiliary',
        'Global hierarchy',
        ['active-features'],
        classShape,
        {
          description:
            'An auxiliary global class head. It shares the feature mean with the mid head.',
        },
      ),
    ],
    stateLinks: [
      ...columnIds.flatMap((id) => [
        ...['k1', 'k2'].map((stage) => ({
          from: `${id}/${stage}`,
          to: `${id}/${stage}`,
          label: 'Previous latent state',
        })),
        ...['b', 'k1', 'k2', 'l'].map((stage) => ({
          from: `${id}/${stage}`,
          to: `${id}/certificate`,
          label: 'Observe on certificate refresh',
        })),
        {
          from: `${id}/certificate`,
          to: 'teacher/screen',
          label: 'Certificate reuse evidence',
        },
      ]),
      {
        from: 'teacher/commit',
        to: 'support-mask',
        label: 'Committed training support',
      },
      {
        from: 'support-mask',
        to: 'saved-supports',
        label: 'Final support at task completion',
      },
      {
        from: 'saved-supports',
        to: 'prototype-bank',
        label: 'Acquire prototypes on current-task fit data',
      },
      {
        from: 'router-image',
        to: 'prototype-bank',
        label: 'Fit centroids from encoded fit samples',
      },
    ],
  })
}
