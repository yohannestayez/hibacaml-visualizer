const labels: Readonly<Record<string, string>> = {
  batch: 'samples processed together',
  input_axes: 'axes of the input representation',
  T: 'tokens per sample',
  D_in: 'features per input token',
  D_route: 'features in the routing representation',
  P: 'prototypes per saved support',
  N_supports: 'saved supports in the catalogue',
  N_columns: 'physical columns in the bank',
  S_active: 'columns in the active support',
  S_nonshared: 'selected nonshared columns',
  d_kernel: 'neurons in the kernel shell',
  d_1: 'neurons in tier 1',
  d_2: 'neurons in tier 2',
  d_3: 'neurons in tier 3',
  d_s: 'neurons in the shell being described',
  D_col: 'concatenated shell width per token',
  D_feat: 'pooled features per column',
  D_cert: 'certificate fields used by the composer',
  D_cert_total: 'fields in the saved certificate',
  D_ctx: 'features in the composer context',
  D_hidden: 'hidden features in the attention scorer',
  N_candidates: 'support candidates evaluated',
  N_shortlist: 'support candidates retained for trials',
  N_regions: 'regions with auxiliary predictions',
  C: 'output classes',
}

export function isNamedDimension(axis: string) {
  return Object.hasOwn(labels, axis)
}

export function explainDimensions(shape: readonly (number | string)[]) {
  return [...new Set(shape)].flatMap((axis) =>
    typeof axis === 'string' && isNamedDimension(axis)
      ? [{ axis, label: labels[axis] }]
      : [],
  )
}
