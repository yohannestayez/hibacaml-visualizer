import type { Point, SceneLayout } from './elk-layout.ts'

export function cutawayDuration(
  from: number,
  to: number,
  reduced: boolean | null,
) {
  return reduced ? 0 : 0.35 * Math.max(0.2, Math.abs(to - from))
}

export function mixPoint(from: Point, to: Point, amount: number): Point {
  return [
    from[0] + (to[0] - from[0]) * amount,
    from[1] + (to[1] - from[1]) * amount,
    from[2] + (to[2] - from[2]) * amount,
  ]
}

export function distances(points: Point[]) {
  const steps = [0]
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]
    const b = points[i]
    steps.push(steps[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]))
  }
  const total = steps.at(-1) || 1
  return steps.map((step) => step / total)
}

export function sample(points: Point[], steps: number[], at: number): Point {
  const end = steps.findIndex((step) => step >= at)
  if (end === -1) return points[points.length - 1]
  if (end === 0) return points[0]
  const interval = steps[end] - steps[end - 1]
  return mixPoint(
    points[end - 1],
    points[end],
    interval ? (at - steps[end - 1]) / interval : 0,
  )
}

export function makeLayoutTween(from: SceneLayout, to: SceneLayout) {
  const blocks = new Map(from.blocks.map((block) => [block.node.id, block]))
  const links = new Map(from.links.map((link) => [link.id, link]))
  const labels = new Map(from.labels.map((label) => [label.id, label]))
  const routes = to.links.map((link) => {
    const start = links.get(link.id)
    if (!start) return { link }
    const left = distances(start.points)
    const right = distances(link.points)
    // A shared list of arc-length positions preserves both routes' bends and endpoints.
    const stations = [...new Set([...left, ...right, 1])].sort((a, b) => a - b)
    return {
      link,
      pairs: stations.map(
        (at) =>
          [
            sample(start.points, left, at),
            sample(link.points, right, at),
          ] as const,
      ),
    }
  })

  return (amount: number): SceneLayout => {
    if (amount <= 0) return from
    if (amount >= 1) return to
    return {
      ...to,
      blocks: to.blocks.map((block) => {
        const start = blocks.get(block.node.id)
        return start
          ? {
              ...block,
              position: mixPoint(start.position, block.position, amount),
              size: mixPoint(start.size, block.size, amount),
            }
          : block
      }),
      links: routes.map(({ link, pairs }) =>
        pairs
          ? {
              ...link,
              points: pairs.map(([left, right]) =>
                mixPoint(left, right, amount),
              ),
            }
          : link,
      ),
      labels: to.labels.map((label) => {
        const start = labels.get(label.id)
        return start
          ? { ...label, point: mixPoint(start.point, label.point, amount) }
          : label
      }),
    }
  }
}
