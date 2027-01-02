import type { SceneCamera } from '@pgmaps/geo-toolkit/visualizations/react'
import {
  clampHoldMs,
  interpolatePose,
  TOUR_LIMITS,
  TourFileError,
  tourPhaseAt,
  tourTimeline,
  type Tour,
} from '@/lib/mapRecording/tourTimeline'
import type { Cloud, Coordinates } from '../cloud'
import type { ViewState } from '../viewState'

/** The scene's camera, with what it takes to look the same in a window of another size. */
export interface SavedCamera extends SceneCamera {
  projection: ViewState['projection']
  /** Shorter side of the scene in CSS pixels. The camera's pan is counted in the same pixels. */
  span: number
}
/** One stop of the tour: a view, with words for it and, for a note, the place they are about. */
export interface Stop {
  id: string
  title: string
  text: string
  /** Where the note is pinned, in the plot's own metres. Null for a view alone. */
  at: Coordinates | null
  camera: SavedCamera
  holdMs: number
}

export const NOTE_LIMITS = { stops: 100, title: TOUR_LIMITS.maxLabelLength, text: 1000 } as const
export const HOLD_MS = 5000
const MOVE_MS = 2500
const FILE_TYPE = 'pgmaps-scene-notes'

const blend = (a: number, b: number, t: number) => a + (b - a) * t

/** Part of the way from one camera to another, turning the shorter way and crossing the picture at an even speed. */
export function mixCameras(a: SavedCamera, b: SavedCamera, t: number): SavedCamera {
  const turned = (azimuth: number) => ({ lng: 0, lat: 0, pitch: 0, bearing: azimuth })
  const zoom = a.zoom * (b.zoom / a.zoom) ** t
  // While the zoom changes, a metre of the plot is a different length on the screen. Go by metres.
  const across = Math.abs(b.zoom / a.zoom - 1) < 1e-4 ? t : (1 / zoom - 1 / a.zoom) / (1 / b.zoom - 1 / a.zoom)
  const pan = (key: 'panX' | 'panY') =>
    blend(a[key] / (a.zoom * a.span), b[key] / (b.zoom * b.span), across) * zoom * b.span
  return {
    azimuth: interpolatePose(turned(a.azimuth), turned(b.azimuth), t).bearing,
    elevation: blend(a.elevation, b.elevation, t),
    zoom,
    panX: pan('panX'),
    panY: pan('panY'),
    projection: b.projection,
    span: b.span,
  }
}

/** The camera of a saved view for a scene whose shorter side is `span` pixels. */
export function cameraFor(
  { azimuth, elevation, zoom, panX, panY, span: then }: SavedCamera,
  span: number,
): SceneCamera {
  return { azimuth, elevation, zoom, panX: (panX * span) / then, panY: (panY * span) / then }
}

/** The stops as a tour. `still` cuts from one to the next, for people who have asked for less motion. */
export function sceneTour(stops: readonly Stop[], still = false) {
  const tour: Tour<SavedCamera> = {
    stops: stops.map(({ camera, holdMs }) => ({ pose: camera, holdMs, transitionMs: still ? 0 : MOVE_MS })),
  }
  const starts: number[] = []
  let at = 0
  for (const stop of tour.stops) {
    starts.push(at)
    at += stop.holdMs + stop.transitionMs
  }
  return {
    ...tourTimeline(tour, mixCameras),
    /** When each stop is reached. */
    starts,
    /** The stop to describe: the next one once the camera is more than half way there. */
    stopAt(ms: number) {
      const phase = tourPhaseAt(tour, ms)!
      return phase.stopIndex + Number(phase.phase === 'transition' && phase.progress > 0.5)
    },
  }
}

/** Notes belong to one plot, or to the file that was read. */
export const notesKey = (cloud: Cloud) => (cloud.local ? 'file:' + cloud.source : cloud.id)

export const serializeNotes = (cloud: Cloud, stops: readonly Stop[]) =>
  JSON.stringify({ type: FILE_TYPE, version: 1, plot: notesKey(cloud), stops }, null, 2) + '\n'

const words = (value: unknown, most: number) => (typeof value === 'string' ? value.slice(0, most) : '')
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const within = (value: unknown, low: number, high: number) => {
  if (!finite(value)) throw new TourFileError('A note has no complete view.')
  return Math.min(high, Math.max(low, value))
}

function readStop(raw: unknown, index: number): Stop {
  const stop = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const view = (stop.camera && typeof stop.camera === 'object' ? stop.camera : {}) as Record<string, unknown>
  const at = stop.at
  if (at !== null && !(Array.isArray(at) && at.length === 3 && at.every((v) => finite(v) && Math.abs(v) < 1e6)))
    throw new TourFileError('Note ' + (index + 1) + ' has no valid place.')
  return {
    // Ids only tell the notes of one list apart.
    id: 'note-' + index,
    title: words(stop.title, NOTE_LIMITS.title),
    text: words(stop.text, NOTE_LIMITS.text),
    at: at as Coordinates | null,
    camera: {
      azimuth: within(view.azimuth, -360, 360),
      elevation: within(view.elevation, -90, 90),
      zoom: within(view.zoom, 0.5, 30),
      panX: within(view.panX, -1e5, 1e5),
      panY: within(view.panY, -1e5, 1e5),
      projection: view.projection === 'perspective' ? 'perspective' : 'orthographic',
      span: within(view.span, 50, 10000),
    },
    holdMs: clampHoldMs(finite(stop.holdMs) ? stop.holdMs : HOLD_MS),
  }
}

/** Read notes written by `serializeNotes`. Throws `TourFileError` with a reason to show. */
export function parseNotes(cloud: Cloud, text: string): Stop[] {
  if (text.length > TOUR_LIMITS.maxFileLength) throw new TourFileError('The notes file is too large.')
  let read: unknown
  try {
    read = JSON.parse(text)
  } catch {
    // The check below says what is wrong.
  }
  const file = read as Record<string, unknown> | null | undefined
  if (!file || file.type !== FILE_TYPE || !Array.isArray(file.stops))
    throw new TourFileError('This is not a file of scene notes.')
  if (file.version !== 1) throw new TourFileError('These notes were saved by a newer PGMaps.')
  if (file.plot !== notesKey(cloud))
    throw new TourFileError('These notes belong to another plot or file. Open that one first.')
  if (file.stops.length > NOTE_LIMITS.stops)
    throw new TourFileError('A plot can have at most ' + NOTE_LIMITS.stops + ' notes and views.')
  return file.stops.map(readStop)
}
