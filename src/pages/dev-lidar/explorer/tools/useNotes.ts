import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SceneCamera } from '@pgmaps/geo-toolkit/visualizations/react'
import type { Coordinates } from '../cloud'
import type { SceneController } from '../useScene'
import { cameraFor, HOLD_MS, NOTE_LIMITS, notesKey, parseNotes, sceneTour, serializeNotes, type Stop } from './notes'

const STORE = 'pgmaps.lidarNotes.'

/** Notes pinned in the scene and the tour through them. They stay in this browser unless they are saved to a file. */
export function useNotes(c: SceneController) {
  const { cloud, s, camera, patch, setCamera } = c
  const key = STORE + notesKey(cloud)
  const [stops, setStops] = useState<Stop[]>(() => {
    try {
      const saved = localStorage.getItem(key)
      return saved ? parseNotes(cloud, saved) : []
    } catch {
      return []
    }
  })
  const [error, setError] = useState('')
  const [active, setActive] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [tour, setTour] = useState<{ ms: number; playing: boolean } | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  // Numbered on from whatever was saved.
  const made = useRef(stops.length)

  const change = (next: Stop[]) => {
    setStops(next)
    try {
      if (next.length) localStorage.setItem(key, serializeNotes(cloud, next))
      else localStorage.removeItem(key)
      setError('')
    } catch {
      setError('This browser could not keep the notes. Save them to a file.')
    }
  }
  const span = () => {
    const { clientWidth = 0, clientHeight = 0 } = stage.current ?? {}
    return Math.max(50, Math.min(clientWidth, clientHeight) || 600)
  }
  const view = () => ({ ...camera, projection: s.projection, span: span() })
  const timeline = useMemo(
    () => (stops.length ? sceneTour(stops, !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) : null),
    [stops],
  )
  const look = useCallback(
    (saved: Stop['camera']) => {
      setCamera(cameraFor(saved, span()))
      patch({ projection: saved.projection })
    },
    [patch, setCamera],
  )
  const seek = useCallback(
    (ms: number, playing: boolean) => {
      if (!timeline) return
      const at = Math.min(timeline.durationMs, Math.max(0, ms))
      look(timeline.poseAt(at))
      setActive(stops[timeline.stopAt(at)].id)
      setTour({ ms: at, playing: playing && at < timeline.durationMs })
    },
    [look, stops, timeline],
  )
  const playing = !!tour?.playing
  const ms = useRef(0)
  const frame = useRef(0)
  useEffect(() => {
    ms.current = tour?.ms ?? 0
  }, [tour])
  useEffect(() => {
    if (!playing) return
    const start = performance.now() - ms.current
    frame.current = requestAnimationFrame(function step(now) {
      frame.current = requestAnimationFrame(step)
      seek(now - start, true)
    })
    return () => cancelAnimationFrame(frame.current)
  }, [playing, seek])

  const insert = (at: Coordinates | null) => {
    setAdding(false)
    if (stops.length >= NOTE_LIMITS.stops) return setError('A plot can have at most ' + NOTE_LIMITS.stops + ' notes.')
    const stop: Stop = { id: 'new-' + made.current++, title: '', text: '', at, camera: view(), holdMs: HOLD_MS }
    change([...stops, stop])
    setActive(stop.id)
  }
  return {
    stage,
    stops,
    error,
    active,
    adding,
    tour: tour && timeline && { ...tour, durationMs: timeline.durationMs, starts: timeline.starts },
    /** Wait for a click on the return that the next note is about. */
    setAdding,
    /** Pin a note there, or with null keep only the view. */
    insert,
    /** Show a stop, or with null put its text away. */
    show(id: string | null) {
      setTour(null)
      setAdding(false)
      setActive(id)
      const stop = stops.find((one) => one.id === id)
      if (stop) look(stop.camera)
    },
    edit: (id: string, changes: Partial<Omit<Stop, 'id'>>) =>
      change(stops.map((stop) => (stop.id === id ? { ...stop, ...changes } : stop))),
    /** The view on the screen becomes the stop's own. */
    retake: (id: string) => change(stops.map((stop) => (stop.id === id ? { ...stop, camera: view() } : stop))),
    move(id: string, by: 1 | -1) {
      const from = stops.findIndex((stop) => stop.id === id)
      if (from < 0 || from + by < 0 || from + by >= stops.length) return
      const next = [...stops]
      next.splice(from + by, 0, ...next.splice(from, 1))
      change(next)
    },
    remove(id: string) {
      setTour(null)
      setActive(null)
      change(stops.filter((stop) => stop.id !== id))
    },
    seek,
    stop: () => setTour(null),
    /** The person took the camera. The tour waits where it is. */
    steer(next: SceneCamera | ((old: SceneCamera) => SceneCamera)) {
      // Before the next step of the tour, which would take the camera back.
      cancelAnimationFrame(frame.current)
      if (playing) setTour((now) => now && { ...now, playing: false })
      setCamera(next)
    },
    close() {
      setTour(null)
      setAdding(false)
      setActive(null)
    },
    file: () => new Blob([serializeNotes(cloud, stops)], { type: 'application/json' }),
    async open(file: File) {
      try {
        const read = parseNotes(cloud, await file.text())
        made.current = Math.max(made.current, read.length)
        setTour(null)
        setActive(null)
        change(read)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'The notes could not be read.')
      }
    },
  }
}
export type Notes = ReturnType<typeof useNotes>
