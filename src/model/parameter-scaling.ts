import type { GraphNode } from './graph-schema.ts'
import { microcolumnKind, type Shell } from './microcolumn.ts'

import {
  dimensionMath,
  shapeMath,
  type Axis,
  type MathText,
  type MathValue,
  type ShapeFactor,
} from './notation.ts'

type ParameterShape = { label: string; shape: MathValue; axes: readonly Axis[] }
type Scaling = {
  summary: MathText
  tensors?: readonly ParameterShape[]
}

function tensor(label: string, ...factors: ShapeFactor[]): ParameterShape {
  return {
    label,
    shape: shapeMath(factors),
    axes: factors.flatMap((factor) =>
      typeof factor === 'object' ? [...factor] : [factor],
    ),
  }
}

const linearHead = {
  summary:
    'Each output class learns one weight for each pooled input feature, plus its own bias.',
  tensors: [tensor('Weights', 'D_feat', 'C'), tensor('Bias', 'C')],
}

export function parameterScaling(
  node: GraphNode,
  shell?: Shell,
  singleNeuron = false,
): Scaling | undefined {
  const kind = microcolumnKind(node.visual)
  if (kind) {
    const source = kind === 'bridge' ? 'D_in' : 'D_col'
    const width = shell?.dimension ?? 'd_s'
    return {
      summary: singleNeuron
        ? 'One neuron learns one weight for each incoming feature. It also has its own bias and log precision.'
        : [
            'Each shell learns a projection of the full incoming vector. ',
            dimensionMath(width),
            shell
              ? ' is the number of neurons in this shell.'
              : ' is the number of neurons in a shell.',
          ],
      tensors: [
        tensor(
          'Incoming weights',
          ...(singleNeuron ? [source] : [source, width]),
        ),
        ...(kind === 'kernel'
          ? [
              tensor(
                'Shell-local recurrent weights',
                ...(singleNeuron ? [width] : [width, width]),
              ),
            ]
          : []),
        tensor('Bias', ...(singleNeuron ? [] : [width])),
        tensor('Log precision', ...(singleNeuron ? [] : [width])),
      ],
    }
  }

  if (node.type === 'pool') {
    return {
      summary:
        'Each input has its own learned projection. The projections add together and share one output bias.',
      tensors: [
        tensor('Weights per microcolumn input', ['T', 'D_col'], 'D_feat'),
        tensor('Output bias', 'D_feat'),
      ],
    }
  }
  if (
    node.type === 'composer' ||
    (node.group && node.type === 'linear' && node.id.endsWith('/logits')) ||
    node.id === 'hier-global'
  ) {
    return linearHead
  }
  if (node.id === 'hier-mid') {
    return {
      summary:
        'Its projection scales with pooled features, the regions with auxiliary predictions, and the classes predicted per region.',
      tensors: [
        tensor('Weights', 'D_feat', ['N_regions', 'C']),
        tensor('Bias', 'N_regions', 'C'),
      ],
    }
  }
  if (node.type === 'attention') {
    return {
      summary:
        'The scorer learns projections of the certificate, current features, and context. The top-k limit bounds the number of nonzero attention weights.',
      tensors: [
        tensor('Certificate score weights', 'D_cert'),
        tensor('Feature projection weights', 'D_feat', 'D_hidden'),
        tensor('Context projection weights', 'D_ctx', 'D_hidden'),
        tensor('Attention score weights', 'D_hidden'),
      ],
    }
  }
  if (node.type === 'state')
    return {
      summary:
        'Stored state. Its shape depends on the support catalogue or the fields saved for each column.',
    }
  if (
    ['support-gate', 'lateral-sum', 'mean', 'add', 'output'].includes(node.type)
  ) {
    return {
      summary:
        'This operation applies a mask, aggregation, or other fixed rule to its inputs without learned weights of its own.',
    }
  }
  return undefined
}
