import { useEffect, useRef, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { MathBlock, MathInline } from '@/components/math/Math'
import { algorithmEquations, shapeMath } from '@/model/notation'
import {
  candidates,
  boundaryScore,
  boundaryChoice,
  committedSupport,
  finalSupport,
  localAudit,
  phiKeys,
  reselection,
  rolloutRows,
  rolloutWinner,
  savedSupport,
  settings,
  supportLabel,
} from '@/data/training/teacher'
import {
  stepTraining,
  trainingChapters,
  type TrainingFrame,
} from '@/data/training/replay'
import { useTraining } from '@/store/use-training'
import { useWorkspace, workspaceStore } from '@/store/use-workspace'
import { RouterPlot } from './RouterPlot'

const score = (value: number) => value.toFixed(3)

function Facts({ rows }: { rows: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="training-facts">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Phi({ values }: { values: readonly number[] }) {
  return <Facts rows={phiKeys.map((label, index) => [label, values[index]])} />
}

function AuditBundle() {
  return (
    <Facts
      rows={[
        [
          'Current validation',
          'New-task fit evidence, evaluated in separate first and remaining segments.',
        ],
        [
          'Worst-old validation',
          'Earlier task with the weakest validation result, using its saved support.',
        ],
        [
          'Mixed-old validation',
          'Earlier tasks represented together, each evaluated on its saved support.',
        ],
        [
          'Trial fit batches',
          'The same short ordered batch sequence for each rollout.',
        ],
      ]}
    />
  )
}

function Screening({ reserve }: { reserve: boolean }) {
  const { graph } = workspaceStore.getState()
  const bank = graph?.columnBank
  const adaptive =
    bank?.columns.filter(({ role }) => role === 'adaptive').length ?? 0
  const slots = bank?.nonsharedCount ?? 0
  let count = 1
  for (let i = 0; i < slots; i++) count = (count * (adaptive - i)) / (i + 1)
  return (
    <>
      <p>
        {adaptive} adaptive columns give {Math.round(count)} possible adaptive
        tuples of size {slots}. These rows show representative candidates.
      </p>
      {reserve && (
        <Facts
          rows={[
            ['Saturation condition', 'Met in this example'],
            ['Posterior confidence', 'Weak in this example'],
            [
              'Expanded search',
              'Consider one reserve alongside adaptive columns',
            ],
          ]}
        />
      )}
      <div className="training-rows">
        {candidates
          .filter((row) => reserve || !row.reserve)
          .map((row) => (
            <details key={row.id} className="inspector-disclosure">
              <summary>
                {row.label} · {supportLabel(row.support)} · energy{' '}
                {score(row.rankEnergy)}
              </summary>
              <Facts
                rows={[
                  ['Current validation', score(row.objective.fit)],
                  [
                    'Worst-old weighted term · shared',
                    score(row.objective.worstOld),
                  ],
                  [
                    'Mixed-old weighted term · shared',
                    score(row.objective.mixedOld),
                  ],
                  ['Switching cost', score(row.objective.switching)],
                  ['Boundary objective', score(boundaryScore(row.objective))],
                  ['Certificate reuse credit', `−${score(row.reuse)}`],
                ]}
              />
            </details>
          ))}
      </div>
    </>
  )
}

function RolloutMatrix({ selected }: { selected?: string }) {
  return (
    <div className="rollout-picker">
      <p>
        Each support shares its first optimizer update across all three
        settings. The shell editor runs next. Baseline and demotion-threshold
        settings share a trajectory here because demotion is audited separately.
      </p>
      {candidates.map((candidate) => (
        <div className="rollout-row" key={candidate.id}>
          <strong>
            {candidate.label} · {supportLabel(candidate.support)}
          </strong>
          <div className="rollout-grid">
            {settings.map((setting) => {
              const row = rolloutRows.find(
                (entry) =>
                  entry.candidate === candidate && entry.phi === setting,
              )!
              return (
                <button
                  key={row.id}
                  data-winner={row.id === rolloutWinner.id || undefined}
                  type="button"
                  aria-pressed={selected === row.id}
                  onClick={() =>
                    workspaceStore.getState().openTrainingDetail(row.id)
                  }
                >
                  <span>{setting.label}</span>
                  <b>{score(row.score)}</b>
                  {row.id === rolloutWinner.id && (
                    <small>Provisional winner</small>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

function RolloutScore({ id }: { id: string }) {
  const row = rolloutRows.find((entry) => entry.id === id)
  if (!row) return null
  return (
    <>
      <p>
        {row.candidate.label} · {row.phi.label}. Nonshared support{' '}
        {supportLabel(row.candidate.support)}. The trial starts from the same
        checkpoint and fit batch as the other settings for this support.
      </p>
      <Phi values={row.phi.values} />
      <Facts
        rows={[
          ['Post-rollout current validation', score(row.objective.fit)],
          ['Worst-old weighted term', score(row.objective.worstOld)],
          ['Mixed-old weighted term', score(row.objective.mixedOld)],
          ['Switching cost', score(row.objective.switching)],
          ['Shell regularization', score(row.shellPenalty)],
          ['φ distance penalty', score(row.phiPenalty)],
          ['Rollout total', score(row.score)],
        ]}
      />
      <details className="inspector-disclosure">
        <summary>How the rollout is scored</summary>
        <MathBlock value={algorithmEquations.rollout} />
        <p>
          The boundary objective combines current validation loss, weighted
          worst-old and mixed-old losses, and the cost of switching support. The
          shell penalty measures how far the resulting organization is from its
          targets. The final term penalizes the sum of absolute changes from the
          baseline shell settings.
        </p>
        <p>
          The lowest total advances to reselection on the parent. The parent
          adopts the accepted support and settings while retaining its own
          weights.
        </p>
      </details>
    </>
  )
}

function Reselection() {
  const [winner, local, replay] = reselection.rows
  return (
    <>
      <Facts
        rows={reselection.rows.map(({ label, support, score: value }) => [
          label,
          `${supportLabel(support)} · ${score(value)}`,
        ])}
      />
      <p>
        These are fresh evaluations on the parent. Local and proposal-bank
        alternatives need a gain greater than {score(reselection.margin)}. The
        proposal must also clear the local baseline.
      </p>
      <Facts
        rows={[
          ['Local gain', score(winner.score - local.score)],
          ['Proposal gain over winner', score(winner.score - replay.score)],
          ['Proposal gain over local', score(local.score - replay.score)],
          [
            'Decision',
            boundaryChoice === winner
              ? 'Keep the provisional rollout winner'
              : boundaryChoice.label,
          ],
        ]}
      />
    </>
  )
}

function ShellEditView({
  frame,
  trial,
}: {
  frame: TrainingFrame
  trial: boolean
}) {
  const { edit, tone, audit } = frame.event
  if (!edit) return null
  const shellLabel = (name: string) => name.replace(/^tier/, 'Tier ')
  return (
    <>
      {audit && (
        <>
          <Facts
            rows={[
              [
                'Representative pair',
                `Kernel ↔ Tier 1 · neuron ${String.fromCharCode(65 + audit.slot)}`,
              ],
              [
                'Specificity > eligibility threshold',
                `${score(audit.specificity)} > ${score(audit.eligibility)}`,
              ],
              ['Baseline objective', score(audit.baseline)],
              ['Candidate objective', score(audit.candidate)],
              ['Audited gain', score(audit.gain)],
              ['Acceptance margin', score(audit.margin)],
              [
                'Decision',
                audit.accepted
                  ? 'Accepted · install best pair'
                  : 'Rejected · discard trial',
              ],
            ]}
          />
          <details className="inspector-disclosure">
            <summary>How the exchange is audited</summary>
            <MathBlock value={algorithmEquations.exchange} />
            <p>
              Specificity qualifies a pair for testing. Compare the boundary
              objective plus shell penalty before and after exchanging the pair
              on a copy. Only the best eligible gain strictly above the margin
              permits installation. Equality keeps the baseline.
            </p>
          </details>
        </>
      )}
      <Facts
        rows={[
          [
            'Location',
            `${edit.nodeId} · ${shellLabel(edit.shell)}${edit.partner ? ` ↔ ${shellLabel(edit.partner)}` : ''}`,
          ],
          ['Before', edit.before],
          [
            tone !== 'write'
              ? 'Proposed change'
              : trial
                ? 'Applied on the trial copy'
                : 'Applied change',
            edit.after,
          ],
          ['Parameter fields', edit.fields.join(' · ')],
          ['Scope', edit.scope],
        ]}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => workspaceStore.getState().inspectTrainingTarget(edit)}
      >
        Inspect representative neurons in 3D
      </Button>
    </>
  )
}

function EpochEvidence({ frame }: { frame: TrainingFrame }) {
  const event = frame.event
  if (event.id.startsWith('validate-')) {
    const checkpoints = [
      { current: 0.45, retained: 0.26 },
      { current: 0.4, retained: 0.255 },
      { current: 0.35, retained: 0.25 },
    ]
    const sample = checkpoints[(event.epoch ?? 1) - 1]
    return (
      <Facts
        rows={[
          ['Evaluation', 'Validation under each task’s supplied support'],
          ['Current-task loss', score(sample.current)],
          ['Old-task loss', score(sample.retained)],
          [
            'Checkpoint support',
            supportLabel(frame.state.committed ?? savedSupport),
          ],
        ]}
      />
    )
  }
  if (event.id.startsWith('swap-'))
    return (
      <Facts
        rows={[
          ['Before audit', supportLabel(committedSupport)],
          [
            event.id === 'swap-commit' ? 'Accepted' : 'Proposed',
            supportLabel(finalSupport),
          ],
          [
            'Penalized objective',
            `${score(localAudit.before)} → ${score(localAudit.after)}`,
          ],
          [
            'Gain and minimum margin',
            `${score(localAudit.before - localAudit.after)} > ${score(localAudit.margin)}`,
          ],
          ['Controller setting', 'Keep the committed φ'],
        ]}
      />
    )
  if (event.id.endsWith(':loss'))
    return (
      <>
        <Facts
          rows={[
            ['Main loss', 'Class prediction against supplied training targets'],
            [
              'Mid-level loss',
              'Each regional distribution is scored against its own target.',
            ],
            [
              'Global loss',
              'The parallel global head predicts the overall class from the same mean features.',
            ],
            [
              'Agreement',
              'Penalize the squared difference between the mean mid-level prediction and the global prediction.',
            ],
            ['Composer terms', 'Regularization of its attention behavior'],
          ]}
        />
        <details className="inspector-disclosure">
          <summary>Training objective</summary>
          <MathBlock value={algorithmEquations.loss} />
          <p>
            The three coefficients weight the mid-level, global and agreement
            losses. Both auxiliary heads learn from the mean features of the
            active columns. Their predictions guide training while the main
            readout supplies the final classes.
          </p>
        </details>
      </>
    )
  if (event.id.endsWith(':precision'))
    return (
      <MathBlock
        value={{
          tex: String.raw`\max\left(f_{\min},\frac{1}{1+\beta\,\sigma(\rho)}\right)`,
          text: 'max(floor, 1 / (1 + strength × sigmoid(log precision)))',
        }}
      />
    )
  if (event.id.endsWith(':write'))
    return (
      <Facts
        rows={[
          [
            'Trainable support',
            supportLabel(frame.state.committed ?? savedSupport),
          ],
          ['Shape example', <MathInline value={shapeMath(['D_col', 'd_s'])} />],
          [
            'Update display',
            'Amber marks permitted writes. The column mask restricts column parameters. The composer and both hierarchy heads also receive updates.',
          ],
        ]}
      />
    )
  return null
}

export function TrainingPanel() {
  const { run, main, at, detail, context } = useTraining()
  const detailId = useWorkspace((state) => state.trainingDetail?.id)
  const guided = useWorkspace((state) => state.tour !== null)
  const detailPlaying = useWorkspace((state) => state.trainingDetail?.playing)
  const detailComplete = useWorkspace(
    (state) => state.trainingDetail?.position === 1,
  )
  const previous = useWorkspace((state) =>
    detail && state.trainingDetail
      ? stepTraining(detail, state.trainingDetail.position, -1)
      : undefined,
  )
  const next = useWorkspace((state) =>
    detail && state.trainingDetail
      ? stepTraining(detail, state.trainingDetail.position, 1)
      : undefined,
  )
  const closeButton = useRef<HTMLButtonElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const previousDetail = useRef<string | undefined>(undefined)
  useEffect(() => {
    const opened = detailId !== previousDetail.current
    previousDetail.current = detailId
    if (!detailId || guided || !opened) return
    trigger.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    closeButton.current?.focus()
  }, [detailId, guided])
  useEffect(() => {
    if (!detailId || guided) return
    function escape(e: KeyboardEvent) {
      if (
        e.key !== 'Escape' ||
        e.defaultPrevented ||
        workspaceStore.getState().tour
      )
        return
      e.preventDefault()
      closeDetail()
    }
    function closeDetail() {
      workspaceStore.getState().closeTrainingDetail()
      if (trigger.current?.isConnected) trigger.current.focus()
      else document.getElementById('training-event-heading')?.focus()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [detailId, guided])
  if (!run || !main || !at || !context) return null

  const event = at.event
  const row = detailId && rolloutRows.find(({ id }) => id === detailId)
  const inTrial =
    !!row || event.id === 'demote-test' || event.id === 'demote-reject'
  const workshop = main.event.chapter
  const route = workshop === 'routing' ? run.router.decision : undefined
  const showFormation = event.cluster && event.id !== 'append'

  return (
    <section
      className="training-inspector"
      aria-labelledby="training-event-heading"
    >
      <p className="training-kicker">
        Illustrative · {trainingChapters[workshop]}
      </p>
      <h3 id="training-event-heading" tabIndex={-1}>
        {detail && !row ? trainingChapters[workshop] : main.event.label}
      </h3>
      {!detail && <p>{main.event.caption}</p>}
      <Facts
        rows={[
          [
            'Committed nonshared support',
            context.committed
              ? supportLabel(context.committed)
              : 'Task B · pending',
          ],
          ['Certificate revision', at.state.certificateRevision],
          ['Saved Router entries', at.state.bank.length],
        ]}
      />
      {detail && detailId ? (
        <div className="training-detail" data-trial={inTrial || undefined}>
          <div className="training-detail-heading">
            <strong>{context.scope}</strong>
            <Button
              ref={closeButton}
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => {
                workspaceStore.getState().closeTrainingDetail()
                if (trigger.current?.isConnected) trigger.current.focus()
                else document.getElementById('training-event-heading')?.focus()
              }}
            >
              Close detail
            </Button>
          </div>
          <h4>{event.label}</h4>
          <p>{event.caption}</p>
          {!guided && (
            <div
              className="training-detail-transport"
              role="group"
              aria-label="Detail playback"
            >
              <Button
                size="xs"
                variant="outline"
                disabled={previous === undefined}
                onClick={() =>
                  previous !== undefined &&
                  workspaceStore.getState().seekTrainingDetail(previous)
                }
              >
                Back
              </Button>
              <Button
                size="xs"
                onClick={() => workspaceStore.getState().playTrainingDetail()}
              >
                {detailPlaying
                  ? 'Pause detail'
                  : detailComplete
                    ? 'Replay detail'
                    : 'Play detail'}
              </Button>
              <Button
                size="xs"
                variant="outline"
                disabled={next === undefined}
                onClick={() =>
                  next !== undefined &&
                  workspaceStore.getState().seekTrainingDetail(next)
                }
              >
                Next
              </Button>
            </div>
          )}
          {row && <RolloutScore id={row.id} />}
        </div>
      ) : (
        main.event.detail &&
        !['rollout', 'winner'].includes(main.event.id) && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              workspaceStore.getState().openTrainingDetail(main.event.detail!)
            }
          >
            {main.event.detail === 'centroid-fit'
              ? 'Step through centroid fitting'
              : main.event.detail === 'router-lookup'
                ? 'Inspect routing distances'
                : main.event.detail.startsWith('live-batch')
                  ? 'Replay training batch'
                  : 'Replay this event'}
          </Button>
        )
      )}
      {!detail && main.event.id === 'audit' && <AuditBundle />}
      {!detail && ['screen', 'reserve'].includes(main.event.id) && (
        <Screening reserve={main.event.id === 'reserve'} />
      )}
      {!detail &&
        ['shortlist', 'rollout', 'winner'].includes(main.event.id) && (
          <RolloutMatrix selected={detailId} />
        )}
      {!detail && main.event.id === 'reselect' && <Reselection />}
      {!detail && main.event.id === 'commit' && (
        <Phi values={rolloutWinner.phi.values} />
      )}
      {event.edit && <ShellEditView frame={at} trial={inTrial} />}
      {(workshop === 'epochs' || event.id.endsWith(':loss')) && (
        <EpochEvidence frame={at} />
      )}
      {(showFormation || route || ['freeze', 'append'].includes(event.id)) && (
        <div className="training-router">
          {showFormation || route || event.id === 'append' ? (
            <RouterPlot
              cluster={showFormation ? event.cluster : undefined}
              bank={at.state.bank}
              decision={route}
            />
          ) : null}
          {workshop === 'acquire' && (
            <Facts
              rows={[
                ['Fit data', 'Task B fit inputs only'],
                [
                  'Final nonshared tuple',
                  supportLabel(at.state.checkpoint?.support ?? finalSupport),
                ],
                [
                  'Saved centroid shape per support',
                  <MathInline value={shapeMath(['P', 'D_route'])} />,
                ],
                [
                  'Duplicate tuple',
                  'Preserve the earlier entry and skip refitting that tuple',
                ],
              ]}
            />
          )}
          {event.id === 'append' && (
            <Facts
              rows={at.state.bank.map(({ task, checkpoint, support }) => [
                task,
                `${checkpoint} · ${supportLabel(support)}`,
              ])}
            />
          )}
          {route && (
            <>
              <p>
                Euclidean distance groups fit points during acquisition. At
                lookup this 2D example permits one bounded adjustment to each
                prototype.
              </p>
              <Facts
                rows={[
                  ...route.ranking.map(
                    ({ entry, best }) =>
                      [
                        entry.task,
                        `Centroid ${best.index + 1} · squared distance ${score(best.distance)}`,
                      ] as const,
                  ),
                  [
                    'Selected nonshared tuple',
                    route.winner
                      ? supportLabel(route.winner.entry.support)
                      : 'No prototypes',
                  ],
                  [
                    'Runner-up margin',
                    route.margin !== null
                      ? score(route.margin)
                      : 'One distinct support',
                  ],
                ]}
              />
            </>
          )}
        </div>
      )}
    </section>
  )
}
