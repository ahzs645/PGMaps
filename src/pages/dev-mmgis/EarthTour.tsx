import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { tourFor } from '@/lib/earth/time'
import { assetPath } from '@/lib/earth/archive'
import { downloadBlob } from '@/lib/download'
import { serializeTour, TOUR_LIMITS } from '@/lib/mapRecording/tourTimeline'
import type { Place } from '@/lib/earth/document'
import { cameraPose, errorText, type Earth } from './useEarth'

type Timeline = ReturnType<typeof tourFor>
type Run = { timeline: Timeline; ms: number; applied: number; nextPause: number }
const seconds = (ms: number) => (ms / 1000).toFixed(1) + ' s'

// Only play user-provided, archive-local cues. Never hand the original href to a media element.
function bundledCue(node: Place, href: string) {
  const path = assetPath(node.path, href)
  const bytes = path && node.archive.files.get(path)
  if (!bytes || !/\.(wav|mp3|m4a|ogg|aac)$/i.test(path)) return
  return bytes
}

export function EarthTour({ node, earth }: { node: Place; earth: Earth }) {
  const { map, setPreview, onError } = earth
  const [state, setState] = useState<'ready' | 'playing' | 'paused'>('ready')
  const [position, setPosition] = useState(0)
  const [sound, setSound] = useState(false)
  const run = useRef<Run | undefined>(undefined)
  const { moves, hasSound, durationMs } = useMemo(
    () => ({
      moves: node.steps.filter((step) => step.kind === 'FlyTo' && step.view),
      hasSound: node.steps.some((s) => s.sound && bundledCue(node, s.sound)),
      durationMs: tourFor(node.steps, { lng: 0, lat: 0, pitch: 0, bearing: 0 }, 768).durationMs,
    }),
    [node],
  )
  const height = map?.getContainer().clientHeight || 768
  // The workbench can store pitches through 80°. MapLibre starts at 60°.
  // Only extend the camera for the requested views while this tour is selected.
  const maxPitch = moves.reduce((limit, step) => Math.max(limit, Math.min(80, step.view!.pitch)), 0)
  useEffect(() => {
    if (!map) return
    const previous = map.getMaxPitch()
    if (maxPitch <= previous) return
    map.setMaxPitch(maxPitch)
    return () => {
      if (map.getMaxPitch() === maxPitch) map.setMaxPitch(previous)
    }
  }, [map, maxPitch])
  const canSave = moves.length <= TOUR_LIMITS.maxStops && moves.length > 0

  function startRun() {
    if (!map) return
    map.stop()
    const center = map.getCenter()
    const timeline = tourFor(
      node.steps,
      {
        lng: center.lng,
        lat: center.lat,
        zoom: map.getZoom(),
        pitch: map.getPitch(),
        bearing: map.getBearing(),
        roll: map.getRoll(),
      },
      height,
      (view) => cameraPose(map, view),
    )
    run.current = { timeline, ms: 0, applied: 0, nextPause: 0 }
    return run.current
  }
  function reset() {
    run.current = undefined
    setState('ready')
    setPosition(0)
    setPreview(undefined)
  }
  const { archive, path } = node
  useEffect(() => () => setPreview(undefined), [setPreview])
  function draw(current: Run, ms: number) {
    const timeline = current.timeline
    const pose = timeline.poseAt(ms)
    map?.jumpTo({
      center: [pose.lng, pose.lat],
      zoom: pose.zoom,
      bearing: pose.bearing,
      pitch: pose.pitch,
      roll: pose.roll ?? 0,
    })
    const changes = timeline.changes
    if (ms < current.ms || (current.applied < changes.length && changes[current.applied].at <= ms)) {
      current.applied = changes.findIndex((c) => c.at > ms)
      if (current.applied < 0) current.applied = changes.length
      setPreview(current.applied ? { archive, path, flags: timeline.visibilityAt(ms) } : undefined)
    }
    current.ms = ms
  }

  useEffect(() => {
    const current = run.current
    if (state !== 'playing' || !current || !map) return
    const { timeline } = current
    const start = performance.now() - current.ms
    let frame = 0,
      lastUpdate = -Infinity
    const cues = new Map<number, { audio: HTMLAudioElement; url: string }>()
    const tick = (now: number) => {
      if (run.current !== current) return
      const pause = timeline.pauses[current.nextPause]
      const ms = Math.min(Math.max(0, now - start), timeline.durationMs, pause ?? Infinity)
      draw(current, ms)
      if (ms === pause) {
        current.nextPause++
        setPosition(ms)
        setState('paused')
        return
      }
      if (ms >= timeline.durationMs) {
        reset()
        return
      }
      if (sound)
        timeline.sounds.slice(0, 16).forEach((cue, i) => {
          if (cue.at > ms || cues.has(i)) return
          const bytes = bundledCue(node, cue.href)
          if (!bytes) return
          const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)]))
          const audio = new Audio(url)
          cues.set(i, { audio, url })
          audio.currentTime = (ms - cue.at) / 1000
          void audio.play().catch(() => {
            if (cues.has(i)) onError('A bundled sound could not play.')
          })
        })
      if (now - lastUpdate >= 100) {
        lastUpdate = now
        setPosition(ms)
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      for (const { audio, url } of cues.values()) {
        audio.pause()
        URL.revokeObjectURL(url)
      }
      cues.clear()
    }
    // A move reindexes linked tiles. Keep the original playlist and clock for the running tour.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, state, sound])

  function seek(ms: number) {
    const current = run.current ?? startRun()
    if (!current) return
    current.nextPause = current.timeline.pauses.filter((t) => t <= ms).length
    draw(current, ms)
    setPosition(ms)
    setState('paused')
  }
  return (
    <div className="space-y-2 text-xs">
      <div className="mm-button-row">
        <Button
          size="xs"
          variant="outline"
          disabled={!map || (!moves.length && !durationMs)}
          onClick={() => {
            if (state === 'playing') {
              setPosition(run.current?.ms ?? 0)
              setState('paused')
            } else {
              if (!run.current || run.current.ms >= durationMs) startRun()
              setState('playing')
            }
          }}
        >
          {state === 'playing'
            ? 'Pause tour'
            : state === 'paused'
              ? 'Resume tour'
              : `Play tour · ${moves.length} views`}
        </Button>
        {state !== 'ready' && (
          <Button size="xs" variant="ghost" onClick={reset}>
            Stop tour
          </Button>
        )}
      </div>
      <label className="mm-field">
        Tour position · {seconds(position)} / {seconds(durationMs)}
        <input
          aria-label="Tour position"
          type="range"
          min={0}
          max={durationMs}
          step={1}
          disabled={!map || !durationMs}
          value={position}
          onChange={(e) => seek(e.target.valueAsNumber)}
        />
      </label>
      {hasSound && (
        <label className="mm-check">
          <input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} />
          Play bundled sounds
        </label>
      )}
      <details>
        <summary>Tour steps and export</summary>
        <div className="max-h-48 overflow-auto">
          {node.steps.map((step, i) => (
            <p key={i}>
              {i + 1}. {step.kind} {step.kind === 'FlyTo' ? (step.smooth ? '· smooth' : '· bounce') : ''}{' '}
              {step.ms ? seconds(step.ms) : ''} {!step.supported ? '· preserved only' : ''}
            </p>
          ))}
        </div>
        <p className="mm-help">
          PGMaps JSON keeps camera destinations and waits. Save the Earth file for roll, the opening flight, cues,
          pauses and updates.
        </p>
        <Button
          size="xs"
          variant="outline"
          disabled={!canSave || !map}
          onClick={() => {
            if (!map) return
            try {
              const { stops } = tourFor(node.steps, { lng: 0, lat: 0, pitch: 0, bearing: 0 }, height, (view) =>
                cameraPose(map, view),
              )
              if (stops.some((s) => s.holdMs > TOUR_LIMITS.maxHoldMs))
                throw Error('This tour has a wait too long for PGMaps JSON. Save as KML or KMZ.')
              const json = serializeTour({ name: node.name, stops })
              downloadBlob(new Blob([json], { type: 'application/json' }), 'earth-tour.json')
            } catch (e) {
              onError(errorText(e))
            }
          }}
        >
          Download PGMaps tour
        </Button>
      </details>
    </div>
  )
}
