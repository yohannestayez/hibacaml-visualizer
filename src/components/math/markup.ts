import katex from 'katex'

const markups = new Map<string, string | null>()
const capacity = 256

export function mathMarkup(tex: string, displayMode: boolean) {
  const key = `${displayMode}:${tex}`
  const cached = markups.get(key)
  if (cached !== undefined) return cached

  let markup: string | null = null
  try {
    markup = katex.renderToString(tex, {
      displayMode,
      output: 'htmlAndMathml',
      throwOnError: true,
      trust: false,
      maxExpand: 128,
      maxSize: 8,
    })
  } catch (error) {
    if (!(error instanceof katex.ParseError)) throw error
  }
  if (markups.size >= capacity) {
    const oldest = markups.keys().next().value
    if (oldest !== undefined) markups.delete(oldest)
  }
  markups.set(key, markup)
  return markup
}
