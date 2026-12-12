export type Support = readonly string[]

export const savedSupport = ['col-02', 'col-03', 'col-04'] as const
export const committedSupport = ['col-04', 'col-09', 'col-17'] as const
export const finalSupport = ['col-04', 'col-12', 'col-17'] as const

export function supportLabel(support: Support) {
  return support.map((id) => id.replace(/^col-/, '')).join(' · ')
}

type Objective = {
  fit: number
  worstOld: number
  mixedOld: number
  switching: number
}

export function boundaryScore(row: Objective) {
  return row.fit + row.worstOld + row.mixedOld + row.switching
}

export function rolloutScore(
  row: Objective,
  shellPenalty: number,
  phiPenalty: number,
) {
  return boundaryScore(row) + shellPenalty + phiPenalty
}

const oldEvidence = { worstOld: 0.16, mixedOld: 0.09 }
export const candidates = (
  [
    {
      id: 'adaptive',
      label: 'Adaptive A',
      support: ['col-04', 'col-09', 'col-14'],
      fit: 0.48,
      switching: 0.04,
      reuse: 0.02,
      reserve: false,
    },
    {
      id: 'reserve',
      label: 'Reserve B',
      support: committedSupport,
      fit: 0.46,
      switching: 0.04,
      reuse: 0.035,
      reserve: true,
    },
    {
      id: 'neighbor',
      label: 'Adaptive C',
      support: ['col-04', 'col-09', 'col-12'],
      fit: 0.49,
      switching: 0.04,
      reuse: 0.025,
      reserve: false,
    },
  ] as const
)
  .map((candidate) => {
    const objective = {
      ...oldEvidence,
      fit: candidate.fit,
      switching: candidate.switching,
    }
    return {
      ...candidate,
      objective,
      rankEnergy: boundaryScore(objective) - candidate.reuse,
    }
  })
  .sort((a, b) => a.rankEnergy - b.rankEnergy)

export const phiKeys = [
  'Outer prune quantile',
  'Middle prune quantile',
  'Promotion margin',
  'Demotion eligibility threshold',
] as const
export const settings = [
  { id: 'base', label: 'Baseline', values: [0.18, 0.08, 0.08, 0.02] },
  {
    id: 'promotion',
    label: 'Promotion margin',
    values: [0.18, 0.08, 0.1, 0.02],
  },
  {
    id: 'demotion',
    label: 'Demotion threshold',
    values: [0.18, 0.08, 0.08, 0.03],
  },
] as const

const trials = {
  adaptive: {
    base: [0.39, 0.19, 0.095, 0.03],
    promotion: [0.36, 0.19, 0.095, 0.025],
  },
  reserve: {
    base: [0.36, 0.18, 0.09, 0.023],
    promotion: [0.32, 0.17, 0.085, 0.02],
  },
  neighbor: {
    base: [0.41, 0.19, 0.095, 0.025],
    promotion: [0.38, 0.19, 0.09, 0.025],
  },
} as const

export const rolloutRows = candidates.flatMap((candidate) =>
  settings.map((phi) => {
    const trajectory = phi.id === 'promotion' ? 'promotion' : 'base'
    const [fit, worstOld, mixedOld, shellPenalty] =
      trials[candidate.id][trajectory]
    const objective = {
      fit,
      worstOld,
      mixedOld,
      switching: candidate.switching,
    }
    const phiPenalty =
      settings[0].values.reduce(
        (sum, value, index) => sum + Math.abs(value - phi.values[index]),
        0,
      ) * 0.1
    return {
      id: `${candidate.id}:${phi.id}`,
      candidate,
      phi,
      objective,
      shellPenalty,
      phiPenalty,
      firstUpdate: `trial:${candidate.support.join(',')}:batch-1`,
      trajectory: `${candidate.id}:${trajectory}`,
      score: rolloutScore(objective, shellPenalty, phiPenalty),
    }
  }),
)

export const rolloutWinner = rolloutRows.reduce((best, row) =>
  row.score < best.score ? row : best,
)
export const reselection = {
  margin: 0.03,
  rows: [
    { label: 'Rollout winner', support: committedSupport, score: 0.73 },
    {
      label: 'Local neighbor',
      support: ['col-04', 'col-09', 'col-12'],
      score: 0.71,
    },
    {
      label: 'Proposal-bank candidate',
      support: ['col-04', 'col-08', 'col-14'],
      score: 0.705,
    },
  ],
}

export function clearsMargin(
  candidate: number,
  baseline: number,
  margin: number,
) {
  return candidate < baseline - margin
}

export function selectBoundarySource(
  original: number,
  local: number,
  proposed: number,
  margin: number,
) {
  if (
    clearsMargin(proposed, original, margin) &&
    clearsMargin(proposed, local, margin)
  )
    return 2
  return clearsMargin(local, original, margin) ? 1 : 0
}

export const boundaryChoice =
  reselection.rows[
    selectBoundarySource(
      reselection.rows[0].score,
      reselection.rows[1].score,
      reselection.rows[2].score,
      reselection.margin,
    )
  ]

export const localAudit = { before: 0.71, after: 0.65, margin: 0.03 }

type AuditScore = { boundary: number; shell: number }
type ExchangeCandidate = AuditScore & { slot: number; specificity: number }

// Compare before rounding for display. Suppress subtraction noise at a tie.
export function auditExchanges(
  baseline: AuditScore,
  candidates: readonly ExchangeCandidate[],
  eligibility: number,
  margin: number,
) {
  const total = (score: AuditScore) => score.boundary + score.shell
  const base = total(baseline)
  const rows = candidates
    .filter((candidate) => candidate.specificity > eligibility)
    .map((candidate) => {
      const cost = total(candidate)
      const gain = base - cost
      const tolerance =
        Number.EPSILON * (Math.abs(base) + Math.abs(cost) + Math.abs(margin))
      return {
        ...candidate,
        baseline: base,
        candidate: cost,
        gain: Math.abs(gain - margin) <= tolerance ? margin : gain,
        margin,
        eligibility,
      }
    })
  const best = rows.reduce<(typeof rows)[number] | undefined>(
    (leader, row) => (!leader || row.gain > leader.gain ? row : leader),
    undefined,
  )
  return rows.map((row) => ({
    ...row,
    accepted: row === best && row.gain > margin,
  }))
}

export type ExchangeAudit = ReturnType<typeof auditExchanges>[number]

export const exchangeAudits = auditExchanges(
  { boundary: 0.62, shell: 0.03 },
  [
    { slot: 1, specificity: 0.042, boundary: 0.619, shell: 0.028 },
    { slot: 0, specificity: 0.038, boundary: 0.614, shell: 0.024 },
  ],
  rolloutWinner.phi.values[3],
  0.005,
)
