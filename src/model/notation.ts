import { isNamedDimension } from './dimensions.ts'

export type MathValue = { tex: string; text: string }
export type MathText = string | readonly (string | MathValue)[]
export type Axis = string | number
export type ShapeFactor = Axis | readonly Axis[]

export function plainText(content: MathText) {
  return typeof content === 'string'
    ? content
    : content
        .map((part) => (typeof part === 'string' ? part : part.text))
        .join('')
}

const aliases: Readonly<Record<string, string>> = {
  batch: '\\mathrm{batch}',
  input_axes: '\\text{input axes}',
  λ: '\\lambda',
  ρ: '\\rho',
  σ: '\\sigma',
  k: 'k',
  x: 'x',
  z: 'z',
  W: 'W',
  R: 'R',
  b: 'b',
}

const escapes: Readonly<Record<string, string>> = {
  '\\': '\\textbackslash{}',
  '{': '\\{',
  '}': '\\}',
  _: '\\_',
  $: '\\$',
  '%': '\\%',
  '&': '\\&',
  '#': '\\#',
  '^': '\\textasciicircum{}',
  '~': '\\textasciitilde{}',
}

export function isMathSymbol(value: string) {
  return isNamedDimension(value) || Object.hasOwn(aliases, value)
}

export function dimensionMath(axis: Axis): MathValue {
  const text = String(axis)
  if (typeof axis === 'number') return { tex: text, text }
  if (Object.hasOwn(aliases, axis)) return { tex: aliases[axis], text }
  if (!isNamedDimension(axis)) {
    const literal = axis.replace(/[\\{}_$%&#^~]/g, (token) => escapes[token])
    return { tex: `\\text{${literal}}`, text }
  }

  const [base, ...parts] = axis.split('_')
  if (!parts.length) return { tex: base, text }
  const subscript = parts.join(',')
  const index =
    /^[0-9]+$/.test(subscript) || subscript === 's'
      ? subscript
      : `\\mathrm{${subscript}}`
  return { tex: `${base}_{${index}}`, text }
}

export function shapeMath(factors: readonly ShapeFactor[]): MathValue {
  if (!factors.length) return { tex: '\\text{scalar}', text: 'scalar' }
  const parts = factors.map((factor) => {
    if (typeof factor !== 'object') return dimensionMath(factor)
    const group = shapeMath(factor)
    return { tex: `(${group.tex})`, text: `(${group.text})` }
  })
  return {
    tex: parts.map(({ tex }) => tex).join(' \\times '),
    text: parts.map(({ text }) => text).join(' × '),
  }
}

export function compactShapeMath(axes: readonly Axis[]) {
  const full = shapeMath(axes)
  if (axes.length <= 3 && (axes.length < 3 || full.text.length <= 24))
    return full
  const tail = shapeMath(axes.slice(-2))
  return { tex: `\\cdots \\times ${tail.tex}`, text: full.text }
}

export const shellWidthEquation: MathValue = {
  tex: 'D_{\\mathrm{col}} = d_{\\mathrm{kernel}} + d_1 + d_2 + d_3',
  text: 'D_col = d_kernel + d_1 + d_2 + d_3',
}

const shellProjection: MathValue = {
  tex: '\\tanh(xW + b) \\odot \\sigma(\\rho)',
  text: 'tanh(xW + b) elementwise multiplied by sigmoid(ρ)',
}

const recurrentShellProjection: MathValue = {
  tex: '\\tanh(xW + zR + b) \\odot \\sigma(\\rho)',
  text: 'tanh(xW + zR + b) elementwise multiplied by sigmoid(ρ)',
}

export function shellEquation(recurrent: boolean) {
  return recurrent ? recurrentShellProjection : shellProjection
}
