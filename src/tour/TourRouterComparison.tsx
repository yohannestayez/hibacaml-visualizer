import { supportLabel } from '@/data/training/teacher'
import { RouterPlot } from '@/panels/training/RouterPlot'
import { useWorkspace } from '@/store/use-workspace'

export function TourRouterComparison() {
  const comparison = useWorkspace(
    (state) => state.tour?.stops[state.tour.index].comparison,
  )
  if (!comparison) return null
  const { bank, decision } = comparison
  return (
    <section
      className="training-inspector"
      aria-labelledby="tour-router-heading"
    >
      <p className="training-kicker">Illustrative · Support routing</p>
      <h3 id="tour-router-heading">Compare saved supports</h3>
      <RouterPlot bank={bank} decision={decision} />
      <dl className="tour-router-distances">
        {decision.ranking.map(({ entry, best }) => (
          <div key={entry.checkpoint}>
            <dt>
              {entry.task} · {supportLabel(entry.support)}
            </dt>
            <dd>
              {best.distance.toFixed(3)}
              {entry === decision.winner?.entry ? ' · Chosen' : ''}
            </dd>
          </div>
        ))}
        {decision.margin !== null && (
          <div>
            <dt>Runner-up margin</dt>
            <dd>{(decision.margin * 100).toFixed(1)}%</dd>
          </div>
        )}
      </dl>
    </section>
  )
}
