import {
  lateralBreakdown,
  type Inference,
  type PhaseId,
} from '../data/inference.ts'
import { rolloutWinner } from '../data/training/teacher.ts'
import type { ShellId } from '../model/microcolumn.ts'
import type { CueDefinition, StopDefinition } from './chapters.ts'

type Context = {
  columnId: string
  columnLabel: string
  columnCount: number
  neuron: number
  poolInputId: string
  inference: Inference
}

type Scene = Omit<CueDefinition, 'label' | 'source'>

function targets({ columnId, neuron, poolInputId }: Context) {
  const node = (suffix: string) => `${columnId}/${suffix}`
  const network = (
    selectedNodeId: string,
    nodeIds?: string[],
    inspector = false,
  ): Scene => ({
    view: { kind: 'network' },
    selectedNodeId,
    focus: nodeIds ? { kind: 'frame-nodes', nodeIds } : { kind: 'frame' },
    inspector,
  })
  const column = (
    selectedNodeId: string,
    extra: Partial<Scene> = {},
  ): Scene => ({
    view: { kind: 'column', columnId },
    selectedNodeId,
    focus: { kind: 'node', nodeId: selectedNodeId },
    ...extra,
  })
  const cutaway = (
    suffix: 'k2' | 'l',
    shell: ShellId,
    detail: 'anatomy' | 'computation',
    channel: number | null = null,
  ) =>
    column(node(suffix), {
      microcolumn: { nodeId: node(suffix), shell, detail, channel },
    })
  const neuronWeights: Scene = {
    ...cutaway('k2', 'kernel', 'computation', neuron),
    weights: { kind: 'neuron', nodeId: node('k2') },
  }
  const pool: Scene = column(node('pool'), {
    focus: {
      kind: 'frame-nodes',
      nodeIds: [node('b'), node('k1'), node('k2'), node('l'), node('pool')],
    },
    weights: { kind: 'pool', nodeId: node('pool'), inputId: poolInputId },
  })
  return { network, column, cutaway, node, neuronWeights, pool }
}

const inf = (
  label: string,
  scene: Scene,
  first: PhaseId,
  last?: PhaseId,
): CueDefinition => ({
  ...scene,
  label,
  source: { kind: 'inference', first, last },
})
const main = (
  label: string,
  scene: Scene,
  first: string,
  last?: string,
): CueDefinition => ({
  ...scene,
  label,
  source: { kind: 'training', first, last },
})
const detail = (
  label: string,
  scene: Scene,
  anchor: string,
  id: string,
  first?: string,
  last?: string,
): CueDefinition => ({
  ...scene,
  label,
  source: { kind: 'detail', anchor, id, first, last },
})

export function inferenceStops(context: Context): StopDefinition[] {
  const { columnId, columnLabel, columnCount, inference } = context
  const { network, column, cutaway, node, neuronWeights, pool } =
    targets(context)
  const routing = ['image', 'router-image', 'tokens', 'router', 'support-mask']
  return [
    {
      id: 'bank',
      chapter: 'support',
      title: 'Meet the bank',
      caption: `HiBaCaML has a bank of ${columnCount} physical columns. A support is the set that participates for an input. We’ll follow ${columnLabel} from the bank down to one neuron.`,
      watch:
        'Find the shared columns first, then the adaptive and reserve groups.',
      details:
        'Shared columns participate across supports. Adaptive columns provide candidates for different tasks, and the training teacher can recruit a reserve column when its search calls for one. All three roles use the same column structure.',
      cues: [inf('Bank overview', network('bank'), 'image')],
    },
    {
      id: 'input-paths',
      chapter: 'support',
      title: 'Two paths from one input',
      caption:
        'The token path prepares the features the columns will process. In parallel, the Router encodes the input for comparison with saved prototypes and returns a choice of columns.',
      watch:
        'Follow the tokens toward the bank and the Router decision toward the support mask.',
      details:
        'The Router’s encoding is used to measure similarity. The model’s token features carry the information the B microcolumns transform. The resulting mask connects the routing decision to the token path.',
      cues: [
        inf('Token and Router paths', network('router', routing), 'route'),
      ],
    },
    {
      id: 'route-compare',
      chapter: 'support',
      title: 'Compare saved supports',
      caption:
        'A centroid is a representative point fitted from earlier inputs. The Router finds the closest centroid within each saved support, then compares the best distances to choose one support.',
      watch:
        'Compare the sample’s dashed line to each support’s closest adjusted centroid.',
      details:
        'The illustrative plot allows one bounded shift in the routing space before calculating squared distance. The margin describes the gap between the best and second-best support scores relative to the second score. A small margin means the two scores are close.',
      cues: [
        inf(
          'Nearest-centroid comparison',
          network('router', routing, true),
          'route',
        ),
      ],
    },
    {
      id: 'mask',
      chapter: 'support',
      title: 'Apply the support',
      caption:
        'The mask combines the selected nonshared columns with the always-active shared columns. Each entry controls the corresponding column’s input and readout gates.',
      watch: `Trace the mask to the token gate and readout gates in ${columnLabel}.`,
      details:
        'A zero mask entry zeroes the incoming tokens and the direct feature, class-score, and certificate readouts for that column. The lateral dependencies remain present and will be inspected separately.',
      cues: [
        inf('Support mask', network('support-mask'), 'mask'),
        inf(
          'Follow the gates',
          column(node('token-gate'), {
            focus: {
              kind: 'frame-nodes',
              nodeIds: [
                node('token-gate'),
                node('feature-gate'),
                node('logit-gate'),
                node('certificate-gate'),
              ],
            },
          }),
          'mask',
        ),
      ],
    },
    {
      id: 'column-path',
      chapter: 'column',
      title: 'Inside one column',
      caption: `Inside ${columnLabel}, B maps gated tokens into the column’s feature space. K₁ and K₂ process those features in succession, and the final K stage supplies messages to the rest of the bank.`,
      watch: 'Follow one signal from B through both K stages.',
      details:
        'B is the bridge from the token representation into the shell representation. K₁ reads B, and K₂ reads K₁. K₁ and K₂ describe depth. Each stage also has a separate recurrent matrix for each shell, used during predictive-coding settling within a sample.',
      cues: [
        inf(
          'B through K₂',
          column(columnId, { focus: { kind: 'frame' } }),
          'bridge',
          'kernel2',
        ),
      ],
    },
    {
      id: 'shells',
      chapter: 'column',
      title: 'Four shells in parallel',
      caption:
        'The rings show the kernel and three tiers. In Computation view, the same input reaches all four shells together. Each shell produces a feature slice, and the four slices join into the stage output.',
      watch:
        'Switch from Anatomy to Computation and watch the four branches light together.',
      details: [
        'The inner shells are intended to hold more reusable features, and the outer tiers have room for more task-specific features. A learned precision gate scales each activated feature. For log precision ',
        { text: 'ρ', tex: '\\rho' },
        ', the gate is ',
        { text: 'q = sigmoid(ρ)', tex: 'q=\\operatorname{sigmoid}(\\rho)' },
        '.',
      ],
      cues: [
        inf('Anatomy', cutaway('k2', 'kernel', 'anatomy'), 'kernel2'),
        inf('Computation', cutaway('k2', 'kernel', 'computation'), 'kernel2'),
      ],
    },
    {
      id: 'neuron',
      chapter: 'column',
      title: 'Follow one neuron',
      caption:
        'A neuron produces one feature value per token. Its incoming weights mix the input features, its bias shifts the result, and a learned gate scales the activated output.',
      watch:
        'Pick an incoming weight, then open Recurrent to inspect this shell’s feedback weights.',
      details: [
        'Each sample starts with zero K latent state. The recurrent term is zero in this feedforward pass. During predictive-coding settling, a shell can read its own updated state. The output is ',
        { text: 'q × tanh(a)', tex: 'q\\,\\tanh(a)' },
        ', where ',
        { text: 'a', tex: 'a' },
        ' combines the incoming contribution, the recurrent contribution, and the bias. The panel samples representative connections.',
      ],
      cues: [inf('K₂ kernel neuron', neuronWeights, 'kernel2')],
    },
    {
      id: 'lateral',
      chapter: 'column',
      title: 'Across the bank',
      caption: `The other columns send their final K outputs into ${columnLabel}’s lateral sum. This example has ${lateralBreakdown(inference, columnId)}.`,
      watch:
        'Compare the input-driven signals with the quieter paths for possible offsets.',
      details:
        'Outside-support sources receive zero tokens. Learned biases can still give them an input-independent lateral output. Their direct readouts are masked, while their lateral edges still reach the receiving column.',
      cues: [inf('Lateral messages', network(columnId), 'lateral')],
    },
    {
      id: 'refine',
      chapter: 'column',
      title: 'Refine in L',
      caption:
        'L learns a projection of the summed lateral messages. It transforms the sum and then adds local skip contributions from B, K₁, and K₂.',
      watch:
        'Follow the other-column sum into L before the three local skips join.',
      details:
        'Corresponding token positions are summed across the other columns before projection. L’s precision gate acts on the transformed lateral branch. The local skips join afterward, so L’s final output has no second tanh or precision gate on the total.',
      cues: [
        inf(
          'Lateral projection and local skips',
          {
            ...cutaway('l', 'kernel', 'computation'),
            focus: {
              kind: 'frame-nodes',
              nodeIds: [node('lateral-sum'), node('l'), node('k2')],
            },
          },
          'refine',
        ),
      ],
    },
    {
      id: 'pool',
      chapter: 'column',
      title: 'Pool four sources',
      caption:
        'The Feature pool flattens each B, K₁, K₂, and L output across tokens and channels. It projects each source separately, sums the contributions with one shared bias, and applies tanh.',
      watch:
        'Trace the selected K₂ matrix cell from a token and shell channel to a pooled feature.',
      details: [
        'Each matrix has shape ',
        {
          text: '(T × D_col) × D_feat',
          tex: '(T\\times D_{\\mathrm{col}})\\times D_{\\mathrm{feat}}',
        },
        '. The four thumbnail matrices sample the actual axes of the schematic. The selected source’s dependency is highlighted in both architecture views.',
      ],
      cues: [inf('Dense K₂ projection', pool, 'pool')],
    },
    {
      id: 'certificate',
      chapter: 'column',
      title: 'Read a certificate',
      caption:
        'A certificate summarizes observations of the column’s shells, including occupancy, precision, and signals related to reuse. It gives the teacher and composer a compact view of the column’s state.',
      watch:
        'Find the saved certificate and its gated connection to the composer.',
      details:
        'The teacher can use stored certificate evidence while ranking candidate supports. The composer reads a masked certificate summary when computing its feature weights. Training refreshes the summary from internal observations.',
      cues: [
        inf(
          'Saved shell summary',
          column(node('certificate'), { inspector: true }),
          'readout',
        ),
        inf(
          'Composer reads the summary',
          network('composer', ['bank', 'composer', 'base-logits'], true),
          'readout',
        ),
      ],
    },
    {
      id: 'output',
      chapter: 'column',
      title: 'Make a prediction',
      caption:
        'The base readout averages the selected columns’ class scores. The composer weights their pooled features to predict a correction. Add the scaled correction to the base scores, then apply softmax to obtain probabilities.',
      watch:
        'Follow both readout paths until they meet at the combined logits.',
      details:
        'The support mask selects participating columns, and precision gates scale individual neuron activations. Composer attention uses at most k eligible columns, even with tied scores. A supported column with zero attention still contributes to the base readout.',
      cues: [
        inf(
          'Base readout and correction',
          network('combined-logits', [
            'base-logits',
            'composer',
            'combined-logits',
            'output',
          ]),
          'readout',
          'output',
        ),
      ],
    },
  ]
}

export function trainingStops(
  context: Context,
  centroidStepCount: number,
): StopDefinition[] {
  const { network, column, cutaway, node, neuronWeights, pool } =
    targets(context)
  const teacher = (suffix: string) =>
    network(`teacher/${suffix}`, [`teacher/${suffix}`], true)
  const router = (id: string) =>
    network(
      id,
      ['router', 'saved-supports', 'prototype-bank', 'support-mask'],
      true,
    )
  const k2 = (shell: ShellId): Scene => ({
    ...cutaway('k2', shell, 'anatomy'),
    inspector: true,
  })
  const trial = rolloutWinner.id
  return [
    {
      id: 'audit',
      chapter: 'teacher',
      title: 'Build the audit bundle',
      caption:
        'The teacher prepares fit batches for the trial and validation evidence for the decision. It checks the incoming task, the weakest earlier task by validation accuracy, and a mixture of earlier tasks.',
      watch:
        'In the Inspector, match each batch group to either trial fitting or validation.',
      details:
        'The current-task evidence measures fit to the incoming task. Worst-old and mixed-old evidence measure different aspects of retention, using earlier tasks under their saved supports. Every rollout starts with the same ordered fit batches.',
      cues: [main('Fit and validation evidence', teacher('audit'), 'audit')],
    },
    {
      id: 'screen',
      chapter: 'teacher',
      title: 'Screen candidates and recruit a reserve',
      caption:
        'The teacher scores candidate supports on the parent checkpoint and uses certificate evidence to refine the ranking. In this example, saturation and weak confidence also open a reserve branch.',
      watch:
        'See the reserve candidate appear alongside adaptive candidates before shortlisting.',
      details:
        'The parent holds the same parameters for every static candidate, so its old-task loss terms are common across those candidates. Trial writes can change those terms and make retention scores differ after the rollouts.',
      cues: [
        main(
          'Screening and reserve recruitment',
          teacher('screen'),
          'screen',
          'reserve',
        ),
      ],
    },
    {
      id: 'shortlist',
      chapter: 'teacher',
      title: 'Choose what to try',
      caption:
        'Every row of the shortlist is a candidate support. Each setting changes how readily the shell controller prunes, promotes, or proposes demotion. Together, a support and a setting define one rollout choice.',
      watch: 'Read one support and one shell setting from the rollout matrix.',
      details: [
        'The shell settings are written ',
        { text: 'φ', tex: '\\phi' },
        '. They cover outer and middle pruning thresholds, the inward-promotion margin, and the specificity threshold for proposing an outward exchange. The small matrix makes the illustrated search easy to compare.',
      ],
      cues: [
        main('Shortlist and shell settings', teacher('shortlist'), 'shortlist'),
      ],
    },
    {
      id: 'trial',
      chapter: 'teacher',
      title: 'Run one rollout',
      caption:
        'The teacher tests how each support learns on a disposable copy. Settings for the same support share the first optimizer update. They can diverge when the shell editor runs afterward.',
      watch:
        'Compare the Trial copy label with the live support status as trial writes appear.',
      details:
        'The first update depends on the candidate support, parent checkpoint and fit batch. Shell settings first enter at the edit. A different promotion margin can change which features move inward, affecting later updates and validation on new and earlier tasks. Trial weights stay on the copy.',
      cues: [
        detail(
          'Fork, train, edit, and score',
          teacher('rollout'),
          'rollout',
          trial,
        ),
      ],
    },
    {
      id: 'scores',
      chapter: 'teacher',
      title: 'Read the rollout scores',
      caption:
        'The teacher compares post-rollout fit and retention with switching cost, shell regularization, and a penalty for moving the shell settings away from baseline.',
      watch:
        'Read the separate contributions to the provisional winner’s objective in the Inspector.',
      details:
        'Two score rows can reuse one trajectory if their settings drive the same trial computations. For example, the illustrative baseline and demotion-threshold options keep separate setting penalties while sharing the same trajectory. Every setting for one support starts with the same first update. The demotion threshold only affects separate audits.',
      cues: [
        detail(
          'Post-rollout validation',
          teacher('rollout'),
          'winner',
          trial,
          `${trial}:score`,
        ),
      ],
    },
    {
      id: 'commit',
      chapter: 'teacher',
      title: 'Recheck and commit',
      caption:
        'The teacher returns to the parent checkpoint to compare the provisional winner with a local neighbor and a saved proposal. It installs the chosen support and shell settings for live learning.',
      watch: 'The committed support appears only after the parent comparison.',
      details:
        'A proposal must clear its improvement margin to replace the provisional choice. Commitment installs the control settings on the parent. Live weight updates then start from the parent checkpoint.',
      cues: [
        main('Compare on the parent', teacher('reselect'), 'reselect'),
        main('Commit to the live trainer', teacher('commit'), 'commit'),
      ],
    },
    {
      id: 'backprop',
      chapter: 'training',
      title: 'From prediction to gradient',
      caption:
        'The teacher’s committed mask guides the batch. The mid and global heads read the same mean feature vector in parallel. Their losses and the main prediction loss send gradients back through the graph.',
      watch:
        'Follow the forward signals toward the prediction and the dashed gradients back through the graph.',
      details:
        'The objective combines task loss, mid-level and global losses, their agreement penalty, and composer regularization. Agreement compares the mean mid-level prediction with the global distribution. Both heads learn during the optimizer step.',
      cues: [
        main(
          'Forward pass, losses, and gradients',
          network('output'),
          'epoch-1:forward',
          'epoch-1:gradient',
        ),
      ],
    },
    {
      id: 'write-policy',
      chapter: 'training',
      title: 'From gradient to permitted write',
      caption:
        'Gradient masking and precision resistance shape what enters AdamW. AdamW proposes a change, the final mask filters that proposal, and the remaining updates are applied.',
      watch:
        'Look for the optimizer proposal first and amber writes only when an update is applied.',
      details:
        'A higher learned shell precision can attenuate the gradient entering the optimizer. The proposed displacement also includes optimizer moments and weight decay, so masking gradients alone would still allow some movement. The final mask protects outside-support columns from those writes.',
      cues: [
        main(
          'Mask, propose, and apply',
          network('support-mask', undefined, true),
          'epoch-1:mask',
          'epoch-1:write',
        ),
      ],
    },
    {
      id: 'neuron-write',
      chapter: 'training',
      title: 'Inspect one neuron before and after',
      caption:
        'Return to the K₂ kernel neuron with training state visible. Compare the same incoming coefficient at the optimizer proposal and the applied update, alongside its bias, log precision, and gate.',
      watch:
        'Keep a coefficient selected and read the Before, After, and Change columns.',
      details:
        'A proposed update leaves the displayed parameter unchanged. The applied write changes the allowed parameters, and the precision gate follows the stored log precision. The values are representative samples from the illustrative replay.',
      cues: [
        main(
          'Proposal to applied write',
          neuronWeights,
          'epoch-1:adam',
          'epoch-1:write',
        ),
      ],
    },
    {
      id: 'pool-write',
      chapter: 'training',
      title: 'Inspect a pool projection before and after',
      caption:
        'Replay the same update at the Feature pool. The projection weights belong to the pool, and its four matrices receive their permitted updates at the applied-write event.',
      watch:
        'Compare one pinned K₂ coefficient when the optimizer proposes a change and when it applies the update.',
      details:
        'Each matrix thumbnail reports whether the selected event changes that projection. Choosing Change uses a common signed scale across all four matrices. A trainer that holds this column fixed leaves those projection coefficients unchanged.',
      cues: [
        main(
          'Proposal to applied write',
          pool,
          'epoch-1:adam',
          'epoch-1:write',
        ),
      ],
    },
    {
      id: 'inhibit-prune',
      chapter: 'training',
      title: 'Inhibit and prune',
      caption:
        'Inhibition lowers the gate of a redundant neuron. Outside-in pruning acts on a weak outer-tier neuron by zeroing its incoming weights and bias and reducing its gate.',
      watch: 'Compare the affected fields in the Inhibition and Pruning clips.',
      details:
        'In this replay, inhibition changes log precision and therefore the sigmoid gate. Pruning additionally clears the incoming weights and bias. The neuron’s slot and tensor dimensions remain, so later training can reuse that capacity.',
      cues: [
        detail('Inhibition', k2('tier1'), 'inhibit', 'inhibit'),
        detail('Pruning', k2('tier3'), 'prune', 'prune'),
      ],
    },
    {
      id: 'promote',
      chapter: 'training',
      title: 'Promote a neuron inward',
      caption:
        'When the outer neuron clears the promotion margin, the illustrated edit exchanges selected feedforward parameter slices with an inner slot. The feature reaching the pool can now be different.',
      watch:
        'Compare the tier-2 and tier-1 partners, then follow the result to the pool.',
      details:
        'This slot exchange moves incoming weight columns, biases, and log precisions. The K recurrent weights, optimizer moments, and downstream pool projections keep their positions in this replay. The pool’s coefficients report no change at the exchange.',
      cues: [
        detail('Compare the two shells', k2('tier2'), 'promote', 'promote'),
        main('Follow to Feature pool', pool, 'promote'),
      ],
    },
    {
      id: 'support-swap',
      chapter: 'training',
      title: 'Audit a change to the support',
      caption:
        'The teacher tests replacing Column 09 with Column 12. After the penalized gain clears the margin, the new support drives the next epoch’s forward pass and eligibility for later writes.',
      watch:
        'Follow the replayed commitment from 04 · 09 · 17 to 04 · 12 · 17, then see Column 12 receive tokens.',
      details:
        'The proposed support keeps 04 and 17 while replacing 09 with 12. Commitment changes eligibility immediately. The weights of 09 and 12 stay fixed at the swap. The next applied update can change 12 while 09 is held fixed.',
      cues: [
        detail(
          'Audit and commit the swap',
          network('bank', undefined, true),
          'swap-preview',
          'support-audit',
        ),
        main('Next forward pass', network('col-12'), 'epoch-3'),
      ],
    },
    {
      id: 'demote',
      chapter: 'training',
      title: 'Audit an outward exchange and refresh the certificate',
      caption:
        'Specificity qualifies a neuron for an outward trial. The teacher scores eligible exchanges on separate copies. Only the best gain strictly above the acceptance margin is installed before the certificate refresh.',
      watch:
        'Compare the rejected and accepted gains with the margin, then check the certificate revision.',
      details:
        'Subtract the candidate’s boundary objective and shell penalty from the same total at baseline. A gain equal to the margin leaves the live trainer unchanged. The winning pair exchanges incoming weights, biases and log precisions. Recurrent matrices and pool projections keep their positions.',
      cues: [
        detail(
          'Outward exchange audit',
          k2('kernel'),
          'demote-test',
          'demotion-audit',
        ),
        main(
          'Refresh certificate',
          column(node('certificate'), { inspector: true }),
          'cert-3',
        ),
      ],
    },
    {
      id: 'freeze',
      chapter: 'router',
      title: 'Freeze the final support',
      caption:
        'The teacher finishes the run by saving its final nonshared support with the checkpoint. This support becomes the key for the Router’s new prototype entry.',
      watch:
        'Read the final support and its checkpoint together in the Inspector.',
      details:
        'The final support reflects the changes accepted during training. The catalogue stores distinct nonshared tuples, which the always-active shared columns complete at inference.',
      cues: [
        main(
          'Final support and checkpoint',
          router('saved-supports'),
          'freeze',
        ),
      ],
    },
    {
      id: 'encode',
      chapter: 'router',
      title: 'Gather and encode fit inputs',
      caption:
        'The Router gathers fit inputs and encodes them into routing-space vectors. In the example plot, each point represents one of these vectors.',
      watch: 'Look for the input points that will be grouped around centroids.',
      details:
        'The fit inputs represent what the saved support was trained to handle. The Router encoding defines the coordinates in which similarity is measured. The teacher’s validation batches serve the separate job of evaluating candidate changes.',
      cues: [main('Encoded fit samples', router('router-image'), 'encode')],
    },
    {
      id: 'fit',
      chapter: 'router',
      title: 'Fit and save centroids',
      caption:
        'K-means seeds representative centers, assigns each encoded point to its closest center, and moves each center to the mean of its assigned points. The fitted centers are then saved under the final support.',
      watch:
        'Track the points changing assignments and the center markers moving before the bank gains an entry.',
      details:
        'The fit uses Euclidean distance for assignment. The later lookup can allow a bounded adjustment to a centroid before scoring a new input. The plot shows a small routing-space example.',
      cues: [
        detail(
          'Fit centroids',
          router('prototype-bank'),
          'fit',
          'centroid-fit',
          'cluster-0',
          `cluster-${centroidStepCount - 1}`,
        ),
        main('Save prototypes', router('prototype-bank'), 'append'),
      ],
    },
    {
      id: 'fresh-route',
      chapter: 'router',
      title: 'Route a fresh input',
      caption:
        'The Router compares the fresh sample with the saved centroids, takes the closest match per support, and selects the best support. Adding the shared columns gives the mask for a new forward pass.',
      watch:
        'See the winning support light up in the same physical bank you visited at the start.',
      details:
        'The teacher chose the training support and later audited its revision. The Router now compares the new input with prototypes stored under the frozen support. It can select a saved support without running another teacher search.',
      cues: [
        detail(
          'Compare distances and select',
          router('support-mask'),
          'distance',
          'router-lookup',
        ),
      ],
    },
  ]
}
