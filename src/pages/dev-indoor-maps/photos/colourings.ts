/** What the colours of the photos on the map and in the list can tell, and which of them are hidden. No DOM. */
import type { GroundHeight } from '../campusGround'
import {
  BETWEEN,
  BY_HAND,
  compass,
  compassOf,
  isMatched,
  sideOf,
  sides,
  stateOf,
  states,
  type LibraryPhoto,
  type PhotoCamera,
  type PhotoSide,
  type PhotoState,
} from './library'

export const stateColours: Record<PhotoState, string> = {
  checked: '#15803d',
  good: '#2563eb',
  rough: '#d97706',
  phone: '#9333ea',
  area: '#6b7280',
  none: '#9ca3af',
  cannot: '#57534e',
}
const sideColours: Record<PhotoSide, string> = { outdoors: '#2563eb', indoors: '#d97706', unknown: '#6b7280' }

/** A band of numbers, up to `under`: metres, degrees or megapixels. */
interface Band {
  id: string
  under: number
  name: string
  colour: string
}
/** Metres over the sea: campus goes from about 752 to 778. */
const SEA: readonly Band[] = [
  { id: '1', under: 756, name: 'Under 756 m', colour: '#440154' },
  { id: '2', under: 760, name: '756 to 760 m', colour: '#443983' },
  { id: '3', under: 764, name: '760 to 764 m', colour: '#31688e' },
  { id: '4', under: 768, name: '764 to 768 m', colour: '#21918c' },
  { id: '5', under: 772, name: '768 to 772 m', colour: '#35b779' },
  { id: '6', under: 776, name: '772 to 776 m', colour: '#90d743' },
  { id: '7', under: Infinity, name: '776 m and over', colour: '#eab308' },
]
/** Metres over the ground under the camera. Someone who stands on it holds a phone between one and two. */
const GROUND: readonly Band[] = [
  { id: '1', under: 1, name: 'Under 1 m', colour: '#443983' },
  { id: '2', under: 2.5, name: '1 to 2.5 m, standing', colour: '#21918c' },
  { id: '3', under: 5, name: '2.5 to 5 m, a terrace or bank', colour: '#90d743' },
  { id: '4', under: 12, name: '5 to 12 m', colour: '#f59e0b' },
  { id: '5', under: Infinity, name: '12 m and over', colour: '#dc2626' },
]
/** Megapixels. */
const SIZE: readonly Band[] = [
  { id: '1', under: 1, name: 'Under 1 MP', colour: '#dc2626' },
  { id: '2', under: 5, name: '1 to 5 MP', colour: '#f59e0b' },
  { id: '3', under: 11, name: '5 to 11 MP', colour: '#90d743' },
  { id: '4', under: 20, name: '11 to 20 MP', colour: '#21918c' },
  { id: '5', under: Infinity, name: '20 MP and over', colour: '#443983' },
]
/** Degrees up from level. Level is the grey middle of two hues. */
const TILT: readonly Band[] = [
  { id: '1', under: -20, name: 'Down, over 20°', colour: '#1e3a8a' },
  { id: '2', under: -5, name: 'Down, 5 to 20°', colour: '#3b82f6' },
  { id: '3', under: 5, name: 'Level, within 5°', colour: '#78716c' },
  { id: '4', under: 20, name: 'Up, 5 to 20°', colour: '#f59e0b' },
  { id: '5', under: Infinity, name: 'Up, 20° and over', colour: '#b91c1c' },
]
/** Degrees that the picture takes in from side to side. */
const LENS: readonly Band[] = [
  { id: '1', under: 40, name: 'Under 40°, zoomed in', colour: '#440154' },
  { id: '2', under: 55, name: '40 to 55°', colour: '#31688e' },
  { id: '3', under: 65, name: '55 to 65°', colour: '#21918c' },
  { id: '4', under: 80, name: '65 to 80°', colour: '#90d743' },
  { id: '5', under: Infinity, name: '80° and over, wide', colour: '#f59e0b' },
]
/** Degrees that the camera leans to either side. */
const ROLL: readonly Band[] = [
  { id: '1', under: 1, name: 'Straight, within 1°', colour: '#443983' },
  { id: '2', under: 3, name: '1 to 3°', colour: '#21918c' },
  { id: '3', under: 6, name: '3 to 6°', colour: '#90d743' },
  { id: '4', under: 12, name: '6 to 12°', colour: '#f59e0b' },
  { id: '5', under: Infinity, name: '12° and over', colour: '#dc2626' },
]
/** Percent of the picture's width that its middle lies beside the lens's: a crop, or a building kept upright. */
const SHIFT: readonly Band[] = [
  { id: '1', under: 0.05, name: 'None', colour: '#443983' },
  { id: '2', under: 5, name: 'Under 5% of the width', colour: '#21918c' },
  { id: '3', under: 15, name: '5 to 15%', colour: '#f59e0b' },
  { id: '4', under: Infinity, name: '15% and over', colour: '#dc2626' },
]
/** Round the colour circle once, so that north-west is as close to north as north-east is. */
const DIRECTION = ['#2563eb', '#0891b2', '#16a34a', '#ca8a04', '#ea580c', '#dc2626', '#db2777', '#7c3aed']

const bandOf = (bands: readonly Band[], value: number) => bands.find(({ under }) => value < under)!.id
const NO_HEIGHT = '#9ca3af'
/** Lighter than the middle of the tilts. */
const NO_PLACE = '#d6d3d1'
const PANORAMA = '#44403c'
const from = (bands: readonly Band[], more: Record<string, [name: string, colour: string]> = {}) => {
  const all = [
    ...bands.map(({ id, name, colour }) => [id, name, colour]),
    ...Object.entries(more).map(([id, [name, colour]]) => [id, name, colour]),
  ]
  return {
    names: Object.fromEntries(all.map(([id, name]) => [id, name])),
    colours: Object.fromEntries(all.map(([id, , colour]) => [id, colour])),
  }
}

/**
 * Metres that an outdoor photo was taken over the ground. None where its height is only taken to be that of someone who
 * stands there: by the phone's place, by hand, or between the photos beside it.
 */
export function overGround(photo: LibraryPhoto, ground?: GroundHeight): number | undefined {
  const { camera, level, how } = photo
  if (!camera || level !== 'outdoors' || !isMatched(photo) || how === BY_HAND || how === BETWEEN) return
  const under = ground?.([camera.lng, camera.lat])
  return under == null ? undefined : camera.altitudeMeters - under
}

export interface PhotoColours {
  names: Record<string, string>
  colours: Record<string, string>
  of: (photo: LibraryPhoto) => string
  /** The number itself, for the list. */
  say?: (photo: LibraryPhoto) => string | undefined
}
/** Of the camera of a flat photo. A panorama looks all round, from no angle and through no lens. */
function ofCamera(
  { names, colours }: Pick<PhotoColours, 'names' | 'colours'>,
  value: (camera: PhotoCamera) => string,
  say: (camera: PhotoCamera) => string,
): PhotoColours {
  return {
    names: { ...names, pano: 'Panorama, all round', none: 'No place yet' },
    colours: { ...colours, pano: PANORAMA, none: NO_PLACE },
    of: ({ camera, pano }) => (!camera ? 'none' : pano ? 'pano' : value(camera)),
    say: ({ camera, pano }) => (camera && !pano ? say(camera) : undefined),
  }
}
const directions = {
  names: Object.fromEntries(compass.map((name) => [name, name[0].toUpperCase() + name.slice(1)])),
  colours: Object.fromEntries(compass.map((name, i) => [name, DIRECTION[i]])),
}
const facing = ({ bearing }: PhotoCamera) => ((bearing % 360) + 360) % 360
const shiftOver = ({ shiftX = 0, shiftY = 0 }: PhotoCamera) => 100 * Math.hypot(shiftX, shiftY)
const megapixels = ({ width, height }: LibraryPhoto) => (width && height ? (width * height) / 1e6 : undefined)

export const colouringNames = {
  side: 'Indoors or outdoors',
  state: 'How well it is placed',
  sea: 'Height above sea level',
  ground: 'Height above the ground, outdoors',
  direction: 'Direction it faces',
  tilt: 'Tilt, up or down',
  roll: 'Roll, leaning to a side',
  lens: 'Lens, how wide',
  shift: 'Lens shift',
  size: 'Resolution',
} as const
export type Colouring = keyof typeof colouringNames

export function coloursFor(colouring: Colouring, ground?: GroundHeight): PhotoColours {
  if (colouring === 'side') return { names: sides, colours: sideColours, of: sideOf }
  if (colouring === 'state') return { names: states, colours: stateColours, of: stateOf }
  if (colouring === 'direction')
    return ofCamera(
      directions,
      (camera) => compass[compassOf(facing(camera))],
      (camera) => `${Math.round(facing(camera)) % 360}°`,
    )
  if (colouring === 'tilt')
    return ofCamera(
      from(TILT),
      ({ pitch }) => bandOf(TILT, pitch),
      ({ pitch }) => (Math.abs(pitch) < 0.5 ? 'level' : `${Math.abs(pitch).toFixed(0)}° ${pitch > 0 ? 'up' : 'down'}`),
    )
  if (colouring === 'roll')
    return ofCamera(
      from(ROLL),
      ({ roll }) => bandOf(ROLL, Math.abs(roll)),
      ({ roll }) => `${Math.abs(roll).toFixed(1)}° roll`,
    )
  if (colouring === 'lens')
    return ofCamera(
      from(LENS),
      ({ hfov }) => bandOf(LENS, hfov),
      ({ hfov }) => `${hfov.toFixed(0)}° wide`,
    )
  if (colouring === 'shift')
    return ofCamera(
      from(SHIFT),
      (camera) => bandOf(SHIFT, shiftOver(camera)),
      (camera) => (shiftOver(camera) < 0.05 ? 'no shift' : `${shiftOver(camera).toFixed(1)}% shift`),
    )
  if (colouring === 'size')
    return {
      ...from(SIZE, { none: ['Not known', NO_HEIGHT] }),
      of: (photo) => {
        const size = megapixels(photo)
        return size === undefined ? 'none' : bandOf(SIZE, size)
      },
      say: (photo) => {
        const size = megapixels(photo)
        return size === undefined ? undefined : `${size.toFixed(size < 10 ? 1 : 0)} MP`
      },
    }
  if (colouring === 'sea')
    return {
      ...from(SEA, { none: ['No place yet', NO_HEIGHT] }),
      of: ({ camera }) => (camera ? bandOf(SEA, camera.altitudeMeters) : 'none'),
      say: ({ camera }) => camera && `${Math.round(camera.altitudeMeters)} m`,
    }
  return {
    ...from(GROUND, {
      none: ['Not measured', NO_HEIGHT],
      indoors: ['Indoors', '#d6d3d1'],
    }),
    of: (photo) => {
      if (sideOf(photo) === 'indoors') return 'indoors'
      const height = overGround(photo, ground)
      return height === undefined ? 'none' : bandOf(GROUND, height)
    },
    say: (photo) => {
      const height = overGround(photo, ground)
      return height === undefined ? undefined : `${height.toFixed(1)} m up`
    },
  }
}

/** What was hidden in the legend of each. */
export type Hidden = Partial<Record<Colouring, readonly string[]>>
export const toggled = (hidden: Hidden, colouring: Colouring, value: string): Hidden => {
  const was = hidden[colouring] ?? []
  return { ...hidden, [colouring]: was.includes(value) ? was.filter((one) => one !== value) : [...was, value] }
}
/** Indoors or outdoors stays hidden whatever the colours show. */
export function onSides(photos: readonly LibraryPhoto[], { side }: Hidden) {
  return side?.length ? photos.filter((photo) => !side.includes(sideOf(photo))) : photos
}
/** The rest is hidden only while its legend is there. */
export function unhidden(
  photos: readonly LibraryPhoto[],
  hidden: Hidden,
  colouring: Colouring,
  { of }: Pick<PhotoColours, 'of'>,
) {
  const off = hidden[colouring] ?? []
  const left = onSides(photos, hidden)
  return off.length && colouring !== 'side' ? left.filter((photo) => !off.includes(of(photo))) : left
}
