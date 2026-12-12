import type {
  ClusterStep,
  Point,
  PrototypeEntry,
  routeSample,
} from '@/data/training/router'

import { palette as colors } from '@/scene/materials/palette'
const palette = [colors.cyan, colors.amber, colors.violet]
const x = (p: Point) => 16 + p[0] * 28
const y = (p: Point) => 133 - p[1] * 22

export function RouterPlot({
  cluster,
  bank,
  decision,
}: {
  cluster?: ClusterStep
  bank: readonly PrototypeEntry[]
  decision?: ReturnType<typeof routeSample>
}) {
  return (
    <figure className="training-plot">
      <svg
        viewBox="0 0 240 149"
        role="img"
        aria-label={
          cluster
            ? cluster.label
            : decision
              ? 'Saved centroids and the new routing sample'
              : 'Centroids grouped by saved support'
        }
      >
        {[26, 52, 78, 104, 130].map((y) => (
          <path
            key={y}
            d={`M 12 ${y} H 230`}
            stroke="#273241"
            strokeDasharray="2 4"
          />
        ))}
        <path d="M 12 10 V 136 H 230" fill="none" stroke="#47586e" />
        {cluster ? (
          <>
            {cluster.points.map((p, i) => {
              const assignment = cluster.assignments[i]
              const center =
                assignment === undefined
                  ? undefined
                  : cluster.centers[assignment]
              const color =
                assignment === undefined
                  ? '#8798ac'
                  : palette[assignment % palette.length]
              return (
                <g key={i}>
                  {center && (
                    <line
                      x1={x(p)}
                      y1={y(p)}
                      x2={x(center)}
                      y2={y(center)}
                      stroke={color}
                      opacity=".34"
                    />
                  )}
                  <circle
                    cx={x(p)}
                    cy={y(p)}
                    r="3.4"
                    stroke="#0b0f15"
                    strokeWidth=".75"
                    fill={color}
                  />
                </g>
              )
            })}
            {cluster.centers.map((point, index) => (
              <rect
                key={index}
                x={x(point) - 4}
                y={y(point) - 4}
                width="8"
                rx="1.5"
                height="8"
                fill={palette[index % palette.length]}
                stroke="#fff"
              />
            ))}
          </>
        ) : (
          <>
            {bank.flatMap((entry, group) =>
              entry.centers.map((point, index) => (
                <rect
                  key={`${entry.task}:${index}`}
                  x={x(point) - 4}
                  y={y(point) - 4}
                  width="8"
                  rx="1.5"
                  height="8"
                  fill={palette[group % palette.length]}
                />
              )),
            )}
            {decision && (
              <>
                {decision.ranking.map(({ entry, best }) => (
                  <g key={entry.task}>
                    <line
                      x1={x(best.center)}
                      y1={y(best.center)}
                      x2={x(best.adjusted)}
                      y2={y(best.adjusted)}
                      stroke="#e4edf5"
                      strokeWidth="2"
                    />
                    <line
                      x1={x(best.adjusted)}
                      y1={y(best.adjusted)}
                      x2={x(decision.sample)}
                      y2={y(decision.sample)}
                      stroke={
                        entry === decision.winner.entry
                          ? colors.cyan
                          : '#97a6ba'
                      }
                      strokeDasharray="3 4"
                      strokeWidth={
                        entry === decision.winner.entry ? 1.85 : 0.85
                      }
                    />
                  </g>
                ))}
                <circle
                  cx={x(decision.sample)}
                  cy={y(decision.sample)}
                  r="5"
                  fill="#fff"
                />
              </>
            )}
          </>
        )}
      </svg>
      <figcaption>
        {cluster
          ? `${cluster.label}. Squares are centers.`
          : decision
            ? 'White point is the new sample. Dashed lines show each support’s nearest adjusted centroid.'
            : 'Cyan squares are Task A’s centroids. Amber squares are Task B’s centroids.'}
      </figcaption>
    </figure>
  )
}
