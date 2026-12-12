import { palette } from '@/scene/materials/palette'
import type { CSSProperties } from 'react'

export const positive = palette.cyan
export const negative = palette.coral
const zero = '#71869b'

export const signColor = (value: number) =>
  value > 0 ? positive : value < 0 ? negative : zero
export const magnitude = (value: number, scale: number) =>
  Math.min(1, Math.abs(value) / scale)
export const signedWeight = (value: number) =>
  Math.abs(value) < 0.0005
    ? '0.000'
    : `${value < 0 ? '−' : '+'}${Math.abs(value).toFixed(3)}`
export const weightDelta = (before: number, after: number) =>
  Math.round((after - before) * 1000) / 1000

export function cellStyle(value: number, scale: number): CSSProperties {
  return {
    '--cell-color': signColor(value),
    '--cell-strength': `${12 + 74 * magnitude(value, scale)}%`,
  } as CSSProperties
}
