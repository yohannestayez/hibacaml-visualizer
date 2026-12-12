import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mathMarkup } from '../src/components/math/markup.ts'
import {
  algorithmEquations,
  compactShapeMath,
  dimensionMath,
  plainText,
  shapeMath,
  shellEquation,
  shellWidthEquation,
} from '../src/model/notation.ts'

test('shape notation uses styled subscripts, multiplication, and literal fallbacks', () => {
  const value = shapeMath(['batch', 'T', 'D_in'])
  assert.equal(value.tex, '\\mathrm{batch} \\times T \\times D_{\\mathrm{in}}')
  assert.equal(value.text, 'batch × T × D_in')
  assert.equal(dimensionMath('d_2').tex, 'd_{2}')
  assert.equal(dimensionMath('d_s').tex, 'd_{s}')
  assert.equal(dimensionMath('λ').tex, '\\lambda')
  assert.equal(
    shapeMath([['T', 'D_col'], 'D_feat']).tex,
    '(T \\times D_{\\mathrm{col}}) \\times D_{\\mathrm{feat}}',
  )
  assert.equal(shapeMath([]).text, 'scalar')
  const compact = compactShapeMath(['batch', 64, 48, 3])
  assert.equal(compact.tex, '\\cdots \\times 48 \\times 3')
  assert.equal(compact.text, 'batch × 64 × 48 × 3')
  assert.equal(
    plainText(['Weights scale with ', dimensionMath('D_in'), '.']),
    'Weights scale with D_in.',
  )
})

test('valid expressions render visual and accessible markup', () => {
  for (const [i, value] of [
    shapeMath(['batch', 'T', 'D_feat']),
    shellEquation(true),
    shellEquation(false),
    shellWidthEquation,
    ...Object.values(algorithmEquations),
    shapeMath([['T', 'D_col'], 'D_feat']),
  ].entries()) {
    const display = i > 0
    const markup = mathMarkup(value.tex, display)
    assert(markup)
    assert.match(markup, /class="katex-mathml"/)
    assert.match(markup, /class="katex-html" aria-hidden="true"/)
    assert.match(markup, /<math(?:\s|>)/)
    assert.equal(markup.includes('class="katex-display"'), display)
  }
  assert.match(shellEquation(true).tex, /zR.*\\odot.*\\sigma/)
  assert.doesNotMatch(shellEquation(false).tex, /zR/)
})

test('unknown axis names remain literal and invalid expressions have a safe fallback', () => {
  const value = dimensionMath('custom_#}\\href{https://example.test}{open}')
  assert.equal(value.text, 'custom_#}\\href{https://example.test}{open}')
  const markup = mathMarkup(value.tex, false)
  assert(markup)
  assert.doesNotMatch(markup, /<a\s|<img\s|<script\s/)
  assert.equal(mathMarkup('\\invalidCommand{broken}', false), null)
})
