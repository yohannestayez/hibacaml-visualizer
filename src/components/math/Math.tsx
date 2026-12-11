import { memo } from 'react'
import type { MathText, MathValue } from '@/model/notation'
import { mathMarkup } from './markup'

export const MathInline = memo(
  function MathInline({ value }: { value: MathValue }) {
    const markup = mathMarkup(value.tex, false)
    return markup === null ? (
      <span className="math-inline">{value.text}</span>
    ) : (
      <span
        className="math-inline"
        dangerouslySetInnerHTML={{ __html: markup }}
      />
    )
  },
  (previous, next) =>
    previous.value.tex === next.value.tex &&
    previous.value.text === next.value.text,
)

export function MathBlock({ value }: { value: MathValue }) {
  const markup = mathMarkup(value.tex, true)
  return (
    <div className="math-block" role="group" aria-label="Equation" tabIndex={0}>
      {markup === null ? (
        value.text
      ) : (
        <span dangerouslySetInnerHTML={{ __html: markup }} />
      )}
    </div>
  )
}

export function MathProse({ content }: { content: MathText }) {
  if (typeof content === 'string') return content
  return content.map((part, index) =>
    typeof part === 'string' ? part : <MathInline key={index} value={part} />,
  )
}
