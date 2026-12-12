import { useEffect, useMemo, useRef } from 'react'
import { Compass, Pause, Play, RotateCcw, X } from 'lucide-react'
import { MathProse } from '@/components/math/Math'
import { Button } from '@/components/ui/button'
import { useWorkspace, workspaceStore } from '@/store/use-workspace'
import { tourCue, tourIsReady, visualPosition } from '@/store/workspace-store'
import { buildTour, tourChapters } from './chapters'

const launcherId = 'start-architecture-tour'

function exitTour() {
  workspaceStore.getState().endTour()
  document.getElementById(launcherId)?.focus()
}

export function TourLaunch() {
  const graph = useWorkspace((state) => state.graph)
  const inference = useWorkspace((state) => state.inference)
  const available = useMemo(
    () => graph && inference && buildTour(graph, inference) !== null,
    [graph, inference],
  )
  const active = useWorkspace((state) => state.tour !== null)
  if (!available) return null

  return (
    <Button
      id={launcherId}
      type="button"
      size="sm"
      variant="ghost"
      aria-label="Walk me through it"
      title="Walk me through it"
      aria-expanded={active}
      aria-controls={active ? 'architecture-tour' : undefined}
      onClick={() => {
        if (active) {
          exitTour()
          return
        }
        const desktop = window.matchMedia('(min-width: 1024px)').matches
        workspaceStore
          .getState()
          .startTour({ leftOpen: desktop, rightOpen: desktop })
      }}
    >
      <Compass aria-hidden="true" />
      <span>Walk me through it</span>
    </Button>
  )
}

export function TourStrip() {
  const tour = useWorkspace((state) => state.tour)
  const stop = tour?.stops[tour.index]
  const leftOpen = useWorkspace((state) => state.panels.leftOpen)
  const playing = useWorkspace(
    (state) =>
      state.tour !== null &&
      (state.timeline.isPlaying || !!state.trainingDetail?.playing),
  )
  const complete = useWorkspace(
    (state) =>
      state.tour !== null &&
      visualPosition(state) >= tourCue(state.tour).clip.end,
  )
  const heading = useRef<HTMLHeadingElement>(null)
  const stopId = stop?.id
  const active = !!stop
  useEffect(() => {
    if (stopId && heading.current) {
      heading.current.parentElement?.scrollTo(0, 0)
      heading.current.focus({ preventScroll: true })
    }
  }, [stopId])

  useEffect(() => {
    if (!active) return
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      exitTour()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [active])

  if (!tour || !stop) return null
  const chapters = tourChapters.filter((chapter) =>
    tour.stops.some(({ chapter: id }) => id === chapter.id),
  )
  const chapterIndex = chapters.findIndex(({ id }) => id === stop.chapter)
  const ready = tourIsReady(tour, leftOpen)
  const last = tour.index === tour.stops.length - 1
  const playbackLabel = playing
    ? 'Pause'
    : complete
      ? 'Replay'
      : 'Play this step'
  const PlaybackIcon = playing ? Pause : complete ? RotateCcw : Play
  const { jumpToTourChapter, moveTour, selectTourCue, togglePlayback } =
    workspaceStore.getState()

  return (
    <section
      className="tour-strip"
      id="architecture-tour"
      aria-label="Guided tour"
    >
      <div className="tour-progress-line" aria-hidden="true">
        <span
          style={{ width: ((tour.index + 1) / tour.stops.length) * 100 + '%' }}
        />
      </div>
      <div className="tour-navigation">
        <label className="tour-picker">
          <span className="sr-only">Tour chapter</span>
          <select
            value={stop.chapter}
            onChange={(event) => {
              const chapter = chapters.find(
                ({ id }) => id === event.currentTarget.value,
              )
              if (chapter) jumpToTourChapter(chapter.id)
            }}
          >
            {chapters.map(({ id, title }, index) => (
              <option value={id} key={id}>
                {index + 1}. {title}
              </option>
            ))}
          </select>
        </label>
        <div className="tour-actions" aria-label="Tour navigation" role="group">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={tour.index === 0}
            onClick={() => moveTour(-1)}
          >
            Back
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={last ? exitTour : () => moveTour(1)}
          >
            {last ? 'Done' : 'Next'}
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            title="Exit tour"
            aria-label="Exit tour"
            onClick={exitTour}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      </div>
      <div className="tour-copy">
        <p className="tour-progress">
          Chapter {chapterIndex + 1} of {chapters.length} · Stop{' '}
          {tour.index + 1} of {tour.stops.length}
        </p>
        <h2 ref={heading} tabIndex={-1}>
          {stop.title}
        </h2>
        <p>{stop.caption}</p>
        <p className="tour-watch">
          <strong>Watch for</strong> {stop.watch}
        </p>
      </div>
      <div className="tour-demonstration">
        {stop.cues.length > 1 && (
          <div
            className="tour-cues"
            role="group"
            aria-label="Demonstrations in this stop"
          >
            {stop.cues.map(({ label }, index) => (
              <Button
                type="button"
                key={label}
                size="xs"
                variant="ghost"
                aria-pressed={tour.cueIndex === index}
                onClick={() => selectTourCue(index)}
              >
                {label}
              </Button>
            ))}
          </div>
        )}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!ready && !playing}
          onClick={togglePlayback}
        >
          <PlaybackIcon aria-hidden="true" />
          {playbackLabel}
        </Button>
        <details className="tour-more" key={stop.id}>
          <summary>More detail</summary>
          <p>
            <MathProse content={stop.details} />
          </p>
        </details>
        {!ready && (
          <span className="tour-waiting" role="status">
            Preparing this view…
          </span>
        )}
      </div>
    </section>
  )
}
