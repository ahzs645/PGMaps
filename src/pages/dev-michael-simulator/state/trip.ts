import { natural, type Habitat } from '../core/habitat'
import { Atom } from 'effect/reactivity'
import * as Effect from 'effect/Effect'
import { freshRun, type Run } from '../core/drive'
import { DEPARTURE } from '../core/trip'

export type Elevations = { at: (lng: number, lat: number) => number; data: Uint8ClampedArray; fine?: Uint16Array }
export type Camera = 'Chase' | 'Driver' | 'Drone' | 'Side'
export type Panel =
  | 'pause'
  | 'kit'
  | 'restart'
  | 'settings'
  | 'scenery'
  | 'controls'
  | 'video'
  | 'match'
  | 'photos'
  | null
export type Hud = {
  habitat: Habitat
  run: Run
  replay: boolean
  playing: boolean
  time: number
  seek: number
  rate: number
  practice: boolean
  map: boolean
  panel: Panel
  sound: boolean
  camera: Camera
  filmCamera: boolean
  reduceMotion: boolean
  video: string
  frameAt: number | null
  mediaURL: string
  duration: number
  cruise: boolean
  touch: boolean
  scaleVideo: boolean
  warning: string
  storage: string
}
export function dashboard(): Hud {
  return {
    run: freshRun(),
    habitat: natural,
    replay: false,
    playing: false,
    time: DEPARTURE,
    seek: 0,
    rate: 1,
    practice: false,
    cruise: false,
    touch: false,
    scaleVideo: false,
    map: false,
    panel: null,
    sound: false,
    camera: 'Chase',
    filmCamera: false,
    reduceMotion: false,
    video: '',
    mediaURL: '',
    frameAt: null,
    duration: 0,
    warning: '',
    storage: '',
  }
}

// The actual pose stays in the animation loop. The UI only needs a snapshot
// while moving or when a command changes the task, mode or inventory.
export const hudAtom = Atom.make<Hud>(dashboard()).pipe(Atom.keepAlive, Atom.withLabel('michael:hud'))
export const gridReaderAtom = Atom.make<{ read: () => Promise<Elevations> }>({
  read: () => Promise.reject(Error('No elevation reader')),
}).pipe(Atom.keepAlive, Atom.withLabel('michael:terrainReader'))
export const gridAtom = Atom.make((get) => {
  const { read } = get(gridReaderAtom)
  return Effect.tryPromise({ try: read, catch: () => Error('Elevation grid unavailable') })
}).pipe(Atom.keepAlive, Atom.withLabel('michael:terrain'))
