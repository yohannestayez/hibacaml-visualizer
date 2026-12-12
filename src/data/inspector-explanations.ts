import { activeColumns } from '../model/column-bank.ts'
import type { ColumnEntry, Graph, GraphNode } from '../model/graph-schema.ts'
import { dimensionMath, shapeMath, type MathText } from '../model/notation.ts'
import {
  microcolumnShells,
  neuronLabel,
  type MicrocolumnKind,
  type Shell,
  type ShellId,
} from '../model/microcolumn.ts'

export type Explanation = {
  summary?: string
  receives: string
  sends: string
  steps?: readonly string[]
  example?: MathText
}

type Context = {
  graph: Graph
  node: GraphNode
  nodes: ReadonlyMap<string, GraphNode>
}

type Entry = Explanation | ((context: Context) => Explanation)

function setting(node: GraphNode | undefined, name: string) {
  const value = node?.params[name]
  return typeof value === 'number' || typeof value === 'string'
    ? value
    : undefined
}

export function hasColumnArchitecture(graph: Graph) {
  return (
    graph.columnBank !== undefined &&
    graph.nodes.some(({ id, type }) => id === 'router' && type === 'route') &&
    graph.nodes.some(({ id, type }) => id === 'bank' && type === 'group')
  )
}

const network: Record<string, Entry> = {
  image: {
    summary:
      'An input sample starts two jobs. One path builds tokens for the column bank, and the support router uses the other path to choose which columns participate.',
    receives: 'A sample in the input format of the task',
    sends: 'The sample to the tokenizer path and the routing path',
    steps: [
      'Prepare the sample for the token encoder on the classification path.',
      'Prepare a representation of the same sample for comparison with the router’s saved prototypes.',
    ],
  },
  normalize: {
    summary:
      'This step prepares the input in the format and range the token encoder expects.',
    receives: 'The original input sample',
    sends: 'Prepared input to the token encoder',
    steps: [
      'Apply the preprocessing configured for this kind of input.',
      'Hand the result to the token encoder, which determines how many tokens to produce and what each token contains.',
    ],
  },
  tokens: ({ node }) => ({
    summary:
      'The tokenizer represents the prepared input as a sequence of feature vectors that supported columns can read.',
    receives: 'The prepared input sample',
    sends: 'Input tokens to the column token gates',
    steps: [
      'Break the input into the sequence of tokens used by the model.',
      'Give each token a feature vector and pass them to the gates. The same tokens are available to every supported column.',
    ],
    example: [
      'The token shape is ',
      shapeMath(node.outputShape),
      '. The middle dimension counts tokens per sample, and the last counts features in each token.',
    ],
  }),
  'router-image': {
    summary:
      'The routing path encodes a sample in the same feature space as the support prototypes so the Router can compare them.',
    receives: 'The input sample',
    sends: 'A routing representation to the support router',
    steps: [
      'Apply the routing encoder for the input type.',
      'Use the resulting features to compare this sample with the representations saved for earlier supports.',
    ],
  },
  'saved-supports': {
    summary:
      'A saved support specifies the nonshared columns used together for an earlier task. The Router can reuse one of these sets.',
    receives: 'The final training support for a task',
    sends: 'A catalogue of nonshared column sets to the Router',
    steps: [
      'Save the nonshared column set for a task.',
      'Associate that set with the prototypes fitted from its training samples. The support mask adds the shared columns later.',
    ],
  },
  'prototype-bank': {
    summary:
      'The prototype bank keeps representative patterns for each saved support so the Router can compare a new sample with examples of that support’s past inputs.',
    receives:
      'Representations fitted from training samples for each saved support',
    sends: 'The saved patterns to the Router',
    steps: [
      'Group similar representations from the training samples and retain representative patterns.',
      'Keep those patterns associated with the saved support.',
    ],
    example: [
      dimensionMath('P'),
      ' is the number of prototypes stored per support. ',
      dimensionMath('D_route'),
      ' is the width of the routing representation.',
    ],
  },
  router: {
    summary:
      'The support router chooses a saved set of nonshared columns by looking for the closest familiar pattern in the input’s routing representation.',
    receives:
      'The input’s routing representation, saved supports, and their prototypes',
    sends: 'The selected nonshared columns to the support mask',
    steps: [
      'Compare the sample with the prototypes using the configured distance rule.',
      'Use the closest prototype for each support to rank the choices.',
      'Send the selected nonshared columns to the support mask, which also includes the shared columns.',
    ],
    example:
      'A support can win because one of its prototypes is a close match, even if its other prototypes are farther away.',
  },
  'support-mask': {
    summary:
      'The support mask turns a list of selected columns into one on-or-off value for every physical column.',
    receives:
      'The assigned training support or the Router’s inference choice, plus the shared columns',
    sends: 'One support bit per column to its gates',
    steps: [
      'During training, the teacher commits a support and each batch reuses that mask until a revision. During inference, the Router chooses a saved support for the sample.',
      'Set the shared and chosen nonshared columns to 1. Set the remaining physical columns to 0.',
      'Use each bit at the token, feature, class-score, and certificate gates.',
      'Keep the physical bank and its lateral links in place. Outside-support columns can still supply lateral offsets.',
    ],
    example:
      'With bit 1 the token gate passes the input tokens through. With bit 0 it sends zeros.',
  },
  bank: ({ graph }) => {
    const columns = graph.columnBank?.columns ?? []
    const shared = columns.filter(({ role }) => role === 'shared').length
    const adaptive = columns.filter(({ role }) => role === 'adaptive').length
    const reserve = columns.filter(({ role }) => role === 'reserve').length
    return {
      summary:
        'The bank is the full collection of columns. Every column has the same kinds of building blocks, and its role determines how it can join a support.',
      receives: 'The input tokens and one support bit per column',
      sends: 'Gated features, logits, and certificate fields to the readouts',
      steps: [
        'Shared columns join every support. The teacher ordinarily selects nonshared columns from the adaptive group.',
        'Reserve columns can be recruited through the teacher’s conditional search.',
        'Columns also communicate through final-K-to-L connections that remain part of the physical graph.',
      ],
      example: `This bank contains ${shared} shared, ${adaptive} adaptive, and ${reserve} reserve columns.`,
    }
  },
  teacher: {
    summary:
      'The training teacher helps decide which columns should learn a task while accounting for earlier tasks.',
    receives: 'Current-task batches, old-task validation, and column evidence',
    sends: 'A committed training support and shell-controller settings',
    steps: [
      'Audit the available evidence and screen candidate sets of columns.',
      'Try promising sets and shell-edit settings on disposable copies of the trainer.',
      'Compare the rollout winner with eligible alternatives, then commit the accepted choice to the live trainer.',
    ],
    example:
      'A teacher can compare how two column sets learn the new task and how well they retain earlier behavior before committing one.',
  },
  'teacher/audit': {
    summary:
      'The audit bundle gives every candidate the same evidence to be judged on.',
    receives:
      'Current-task validation and fit batches, plus old-task validation',
    sends: 'A shared evaluation bundle to the candidate search',
    steps: [
      'Collect validation examples to check new-task fit and retention on earlier tasks.',
      'Keep separate fit batches for the short learning trials on trainer copies.',
    ],
  },
  'teacher/screen': ({ node }) => {
    const count = setting(node, 'ordinaryCandidates')
    return {
      summary:
        'The adaptive search ranks candidate sets of nonshared columns before spending time on learning trials.',
      receives:
        'The audit bundle, adaptive columns, and saved certificate evidence',
      sends: 'Ranked support candidates to the shortlist',
      steps: [
        'Evaluate adaptive combinations with the shared columns included.',
        'Use validation scores, switching costs, and certificate reuse evidence to rank the candidates.',
        'Consider a reserve column when the recruitment conditions are met.',
      ],
      example:
        count === undefined
          ? undefined
          : `The ordinary search screens ${count} adaptive combinations in this profile.`,
    }
  },
  'teacher/shortlist': ({ node }) => {
    const size = setting(node, 'size')
    return {
      summary:
        'Shortlisting keeps the most promising support choices for the more expensive learning trials.',
      receives: 'The ranked candidates from adaptive search',
      sends: 'The leading candidates to the trial clones',
      steps: [
        'Keep the leading support candidates after the initial ranking.',
        'Try each shortlisted support with nearby shell-controller settings on a trainer copy.',
      ],
      example:
        size === undefined
          ? undefined
          : `This graph documents a shortlist size of ${size}.`,
    }
  },
  'teacher/rollout': {
    summary:
      'A trial clone tests how a candidate would learn before the live trainer adopts it.',
    receives: 'A shortlisted support, a shell setting, and fit batches',
    sends: 'Trial scores used for reselection',
    steps: [
      'Copy the current trainer and configure it with one candidate support and shell setting.',
      'Share the first optimizer update across settings for the same support and batch. The settings first affect the shell editor after this update.',
      'Compare new-task fit and old-task retention after trial learning. Overlapping columns and lateral connections can carry those changes into earlier predictions.',
      'Choose the lowest rollout score for the parent comparison. The trial weights stay on their copies.',
    ],
  },
  'teacher/reselect': {
    summary:
      'Reselection checks whether a final alternative is better than the provisional rollout winner.',
    receives:
      'The rollout winner, a local alternative, and eligible saved proposals',
    sends: 'An accepted support choice to the commit step',
    steps: [
      'Compare the rollout winner with the best eligible local neighbor and proposal-bank candidate.',
      'Apply the acceptance margins when comparing against the baselines, then pass the accepted choice forward.',
    ],
  },
  'teacher/commit': {
    summary:
      'Commit records which columns and shell-controller settings the live trainer will use.',
    receives: 'The accepted support and shell-controller settings',
    sends: 'The training support for the next updates',
    steps: [
      'Record the accepted nonshared column set and its shell-controller settings.',
      'Apply that support during training. A later one-swap audit can revise it.',
    ],
  },
  'base-logits': ({ node }) => {
    const size = setting(node, 'divisor')
    return {
      summary:
        'The base path combines the class scores from all supported columns into one starting prediction.',
      receives: 'Each column’s masked class scores, called logits',
      sends: 'The averaged class scores to Combine class scores',
      steps: [
        'Sum the gated column logits element by element, so each class gets its own sum.',
        'Divide by the configured support size to get the base logits.',
      ],
      example:
        size === undefined
          ? undefined
          : [
              'For one class, add the supported columns’ scores and divide by ',
              dimensionMath(size),
              '.',
            ],
    }
  },
  query: {
    summary:
      'The composer can use a context vector to help decide which column features are relevant to the current task.',
    receives: 'The context supplied to the model, when available',
    sends: 'A query vector to composer attention',
    steps: [
      'Represent any supplied task context as a feature vector.',
      'Use the query alongside masked column features and saved certificates to score the columns.',
    ],
    example: [
      dimensionMath('D_ctx'),
      ' is the width of the context vector. A model without task context can supply a zero query.',
    ],
  },
  attention: ({ node }) => {
    const size = setting(node, 'topK')
    return {
      summary:
        'Composer attention decides how strongly each eligible column’s feature vector should influence the correction.',
      receives:
        'Masked features, saved certificate fields, and the context query',
      sends: 'One attention weight per column to the correction',
      steps: [
        'Use saved certificate fields to form an initial preference over the eligible columns.',
        'Combine that preference with scores from the current input features.',
        'Select up to k eligible indices by score and normalize their scores into attention weights. Ties respect this limit.',
      ],
      example:
        size === undefined
          ? undefined
          : [
              'This configuration uses a top-',
              dimensionMath(size),
              ' limit even when scores tie. The base readout still uses every supported column.',
            ],
    }
  },
  composer: {
    summary:
      'The composer builds a second set of class scores that can adjust the base prediction. It emphasizes the column features most relevant to the current sample.',
    receives: 'Masked column features and their composer attention weights',
    sends: 'Correction logits to Combine class scores',
    steps: [
      'The support mask controls participation. Inside each shell, precision gates scale individual neuron activations. Composer attention then selects up to k eligible columns for the correction, including when scores tie.',
      'Multiply each column’s feature vector by its attention weight.',
      'Sum the weighted vectors, then project the result into one correction score per class.',
      'Send those scores to the add step, where the correction is scaled before it joins the base logits.',
    ],
    example:
      'A column can contribute its class scores to the base prediction through its class-score gate even when its feature vector receives zero composer weight.',
  },
  'combined-logits': ({ node }) => {
    const scale = setting(node, 'correctionScale')
    return {
      summary:
        'This step adjusts the base prediction using the composer’s correction, class by class.',
      receives: 'Base logits and composer correction logits',
      sends: 'Combined scores to the final softmax',
      steps: [
        'Scale the composer’s correction.',
        'Add each scaled correction score to the base score for the same class.',
      ],
      example:
        scale === undefined
          ? undefined
          : [
              'For each class, compute ',
              {
                tex: `\\mathrm{base} + ${dimensionMath(scale).tex} \\times \\mathrm{correction}`,
                text: `base + ${scale} × correction`,
              },
              '.',
            ],
    }
  },
  output: {
    summary:
      'Softmax turns the combined class scores into a distribution over the output classes.',
    receives: 'One combined score per class',
    sends: 'One probability per class',
    steps: [
      'Convert the relative class scores to nonnegative probabilities whose sum is 1.',
      'Read the highest-probability outcome as the predicted class.',
    ],
  },
  'active-features': {
    summary:
      'The mean feature vector gives both auxiliary heads the same summary of what the supported columns found.',
    receives: 'Masked feature vectors from the bank',
    sends: 'One pooled feature vector to both auxiliary heads',
    steps: [
      'Sum the gated feature vectors and divide by the configured support size.',
      'Feed the result in parallel to the mid and global hierarchy heads during training.',
    ],
  },
  'hier-mid': {
    summary:
      'The mid head trains several class predictions from the same pooled features, using targets attached to different parts or scales of the input.',
    receives: 'The shared mean feature vector',
    sends: 'Class distributions for the mid-level auxiliary training losses',
    steps: [
      'Predict a distribution over all classes for each auxiliary prediction.',
      'Construct the training targets from regional evidence when the task defines it. Every prediction reads the shared pooled vector.',
    ],
  },
  'hier-global': {
    summary:
      'The global head encourages the average supported features to predict the sample’s class.',
    receives: 'The same mean feature vector used by the mid head',
    sends: 'A global class distribution for auxiliary training losses',
    steps: [
      'Project the pooled feature vector into a class distribution.',
      'Train against the global class target and compare with the mean of the mid head’s predictions.',
    ],
  },
}

const column: Record<string, Entry> = {
  column: {
    summary:
      'A column is a complete learner inside the bank. It builds features from input tokens, refines them using messages from other columns, and produces its own class scores.',
    receives: 'Gated input tokens and final-K messages from other columns',
    sends: 'Gated features, logits, and certificate fields',
    steps: [
      'B turns the token into shell features. K₁ then K₂ transform those features further.',
      'L reads the sum of the other columns’ final K outputs and adds this column’s local B and K outputs.',
      'The feature pool reads B, K₁, K₂, and L together. Separate gates control its features, local logits, and certificate fields.',
    ],
  },
  'token-gate': {
    summary:
      'The token gate decides whether the input token values enter this column.',
    receives: 'The input tokens and this column’s support bit',
    sends: 'The gated token to B',
    steps: [
      'Multiply the token by the column’s support bit. A supported column sees the token as it arrived.',
      'An outside-support column sees zeros at B’s input. Its K output can still contribute an input-independent offset through lateral connections.',
    ],
    example:
      'With a support bit of 0, every value of the incoming token becomes 0.',
  },
  b: ({ node }) => ({
    summary:
      'B is the bridge into the column. It turns the gated input tokens into the feature channels that the later stages work with.',
    receives: 'The gated input tokens',
    sends: 'Its shell features to K₁, L’s local skip, and the feature pool',
    steps: [
      'Send the same token to the kernel and the three tiers in parallel.',
      'Each shell projects the token, applies tanh, then scales each channel by its own precision gate.',
      'Join the four shell outputs end to end to form B’s output.',
    ],
    example: [
      'The shell output widths are ',
      ...microcolumnShells(node).flatMap(({ width, dimension }, i) => [
        ...(i ? [', '] : []),
        dimensionMath(dimension ?? width),
      ]),
      '. Concatenation keeps those channels in order in a single vector.',
    ],
  }),
  k1: {
    summary:
      'K₁ is the first kernel stage. It reads the features B produced and learns a new mix of them for the next stage.',
    receives: 'B’s combined shell features',
    sends: 'New shell features to K₂, L’s local skip, and the feature pool',
    steps: [
      'Give each shell its own projection of the complete B feature vector.',
      'Apply tanh and the channel-wise precision gate, then concatenate the shell outputs.',
      'The illustrated feedforward pass starts each shell’s latent state at zero, so its recurrent contribution is zero. Predictive coding can update this state during settling within the same sample.',
    ],
  },
  k2: {
    summary:
      'K₂ is the final kernel stage in this column. Its full feature vector is the message other columns can use for lateral refinement.',
    receives: 'K₁’s combined shell features',
    sends:
      'Features to other columns’ lateral sums, plus the local skip and feature pool',
    steps: [
      'Run four shell projections and join the resulting features into one vector.',
      'Send the whole vector to the other columns. Inside this column the same vector also reaches L through a local skip.',
      'K₁ and K₂ are successive stages. K₂ starts each sample with zero latent state. During predictive-coding settling each shell can feed back its own state through a separate recurrent matrix.',
    ],
  },
  'lateral-sum': ({ node }) => ({
    summary:
      'The lateral sum gathers what the other columns found into one vector that this column’s L stage can use.',
    receives: 'The final K₂ features of the other physical columns',
    sends: 'One summed feature vector to L’s shell projections',
    steps: [
      'Align the incoming vectors by token position and feature channel.',
      'Add corresponding values from the other columns. This column’s own final K goes into L separately as a local skip.',
      'Outside-support sources can still contribute input-independent offsets.',
    ],
    example: `This sum has ${node.inputs.length} incoming K₂ sources. It combines one corresponding channel from each source into one channel of the sum.`,
  }),
  l: ({ node, nodes }) => ({
    summary:
      'L combines what this column has already computed with a summary of what the other columns found. It transforms that shared summary, then adds this column’s own B, K₁, and K₂ outputs back in.',
    receives: 'The other columns’ K₂ sum and the local B, K₁, and K₂ outputs',
    sends: 'Refined features to the feature pool',
    steps: [
      'Start with the one summed vector from the other columns, which can include offsets from outside the support.',
      'Project that sum through the four parallel shells, then concatenate their outputs.',
      'Add the three local skips directly to the concatenated vector. Adding them here preserves their contribution outside the lateral projection.',
    ],
    example: `For one token, L receives one vector formed by summing ${nodes.get(node.inputs[0])?.inputs.length ?? 'the other'} K₂ outputs. At the end, each output channel is the projected channel plus the matching local B, K₁, and K₂ channels.`,
  }),
  pool: ({ node }) => {
    const width = node.outputShape.at(-1)
    return {
      summary:
        'The feature pool turns the outputs of the whole column into one feature vector for the sample.',
      receives: 'The local B, K₁, K₂, and L features',
      sends: 'One pooled vector to the feature gate and local classifier',
      steps: [
        'Flatten each incoming microcolumn output and project it with its own learned weights.',
        'Sum those projections, add the pool’s bias, then apply tanh.',
      ],
      example:
        width === undefined
          ? undefined
          : ['The result has ', dimensionMath(width), ' features per sample.'],
    }
  },
  'feature-gate': {
    summary:
      'The feature gate controls whether this column can contribute features to the composer and auxiliary heads.',
    receives: 'The pooled feature vector and this column’s support bit',
    sends: 'Masked features to the composer and the auxiliary feature mean',
    steps: [
      'Multiply the feature vector by the support bit.',
      'Pass the features through when the bit is 1. Supply zeros when it is 0.',
    ],
  },
  logits: {
    summary:
      'The column classifier turns pooled features into one local score per output class.',
    receives: 'The pooled feature vector',
    sends: 'Local class scores to the class-score gate',
    steps: [
      'Use a learned linear projection and bias to turn features into raw class scores, called logits.',
      'Send the scores to the class-score gate, which decides whether they reach the bank’s base readout.',
    ],
  },
  'logit-gate': {
    summary:
      'The class-score gate controls whether this column’s class scores count toward the base prediction.',
    receives: 'Local class scores and this column’s support bit',
    sends: 'Masked scores to the base readout',
    steps: [
      'Multiply every local class score by the support bit.',
      'The base readout receives the original scores when the bit is 1, and zeros when it is 0.',
    ],
  },
  certificate: {
    summary:
      'A certificate is a saved summary of a column’s internal state. It gives the composer and training teacher evidence about the column.',
    receives:
      'Observations of shell activity, precision gates, and occupancy during training',
    sends:
      'Saved fields to the certificate gate and reuse evidence to the teacher',
    steps: [
      'Summarize shell observations into compact fields that describe the column.',
      'Refresh the certificate during training. The illustrated inference pass reads the saved summary.',
    ],
  },
  'certificate-gate': ({ node }) => {
    const count = Array.isArray(node.params.fields)
      ? node.params.fields.length
      : undefined
    return {
      summary:
        'The certificate gate gives composer attention the documented subset of this column’s saved summary.',
      receives: 'The saved certificate and this column’s support bit',
      sends: 'Masked certificate fields to composer attention',
      steps: [
        'Select the fields the composer uses to form its initial preference over columns.',
        'Multiply the selected fields by the support bit before sending them to attention.',
      ],
      example:
        count === undefined
          ? undefined
          : `The composer reads ${count} fields per column in this profile.`,
    }
  },
}

export function explainComponent(
  graph: Graph,
  node: GraphNode,
  owner?: ColumnEntry,
): Explanation {
  const nodes = new Map(graph.nodes.map((entry) => [entry.id, entry]))
  if (hasColumnArchitecture(graph)) {
    const prefix = owner ? `${owner.id}/` : undefined
    const key =
      owner?.id === node.id
        ? 'column'
        : prefix && node.id.startsWith(prefix)
          ? node.id.slice(prefix.length)
          : undefined
    const entry =
      key && Object.hasOwn(column, key)
        ? column[key]
        : Object.hasOwn(network, node.id)
          ? network[node.id]
          : undefined
    if (entry)
      return typeof entry === 'function' ? entry({ graph, node, nodes }) : entry
  }

  const inputs = node.inputs.flatMap((id) => {
    const source = nodes.get(id)
    return source ? [source.label] : []
  })
  const outputs = graph.nodes.filter((candidate) =>
    candidate.inputs.includes(node.id),
  )
  return {
    summary: node.description,
    receives:
      inputs.length > 0
        ? shortList(inputs)
        : node.type === 'input'
          ? 'An input supplied to the graph'
          : 'No direct graph inputs',
    sends:
      outputs.length > 0
        ? shortList(outputs.map(({ label }) => label))
        : node.type === 'output'
          ? 'The graph output'
          : 'No direct downstream operations',
  }
}

function shortList(labels: readonly string[]) {
  const shown = labels.slice(0, 3).join(', ')
  return labels.length > 3 ? `${shown} and ${labels.length - 3} more` : shown
}

export function describeExampleSupport(
  graph: Graph,
  supportId: string | null,
  columnId?: string,
) {
  const bank = graph.columnBank
  const example =
    bank?.supports.find(({ id }) => id === supportId) ??
    bank?.supports.find(({ id }) => id === bank.defaultSupportId)
  if (!bank || !example) return undefined
  const active = activeColumns(graph, example.id)
  const names = new Map(graph.nodes.map(({ id, label }) => [id, label]))
  const membership = columnId === undefined ? undefined : active.has(columnId)
  return {
    label: example.label,
    columns: bank.columns
      .filter(({ id }) => active.has(id))
      .map(({ id }) => names.get(id) ?? id),
    membership,
  }
}

const shellRoles: Record<ShellId, string> = {
  kernel:
    'The center is designed to hold reusable features. It can learn and exchange neurons with tier 1 under the shell-edit policy, while the center is protected from pruning and inhibition.',
  tier1:
    'The inner tier is designed to hold reusable features. Same-tier inhibition can adjust the precision gates of its channels.',
  tier2:
    'The middle tier is intended for intermediate features. Its neurons are eligible for conditional pruning during training.',
  tier3:
    'The outer tier is designed to absorb more task-specific changes. Its neurons are eligible for conditional pruning during training.',
}

export function describeShell(
  shell: Shell,
  channel: number | null,
  includeRoles: boolean,
  kind: MicrocolumnKind,
) {
  const slot =
    channel !== null &&
    Number.isInteger(channel) &&
    channel >= shell.start &&
    channel < shell.end
      ? channel - shell.start
      : undefined
  return {
    channels: shell.dimension
      ? [
          dimensionMath(shell.dimension),
          ' neurons. The markers show representative neurons.',
        ]
      : `Channels ${shell.start}–${shell.end - 1} (zero-based)`,
    summary: includeRoles
      ? shellRoles[shell.id]
      : 'This shell is one group of output channels. Its channels join the other shells’ outputs in order.',
    precision:
      kind === 'lateral'
        ? 'Each channel learns weights and a bias for the lateral input. The sigmoid of its log precision scales that activation before the local skips are added.'
        : 'Each channel learns weights that combine incoming features and a bias of its own. The sigmoid of its log precision gives a scale between 0 and 1 for its activation.',
    neuron:
      slot === undefined || channel === null
        ? undefined
        : shell.dimension
          ? `${neuronLabel(shell, channel)} illustrates one output of ${shell.label.toLowerCase()}. Each neuron contributes one scalar activation per input token.`
          : `Neuron ${slot} in ${shell.label.toLowerCase()} is channel ${channel} in the combined vector. It produces one scalar activation per input token.`,
  }
}
