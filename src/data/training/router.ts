import type { Support } from './teacher.ts'

export type Point = readonly [number, number]
export type ClusterStep = {
  label: string
  points: readonly Point[]
  centers: readonly Point[]
  assignments: readonly number[]
}

function squared(a: Point, b: Point) {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2
}

function nearest(point: Point, centers: readonly Point[]) {
  return centers.reduce(
    (best, center, i) =>
      squared(point, center) < squared(point, centers[best]) ? i : best,
    0,
  )
}

export function fitCentroids(
  points: readonly Point[],
  count: number,
  seed: number,
) {
  if (!Number.isInteger(count) || count < 1 || count > points.length)
    throw new RangeError('Invalid prototype count')
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  let centers: Point[] = [points[Math.floor(random() * points.length)]]
  while (centers.length < count) {
    const distances = points.map((p) =>
      squared(p, centers[nearest(p, centers)]),
    )
    const sum = distances.reduce((a, b) => a + b, 0)
    if (sum === 0)
      throw new RangeError('Prototype fitting needs more distinct points')
    let pick = random() * sum
    const index = distances.findIndex((distance) => (pick -= distance) < 0)
    centers.push(
      points[
        index < 0 ? distances.findLastIndex((distance) => distance > 0) : index
      ],
    )
  }
  const steps: ClusterStep[] = [
    { label: 'Seed with k-means++', points, centers, assignments: [] },
  ]
  let previous: number[] = []
  for (let iteration = 1; iteration <= 24; iteration++) {
    const assignments = points.map((p) => nearest(p, centers))
    steps.push({
      label: `Assign points · iteration ${iteration}`,
      points,
      centers,
      assignments,
    })
    if (assignments.every((value, i) => value === previous[i])) {
      steps.push({ label: 'Converged centroids', points, centers, assignments })
      return { centers, steps }
    }
    centers = centers.map((center, i) => {
      const members = points.filter((_, p) => assignments[p] === i)
      if (!members.length) return center
      const [x, y] = members.reduce(([x, y], p) => [x + p[0], y + p[1]], [0, 0])
      return [x / members.length, y / members.length]
    })
    steps.push({
      label: `Average assigned points · iteration ${iteration}`,
      points,
      centers,
      assignments,
    })
    previous = assignments
  }
  steps.push({
    label: 'Iteration limit reached',
    points,
    centers,
    assignments: points.map((point) => nearest(point, centers)),
  })
  return { centers, steps }
}

export type PrototypeEntry = {
  task: string
  checkpoint: string
  support: Support
  centers: readonly Point[]
}

function supportKey(support: Support) {
  return [...support].sort().join(',')
}

export function appendPrototypes(
  bank: readonly PrototypeEntry[],
  entry: PrototypeEntry,
) {
  const existing = bank.find(
    ({ support }) => supportKey(support) === supportKey(entry.support),
  )
  return existing
    ? { bank, existing }
    : { bank: [...bank, entry], existing: undefined }
}

export function routeSample(
  bank: readonly PrototypeEntry[],
  sample: Point,
  bound: number,
) {
  const ranking = bank
    .map((entry) => {
      const comparisons = entry.centers.map((center, index) => {
        // The toy routing space uses one tangent direction, along x.
        const shift = Math.max(-bound, Math.min(bound, sample[0] - center[0]))
        const adjusted: Point = [center[0] + shift, center[1]]
        return { center, adjusted, index, distance: squared(sample, adjusted) }
      })
      const best = comparisons.reduce((winner, point) =>
        point.distance < winner.distance ? point : winner,
      )
      return { entry, comparisons, best }
    })
    .sort(
      (a, b) =>
        a.best.distance - b.best.distance ||
        supportKey(a.entry.support).localeCompare(supportKey(b.entry.support)),
    )
  const [winner, runnerUp] = ranking
  const margin = runnerUp
    ? (runnerUp.best.distance - winner.best.distance) /
      Math.max(runnerUp.best.distance, 1e-12)
    : null
  return { ranking, winner, runnerUp, margin, sample, bound }
}
