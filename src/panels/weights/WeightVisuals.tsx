import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { weightScale } from '@/data/weights'
import { workspaceStore } from '@/store/use-workspace'
import {
  cellStyle,
  magnitude,
  negative,
  positive,
  signColor,
  signedWeight,
  weightDelta,
} from './weight-colors'
import './weights.css'

export type Cell = { row: number; column: number }
export type WeightFeature = { id: string; label: string; color: string }
export type WeightColumn = {
  label: string
  accessibleLabel?: string
  before: readonly number[]
  after: readonly number[]
}

const cellValue = (column: WeightColumn, row: number, showChange: boolean) =>
  showChange
    ? weightDelta(column.before[row], column.after[row])
    : column.after[row]

export function Readings({
  label,
  before,
  after,
}: {
  label: string
  before: number
  after: number
}) {
  const change = weightDelta(before, after)
  return (
    <tr>
      <th scope="row">{label}</th>
      <td>{signedWeight(before)}</td>
      <td>{signedWeight(after)}</td>
      <td style={{ color: signColor(change) }}>{signedWeight(change)}</td>
    </tr>
  )
}

export function Readout({
  title,
  note,
  children,
}: {
  title: string
  note?: string
  children: ReactNode
}) {
  return (
    <div className="weights-readout">
      <h3>
        {title}
        {note && (
          <>
            {' '}
            <small>{note}</small>
          </>
        )}
      </h3>
      <table>
        <thead>
          <tr>
            <th scope="col">Parameter</th>
            <th scope="col">Before</th>
            <th scope="col">After</th>
            <th scope="col">Change</th>
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

export function WeightFrame({
  id,
  label,
  title,
  status,
  onClose,
  children,
}: {
  id: string
  label: string
  title: string
  status: string
  onClose: () => void
  children: ReactNode
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (!workspaceStore.getState().tour) heading.current?.focus()
  }, [])
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        workspaceStore.getState().tour
      )
        return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [onClose])
  return (
    <section id={id} className="weight-panel" aria-labelledby={`${id}-title`}>
      <header className="weights-header">
        <div>
          <p>{label}</p>
          <h2 ref={heading} tabIndex={-1} id={`${id}-title`}>
            {title}
          </h2>
        </div>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label="Close weights"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </Button>
      </header>
      <div className="weights-status">
        <strong>Illustrative weights</strong>
        <span>{status}</span>
      </div>
      {children}
    </section>
  )
}

export function WeightMatrix({
  title,
  features,
  columns,
  selected,
  focused,
  showChange,
  scale,
  onPreview,
  onClear,
  onSelect,
}: {
  title: ReactNode
  features: readonly WeightFeature[]
  columns: readonly WeightColumn[]
  selected: Cell
  focused: Cell
  showChange: boolean
  scale: number
  onPreview: (cell: Cell) => void
  onClear?: () => void
  onSelect: (cell: Cell) => void
}) {
  return (
    <div className="weights-matrix">
      <h3>{title}</h3>
      <div
        className="weights-grid"
        role="group"
        aria-label="Representative weight matrix"
        style={{ '--weight-columns': columns.length } as CSSProperties}
      >
        <span className="weights-axis">Feature</span>
        {columns.map(({ label }, column) => (
          <span
            key={label}
            className="weights-axis"
            data-neuron={column === focused.column}
          >
            {label}
          </span>
        ))}
        {features.map((feature, row) => (
          <div className="weights-grid-row" key={feature.id}>
            <span className="weights-feature" style={{ color: feature.color }}>
              {feature.label}
            </span>
            {columns.map((entry, column) => {
              const value = cellValue(entry, row, showChange)
              const cell = { row, column }
              return (
                <button
                  key={entry.label}
                  type="button"
                  aria-pressed={
                    selected.column === column && selected.row === row
                  }
                  aria-label={`${feature.label}, ${entry.accessibleLabel ?? entry.label}, ${showChange ? 'change' : 'weight'} ${signedWeight(value)}`}
                  data-neuron={column === focused.column}
                  data-feature-focus={
                    focused.column === column && focused.row === row
                  }
                  style={cellStyle(value, scale)}
                  onPointerEnter={() => onPreview(cell)}
                  onPointerLeave={onClear}
                  onFocus={() => onPreview(cell)}
                  onBlur={onClear}
                  onClick={() => onSelect(cell)}
                />
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

export function WeightFan({
  title,
  features,
  column,
  activeRow,
  showChange,
  onMode,
  onPreview,
  onClear,
  scale = weightScale,
}: {
  title: string
  features: readonly WeightFeature[]
  column: WeightColumn
  activeRow: number
  showChange: boolean
  onMode: (change: boolean) => void
  onPreview: (row: number) => void
  onClear?: () => void
  scale?: number
}) {
  const height = Math.max(126, features.length * 19 + 15)
  const mid = Math.max(66, (features.length * 19 + 13) / 2)
  return (
    <div className="weights-fan">
      <div className="weights-fan-heading">
        <h3>{title}</h3>
        <div role="group" className="segmented" aria-label="Color by">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-pressed={!showChange}
            onClick={() => onMode(false)}
          >
            Weight
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-pressed={showChange}
            onClick={() => onMode(true)}
          >
            Change
          </Button>
        </div>
      </div>
      <svg
        viewBox={`0 0 304 ${height}`}
        role="img"
        aria-label={`Representative connections into ${column.label}. Use the matrix to inspect a connection.`}
        onPointerLeave={onClear}
      >
        {features.map((feature, row) => {
          const value = cellValue(column, row, showChange)
          const y = 16 + row * 19
          const path = `M 102 ${y} C 162 ${y} 215 ${mid} 266 ${mid}`
          return (
            <g key={feature.id} onPointerEnter={() => onPreview(row)}>
              <text x="6" y={y + 3} fill={feature.color} fontSize="10">
                {feature.label}
              </text>
              <path
                d={path}
                fill="none"
                stroke={signColor(value)}
                strokeWidth={
                  activeRow === row
                    ? 2.5 + magnitude(value, scale) * 3.5
                    : 0.65 + magnitude(value, scale) * 3
                }
                opacity={activeRow === row ? 1 : 0.62}
                strokeDasharray={value === 0 ? '3 4' : undefined}
              />
              <path
                d={path}
                fill="none"
                stroke="transparent"
                strokeWidth="9"
                pointerEvents="stroke"
              />
            </g>
          )
        })}
        <circle
          cx="270"
          cy={mid}
          r="7"
          fill="#24434a"
          stroke="#c5f8e9"
          strokeWidth="1.5"
        />
      </svg>
      <p className="weights-legend">
        <span style={{ color: positive }}>+ Positive</span>
        <span style={{ color: negative }}>− Negative</span>
        <span>Dashed · zero</span>
      </p>
    </div>
  )
}
