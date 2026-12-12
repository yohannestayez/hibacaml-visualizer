import { useEffect, useRef } from 'react'
import gsap from 'gsap'
import {
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Compass,
  Workflow,
  GraduationCap,
} from 'lucide-react'
import { MathInline } from '@/components/math/Math'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { lateralBreakdown, stepInference } from '@/data/inference'
import type { Mode } from '@/data/preview-sequences'
import { stepTraining, trainingChapters } from '@/data/training/replay'
import { shapeMath } from '@/model/notation'
import { connectPlayback } from '@/store/playback-driver'
import { useInference } from '@/store/use-inference'
import { useTraining } from '@/store/use-training'
import { useWorkspace, workspaceStore } from '@/store/use-workspace'
import { playbackSpeeds, type PlaybackSpeed } from '@/store/workspace-store'

const modes: { value: Mode; label: string; icon: typeof Compass }[] = [
  { value: 'explore', label: 'Explore', icon: Compass },
  { value: 'inference', label: 'Inference', icon: Workflow },
  { value: 'training', label: 'Training', icon: GraduationCap },
]

export function Timeline() {
  const mode = useWorkspace((state) => state.mode)
  const { position, isPlaying, speed } = useWorkspace((state) => state.timeline)
  const selected = useWorkspace((state) => state.selectedNodeId)
  const view = useWorkspace((state) => state.view)
  const tour = useWorkspace((state) => state.tour)
  const { inference, phase, complete } = useInference()
  const { run, main, at, detail } = useTraining()
  const { setMode, seek, step, togglePlayback, setSpeed } =
    workspaceStore.getState()
  const steps =
    inference?.phases ??
    run?.frames.map(({ event, start }) => ({
      id: event.id,
      label: event.label,
      start,
    })) ??
    []
  const active = phase?.id ?? main?.event.id
  const unavailable = steps.length === 0
  const events = useRef<HTMLDivElement>(null)
  const column =
    view.kind === 'column'
      ? view.columnId
      : selected
        ? inference?.columnByNode.get(selected)?.id
        : undefined
  const breakdown =
    phase?.id === 'lateral' && inference
      ? lateralBreakdown(inference, column)
      : null
  const previous = inference
    ? stepInference(inference, position, -1)
    : run
      ? stepTraining(run, position, -1)
      : undefined
  const next = inference
    ? stepInference(inference, position, 1)
    : run
      ? stepTraining(run, position, 1)
      : undefined
  const chapter = main?.event.chapter
  const epoch = main?.event.epoch
  const chapters =
    run?.frames.filter(({ event }, index) => {
      const prior = run.frames[index - 1]?.event
      return (
        !prior || event.chapter !== prior.chapter || event.epoch !== prior.epoch
      )
    }) ?? []

  useEffect(() => connectPlayback(workspaceStore, gsap.ticker), [])
  useEffect(() => {
    const row = events.current
    const current = row?.querySelector('[aria-current="step"]')
    if (row && current instanceof HTMLElement) {
      const left = current.offsetLeft - row.offsetLeft
      if (
        left < row.scrollLeft ||
        left + current.offsetWidth > row.scrollLeft + row.clientWidth
      )
        row.scrollLeft = Math.max(0, left - row.clientWidth / 3)
    }
  }, [active])

  return (
    <footer
      className="timeline"
      data-mode={mode}
      data-tour={!!tour || undefined}
      aria-label="Timeline"
    >
      <div className="timeline-controls">
        <div className="segmented mode-control" role="group" aria-label="Mode">
          {modes.map(({ value, label, icon: Icon }) => (
            <Button
              key={value}
              type="button"
              size="sm"
              variant="ghost"
              aria-pressed={mode === value}
              onClick={() => setMode(value)}
            >
              <Icon aria-hidden="true" />
              {label}
            </Button>
          ))}
        </div>
        {mode === 'explore' ? (
          <div className="explore-legend" aria-label="Scene legend">
            <span>
              <i />
              Active column
            </span>
            <span>
              <i />
              Outside support
            </span>
            <span>
              <i />
              Control
            </span>
          </div>
        ) : (
          <>
            <div className="transport" role="group" aria-label="Playback">
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label="Previous step"
                disabled={previous === undefined}
                onClick={() => step(-1)}
              >
                <SkipBack />
              </Button>
              {!tour && (
                <Button
                  type="button"
                  size="icon-sm"
                  className="play-button"
                  aria-label={
                    isPlaying
                      ? 'Pause'
                      : detail
                        ? 'Resume training run'
                        : 'Play'
                  }
                  disabled={unavailable}
                  onClick={togglePlayback}
                >
                  {isPlaying ? <Pause /> : <Play />}
                </Button>
              )}
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label="Next step"
                disabled={next === undefined}
                onClick={() => step(1)}
              >
                <SkipForward />
              </Button>
            </div>
            <div className="timeline-progress">
              <div className="timeline-ticks" aria-hidden="true">
                {steps.map(({ id, start }) => (
                  <i
                    key={id}
                    data-current={id === active}
                    style={{ left: start * 100 + '%' }}
                  />
                ))}
              </div>
              <Slider
                value={[Math.round(position * 1000)]}
                min={0}
                max={1000}
                disabled={unavailable}
                thumbLabel="Timeline position"
                thumbValueText={
                  phase
                    ? `${phase.label}, ${Math.round(position * 100)}%`
                    : main?.event.label
                }
                onValueChange={([value]) => seek(value / 1000)}
              />
            </div>
            <label className="speed-control">
              <span className="sr-only">Playback speed</span>
              <select
                value={speed}
                disabled={unavailable}
                onChange={(event) => {
                  const value = Number(event.currentTarget.value)
                  const speed = playbackSpeeds.find(
                    (entry): entry is PlaybackSpeed => entry === value,
                  )
                  if (speed !== undefined) setSpeed(speed)
                }}
              >
                {playbackSpeeds.map((value) => (
                  <option key={value} value={value}>
                    {value}×
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>
      {run && !tour && (
        <div className="training-chapters">
          <div
            className="training-jumps"
            role="group"
            aria-label="Training chapters"
          >
            {chapters.map(({ event, start }) => (
              <button
                key={event.id}
                type="button"
                aria-current={
                  event.chapter === chapter && event.epoch === epoch
                    ? 'step'
                    : undefined
                }
                onClick={() => {
                  if (event.chapter !== 'epochs' && view.kind === 'column')
                    workspaceStore.getState().openNetwork()
                  seek(start)
                }}
              >
                {event.epoch
                  ? `Epoch ${event.epoch}`
                  : trainingChapters[event.chapter]}
              </button>
            ))}
          </div>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => {
              const { setPanelOpen } = workspaceStore.getState()
              if (window.matchMedia('(max-width: 1023px)').matches)
                setPanelOpen('leftOpen', false)
              setPanelOpen('rightOpen', true)
              requestAnimationFrame(() =>
                document.getElementById('training-event-heading')?.focus(),
              )
            }}
          >
            Training details
          </Button>
        </div>
      )}
      {mode !== 'explore' && (
        <div
          className="timeline-events"
          ref={events}
          aria-label="Illustrative sequence"
        >
          {steps.map(({ id, label, start }) => (
            <button
              key={id}
              type="button"
              aria-current={id === active ? 'step' : undefined}
              onClick={() => seek(start)}
            >
              <span aria-hidden="true" />
              {label}
            </button>
          ))}
          {unavailable && (
            <p>
              {mode === 'inference'
                ? 'Forward-pass walkthrough unavailable for this graph.'
                : 'Training replay unavailable for this graph.'}
            </p>
          )}
        </div>
      )}
      {phase && !tour && (
        <div
          className="timeline-caption"
          role="status"
          aria-atomic="true"
          data-phase={phase.id}
        >
          <div className="timeline-caption-heading">
            <strong>{complete ? 'Pass complete' : phase.label}</strong>
            <span>Illustrative forward pass</span>
          </div>
          <p>{phase.caption}</p>
          <div className="timeline-shapes">
            {phase.shapes.map(({ label, axes }) => (
              <span className="timeline-shape" key={label}>
                <span>{label}</span>
                <MathInline value={shapeMath(axes)} />
              </span>
            ))}
            {breakdown && <strong>{breakdown}</strong>}
          </div>
        </div>
      )}
      {main && at && !tour && (
        <div
          className="timeline-caption training-caption"
          role="status"
          aria-atomic="true"
          data-training-event={at.event.id}
        >
          <div className="timeline-caption-heading">
            <strong>{at.event.label}</strong>
            <span>
              Illustrative ·{' '}
              {epoch
                ? `Epoch ${epoch}${main.event.batch ? ` · Batch ${main.event.batch}` : ''}`
                : trainingChapters[main.event.chapter]}
            </span>
          </div>
          <p>{at.event.caption}</p>
          {detail && <small>Run paused for detail</small>}
        </div>
      )}
      {tour && (phase || main) && (
        <p className="tour-timeline-event" role="status">
          {detail && 'Detail replay · '}
          {at?.event.label ?? phase?.label}
        </p>
      )}
    </footer>
  )
}
