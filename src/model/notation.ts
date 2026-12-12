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

export const algorithmEquations = {
  base: {
    tex: String.raw`\ell_{\rm base}=\frac{1}{|S|}\sum_i m_i\,\ell_i`,
    text: 'Base scores = sum of masked column logits divided by the active support size',
  },
  correction: {
    tex: String.raw`c=\left(\sum_i\alpha_i m_i f_i\right)W_c+b_c`,
    text: 'Correction = sum of attention-weighted, masked features projected by W_c plus bias b_c',
  },
  probabilities: {
    tex: String.raw`p(y\mid x)=\operatorname{softmax}(\ell_{\rm base}+\lambda c)`,
    text: 'Class probabilities = softmax of base scores plus λ times the correction',
  },
  rollout: {
    tex: String.raw`\begin{aligned}J_{\rm rollout}(S,\phi)&=J_{\rm boundary}(S,\phi)\\&+\Omega_{\rm shell}\\&+\lambda_\phi \lVert\phi-\phi_0\rVert_1\end{aligned}`,
    text: 'Rollout score = post-trial boundary objective + shell penalty + λφ times the L1 distance from baseline settings',
  },
  loss: {
    tex: String.raw`\begin{aligned}\mathcal L&=\mathcal L_{\rm task}+\lambda_m\mathcal L_{\rm mid}\\&+\lambda_g\mathcal L_{\rm global}\\&+\lambda_a\mathcal L_{\rm agreement}\\&+\mathcal L_{\rm composer}\end{aligned}`,
    text: 'Loss = task loss + weighted mid, global and agreement losses + composer regularization',
  },
  exchange: {
    tex: String.raw`\begin{aligned}F_{\rm base}&=J(S;\theta)+\Omega(S;\theta)\\F_{\rm candidate}&=J(S;\theta')+\Omega(S;\theta')\\G&=F_{\rm base}-F_{\rm candidate}\\\text{Accept best}&\iff G>\delta_{\rm demotion}\end{aligned}`,
    text: 'Each objective adds boundary loss and the shell penalty. Accept the best eligible pair if its gain over baseline exceeds the demotion margin.',
  },
} satisfies Record<string, MathValue>
