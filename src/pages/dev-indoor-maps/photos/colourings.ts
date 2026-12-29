/** What the colours of the photos on the map and in the list can tell, and which of them are hidden. No DOM. */
import type { GroundHeight } from '../campusGround'
import {
  BETWEEN,
  BY_HAND,
  isMatched,
  sideOf,
  sides,
  stateOf,
  states,
  type LibraryPhoto,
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

/** A band of heights, up to `under` metres. */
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
const bandOf = (bands: readonly Band[], height: number) => bands.find(({ under }) => height < under)!.id
const NO_HEIGHT = '#9ca3af'
const from = (bands: readonly Band[], more: Record<string, [name: string, colour: string]>) => {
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
}
export const colouringNames = {
  side: 'Indoors or outdoors',
  state: 'How well it is placed',
  sea: 'Height above sea level',
  ground: 'Height above the ground, outdoors',
} as const
export type Colouring = keyof typeof colouringNames

export function coloursFor(colouring: Colouring, ground?: GroundHeight): PhotoColours {
  if (colouring === 'side') return { names: sides, colours: sideColours, of: sideOf }
  if (colouring === 'state') return { names: states, colours: stateColours, of: stateOf }
  if (colouring === 'sea')
    return {
      ...from(SEA, { none: ['No place yet', NO_HEIGHT] }),
      of: ({ camera }) => (camera ? bandOf(SEA, camera.altitudeMeters) : 'none'),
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
