import { Box, Crosshair } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { MathBlock, MathInline, MathProse } from '@/components/math/Math'
import { lateralCounts } from '@/data/inference'
import {
  describeExampleSupport,
  describeShell,
  explainComponent,
  hasColumnArchitecture,
  type Explanation,
} from '@/data/inspector-explanations'
import { columnOwners } from '@/layout/projection'
import { physicalColumns } from '@/model/column-bank'
import { explainDimensions } from '@/model/dimensions'
import type { Graph, GraphNode } from '@/model/graph-schema'
import {
  microcolumnKind,
  microcolumnShells,
  neuronLabel,
  type Shell,
} from '@/model/microcolumn'
import {
  algorithmEquations,
  dimensionMath,
  isMathSymbol,
  shapeMath,
  shellEquation,
  shellWidthEquation,
} from '@/model/notation'
import { parameterScaling } from '@/model/parameter-scaling'
import { useInference } from '@/store/use-inference'
import { useWorkspace } from '@/store/use-workspace'
import { TourRouterComparison } from '@/tour/TourRouterComparison'
import { useTraining } from '@/store/use-training'
import { TrainingPanel } from './training/TrainingPanel'

function ComponentOverview({
  explanation,
  support,
  pendingSupport,
  lateralExample,
}: {
  explanation: Explanation
  support?: ReturnType<typeof describeExampleSupport>
  pendingSupport: boolean
  lateralExample?: string
}) {
  return (
    <div className="inspector-overview">
      {explanation.summary && (
        <p className="inspector-purpose">{explanation.summary}</p>
      )}
      <dl className="inspector-flow">
        <div>
          <dt>Receives</dt>
          <dd>{explanation.receives}</dd>
        </div>
        <div>
          <dt>Sends</dt>
          <dd>{explanation.sends}</dd>
        </div>
      </dl>
      {support && (
        <div className="inspector-context">
          <span>
            {pendingSupport
              ? 'Example support · mask pending'
              : 'Example support'}{' '}
            · {support.label}
          </span>
          <p>{support.columns.join(' · ')}</p>
        </div>
      )}
      {explanation.steps && explanation.steps.length > 0 && (
        <details className="inspector-disclosure inspector-walkthrough">
          <summary>How it works</summary>
          <ol>
            {explanation.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          {(explanation.example || lateralExample) && (
            <div className="inspector-context">
              <span>Illustrative example</span>
              {explanation.example && (
                <p>
                  <MathProse content={explanation.example} />
                </p>
              )}
              {lateralExample && <p>{lateralExample}</p>}
            </div>
          )}
        </details>
      )}
    </div>
  )
}

function PredictionDetails() {
  return (
    <details className="inspector-disclosure">
      <summary>How the prediction is combined</summary>
      <p>
        The mask bit <MathInline value={{ tex: 'm_i', text: 'mᵢ' }} /> marks
        each column in the active support{' '}
        <MathInline value={{ tex: 'S', text: 'S' }} />. The base path averages
        their class scores.
      </p>
      <MathBlock value={algorithmEquations.base} />
      <p>
        Attention gives up to <MathInline value={dimensionMath('k')} /> eligible
        columns a nonzero weight{' '}
        <MathInline value={{ tex: '\\alpha_i', text: 'αᵢ' }} />. Ties respect
        the limit. A column with zero attention still contributes to the base
        average if its mask bit is on.
      </p>
      <MathBlock value={algorithmEquations.correction} />
      <p>
        The composer projects the weighted features{' '}
        <MathInline value={{ tex: 'f_i', text: 'fᵢ' }} /> into a correction. Its
        scale <MathInline value={dimensionMath('λ')} /> determines how much the
        correction changes the scores before softmax.
      </p>
      <MathBlock value={algorithmEquations.probabilities} />
    </details>
  )
}

function DimensionNotes({ axes }: { axes: readonly (number | string)[] }) {
  const dimensions = explainDimensions(axes)
  if (!dimensions.length) return null
  return (
    <dl className="inspector-dimensions">
      {dimensions.map(({ axis, label }) => (
        <div key={axis}>
          <dt>
            <MathInline value={dimensionMath(axis)} />
          </dt>
          <dd>
            {label}
            {axis === 'D_col' && (
              <div>
                <MathInline value={shellWidthEquation} />
              </div>
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function ScalingDetails({
  node,
  shell,
  neuron,
}: {
  node: GraphNode
  shell?: Shell
  neuron?: boolean
}) {
  const scaling = parameterScaling(node, shell, neuron)
  if (!scaling) return null
  return (
    <details className="inspector-disclosure inspector-scaling">
      <summary>How parameters scale</summary>
      <p>
        <MathProse content={scaling.summary} />
      </p>
      {scaling.tensors && (
        <>
          <dl className="tensor-rows">
            {scaling.tensors.map(({ label, shape }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  <MathInline value={shape} />
                </dd>
              </div>
            ))}
          </dl>
          <DimensionNotes axes={scaling.tensors.flatMap(({ axes }) => axes)} />
        </>
      )}
    </details>
  )
}

function ShellInspection({
  node,
  showRoles,
}: {
  node: GraphNode
  showRoles: boolean
}) {
  const focus = useWorkspace((state) => state.microcolumn)
  const selectShell = useWorkspace((state) => state.selectShell)
  const selectSlot = useWorkspace((state) => state.selectSlot)
  const kind = microcolumnKind(node.visual)
  if (!kind || focus?.nodeId !== node.id) return null
  const shells = microcolumnShells(node)
  const shell = shells.find(({ id }) => id === focus.shell)
  if (!shell) return null

  const channel = focus.channel
  const explanation = describeShell(shell, channel, showRoles, kind)
  return (
    <section className="shell-inspector" aria-label="Microcolumn shells">
      <h4>Shells</h4>
      <div className="shell-picker" role="group" aria-label="Select shell">
        {shells.map((entry) => (
          <button
            key={entry.id}
            type="button"
            aria-pressed={shell.id === entry.id}
            onClick={() => selectShell(node.id, entry.id)}
          >
            <span>
              <i style={{ backgroundColor: entry.color }} />
              {entry.label}
            </span>
            <small>
              <MathInline
                value={dimensionMath(entry.dimension ?? entry.width)}
              />{' '}
              neurons
            </small>
          </button>
        ))}
      </div>
      <div className="shell-detail">
        <h4>{shell.label}</h4>
        <p>
          <MathProse content={explanation.channels} />
        </p>
        <p>{explanation.summary}</p>
        <p>{explanation.precision}</p>
        <label className="slot-picker">
          <span>Neuron</span>
          <select
            value={channel ?? ''}
            onChange={(event) => {
              const value = event.currentTarget.value
              if (value === '') selectShell(node.id, shell.id)
              else selectSlot(node.id, shell.id, Number(value))
            }}
          >
            <option value="">Whole shell</option>
            {Array.from({ length: shell.width }, (_, slot) => (
              <option key={slot} value={shell.start + slot}>
                {neuronLabel(shell, shell.start + slot)}
              </option>
            ))}
          </select>
        </label>
        {channel !== null && explanation.neuron && (
          <div className="selected-slot">
            <h4>{neuronLabel(shell, channel)}</h4>
            <p>{explanation.neuron}</p>
          </div>
        )}
        <ScalingDetails node={node} shell={shell} neuron={channel !== null} />
        {focus.detail === 'computation' && (
          <div className="shell-computation">
            <h4>Computation</h4>
            <MathBlock value={shellEquation(kind === 'kernel')} />
            <p>
              <MathProse
                content={[
                  dimensionMath('x'),
                  ' is the incoming features, ',
                  dimensionMath('W'),
                  ' the input weights, ',
                  dimensionMath('b'),
                  ' the bias, and ',
                  dimensionMath('ρ'),
                  ' the log precision.',
                  ...(kind === 'kernel'
                    ? [
                        ' ',
                        dimensionMath('z'),
                        ' is the shell’s latent state and ',
                        dimensionMath('R'),
                        ' its recurrent weights.',
                      ]
                    : []),
                ]}
              />
            </p>
            <p>
              {kind === 'lateral'
                ? 'The lateral inputs are summed before projection. The local skips enter after concatenation.'
                : kind === 'kernel'
                  ? 'The feedforward pass starts with zero latent state, so the recurrent term is zero. The dashed loop shows how this shell can use its own state during predictive-coding settling. Each new sample starts fresh.'
                  : 'The gated input tokens feed all four projections in parallel. Their outputs concatenate in shell order.'}
            </p>
          </div>
        )}
      </div>
    </section>
  )
}

function InputList({
  graph,
  node,
  owners,
}: {
  graph: Graph
  node: GraphNode
  owners: Map<string, string>
}) {
  const byId = new Map(graph.nodes.map((entry) => [entry.id, entry]))
  const inputs = node.inputs.flatMap((id, index) => {
    const input = byId.get(id)
    if (!input) return []
    const owner = owners.get(id)
    const column =
      owner === owners.get(node.id) ? undefined : byId.get(owner ?? '')?.label
    return [
      {
        id,
        index,
        label: column ? `${column} / ${input.label}` : input.label,
        kind: node.inputKinds?.[index] ?? 'data',
        shape: shapeMath(input.outputShape),
      },
    ]
  })
  const list = (rows: typeof inputs) => (
    <ul className="inspector-inputs">
      {rows.map(({ id, index, label, kind, shape }) => (
        <li key={`${id}-${index}`}>
          <span>{label}</span>
          <small>
            {kind} · <MathInline value={shape} />
          </small>
        </li>
      ))}
    </ul>
  )
  const lateral = inputs.filter(({ kind }) => kind === 'lateral')
  const direct = inputs.filter(({ kind }) => kind !== 'lateral')
  return (
    <>
      {direct.length > 8 ? (
        <details className="inspector-disclosure">
          <summary>{direct.length} input sources</summary>
          {list(direct)}
        </details>
      ) : (
        list(direct)
      )}
      {lateral.length > 0 && (
        <details className="inspector-disclosure">
          <summary>{lateral.length} lateral sources</summary>
          {list(lateral)}
        </details>
      )}
    </>
  )
}

function configLabel(key: string) {
  return key.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ')
}

function ConfigurationValue({ value }: { value: unknown }) {
  const symbolic = Array.isArray(value) ? value : [value]
  if (
    symbolic.length &&
    symbolic.every((item) => typeof item === 'string' && isMathSymbol(item))
  ) {
    return (
      <MathProse
        content={symbolic.flatMap((item, index) => [
          ...(index ? [', '] : []),
          dimensionMath(item),
        ])}
      />
    )
  }
  return typeof value === 'string' ? value : JSON.stringify(value)
}

export function Inspector() {
  const graph = useWorkspace((state) => state.graph)
  const selected = useWorkspace((state) => state.selectedNodeId)
  const openMicrocolumn = useWorkspace((state) => state.microcolumn?.nodeId)
  const supportId = useWorkspace((state) => state.supportId)
  const inference = useWorkspace((state) => state.inference)
  const { pendingSupport } = useInference()
  const playback = useTraining()
  const node = graph?.nodes.find(({ id }) => id === selected)
  const body = useRef<HTMLDivElement>(null)
  const tourRevision = useWorkspace((state) => state.tour?.revision)
  useEffect(() => {
    body.current?.scrollTo(0, 0)
  }, [selected, tourRevision])
  if (!graph) return null
  if (!node) {
    return (
      <div className="panel-body inspector-empty">
        <TrainingPanel />
        <div className="inspector-symbol">
          <Crosshair size={20} strokeWidth={1.5} aria-hidden="true" />
        </div>
        <h3>Select a node</h3>
        <p>
          Pick a block in the scene or a node in the graph to inspect its
          structure.
        </p>
        <dl className="graph-counts">
          <div>
            <dt>Nodes</dt>
            <dd>{graph.nodes.length}</dd>
          </div>
          <div>
            <dt>State links</dt>
            <dd>{graph.stateLinks?.length ?? 0}</dd>
          </div>
        </dl>
      </div>
    )
  }

  const owners = columnOwners(graph)
  const owner = owners.get(node.id)
  const column = physicalColumns(graph).find(({ id }) => id === owner)
  const columnLabel = graph.nodes.find(({ id }) => id === owner)?.label
  const explanation = explainComponent(graph, node, column)
  const support = playback.main
    ? undefined
    : describeExampleSupport(graph, supportId, column?.id)
  const membership =
    playback.context && column
      ? playback.context.support.has(column.id)
      : support?.membership
  const showSupport =
    node.id === 'router' || node.id === 'support-mask' || node.id === 'bank'
  const lateral =
    inference &&
    column &&
    (node.type === 'lateral' || node.type === 'lateral-sum')
      ? lateralCounts(inference, column.id)
      : undefined
  const members = graph.nodes.filter(({ group }) => group === node.id)
  const params = Object.entries(node.params)
  return (
    <div ref={body} className="panel-body inspector-detail">
      <TourRouterComparison />
      <TrainingPanel />
      <div key={node.id}>
        <div className="inspector-title">
          <div
            className="inspector-symbol"
            style={{ color: node.visual.color }}
          >
            <Box size={20} strokeWidth={1.5} aria-hidden="true" />
          </div>
          <h3>{node.label}</h3>
        </div>
        <ComponentOverview
          explanation={explanation}
          support={showSupport ? support : undefined}
          pendingSupport={pendingSupport}
          lateralExample={
            support && lateral
              ? `${support.label} gives ${lateral.data} input-driven sources and ${lateral.offset} possible offset sources for this column.`
              : undefined
          }
        />
        {hasColumnArchitecture(graph) &&
          [
            'base-logits',
            'attention',
            'composer',
            'combined-logits',
            'output',
          ].includes(node.id) && <PredictionDetails />}
        <ShellInspection node={node} showRoles={hasColumnArchitecture(graph)} />
        <details className="inspector-disclosure inspector-technical">
          <summary>Technical details</summary>
          <dl className="node-details">
            {column && (
              <div>
                <dt>Physical role</dt>
                <dd>
                  {owner !== node.id && columnLabel ? `${columnLabel} · ` : ''}
                  {column.role}
                </dd>
              </div>
            )}
            {membership !== undefined && (
              <div>
                <dt>{playback.context?.maskLabel ?? 'Example support'}</dt>
                <dd>
                  {membership
                    ? pendingSupport
                      ? 'Included · mask pending'
                      : 'Active'
                    : 'Outside support'}
                </dd>
              </div>
            )}
            <div>
              <dt>Type</dt>
              <dd>
                <code>{node.type}</code>
              </dd>
            </div>
            {node.outputShape.length > 0 && (
              <div>
                <dt>Output shape</dt>
                <dd>
                  <MathInline value={shapeMath(node.outputShape)} />
                  <DimensionNotes axes={node.outputShape} />
                </dd>
              </div>
            )}
            {node.type === 'state' && (
              <div>
                <dt>Value source</dt>
                <dd>Stored state</dd>
              </div>
            )}
            {node.inputs.length > 0 && (
              <div>
                <dt>Inputs</dt>
                <dd>
                  <InputList graph={graph} node={node} owners={owners} />
                </dd>
              </div>
            )}
            {members.length > 0 && (
              <div>
                <dt>Contains</dt>
                <dd>{members.map(({ label }) => label).join(', ')}</dd>
              </div>
            )}
          </dl>
        </details>
        {openMicrocolumn !== node.id && <ScalingDetails node={node} />}
        {params.length > 0 && (
          <details className="inspector-disclosure">
            <summary>Configuration</summary>
            <dl className="inspector-config">
              {params.map(([key, value]) => (
                <div key={key}>
                  <dt>{configLabel(key)}</dt>
                  <dd>
                    <ConfigurationValue value={value} />
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        )}
      </div>
    </div>
  )
}
