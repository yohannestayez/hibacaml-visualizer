import type { Point } from '@/layout/elk-layout'
import { mixPoint } from '@/layout/layout-transition'

function span(a: Point, b: Point) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

// Use exactly the same rounded path for the visible stroke and pulse travel.
export function softenCorners(points: Point[]): Point[] {
  if (points.length < 3) return points
  const result = [points[0]]
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1],
      b = points[i],
      c = points[i + 1]
    const previous = span(a, b)
    const next = span(b, c)
    const radius = Math.min(0.135, previous * 0.35, next * 0.35)
    if (radius < 0.002) {
      result.push(b)
      continue
    }
    const start = mixPoint(b, a, radius / previous)
    const end = mixPoint(b, c, radius / next)
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      result.push(mixPoint(mixPoint(start, b, t), mixPoint(b, end, t), t))
    }
  }
  result.push(points[points.length - 1])
  return result
}
