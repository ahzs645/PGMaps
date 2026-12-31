/** What the page shows of a trip: the figures at the top and what the map draws. Kept in this browser. Pure. */
import type { TripOptions, Vehicle } from '@/lib/tripOptions/model'
import { tripJourneys, tripStations } from '@/lib/tripOptions/places'

export const FIGURES = [
  { id: 'total', label: 'Total' },
  { id: 'remaining', label: 'Still to pay' },
  { id: 'day', label: 'A day' },
  { id: 'person', label: 'Each person' },
  { id: 'paid', label: 'Paid so far' },
  { id: 'travel', label: 'Travel time' },
] as const
export type Figure = (typeof FIGURES)[number]['id']

export const LAYERS = [
  { id: 'train', label: 'Train routes' },
  { id: 'bus', label: 'Bus routes' },
  { id: 'boat', label: 'Boat routes' },
  { id: 'car', label: 'Other rides' },
  { id: 'walk', label: 'Walks' },
  { id: 'station', label: 'Stations' },
  { id: 'sight', label: 'Seen on the way' },
] as const
export type Layer = (typeof LAYERS)[number]['id']

export interface Display {
  figures: Figure[]
  /** What the map leaves out. A layer nobody turned off is on. */
  hidden: Layer[]
}
export const DISPLAY: Display = { figures: ['total', 'remaining', 'day'], hidden: [] }

/** What was kept, without anything this version does not know. */
export function readDisplay(kept: string | null): Display {
  try {
    const { figures, hidden } = JSON.parse(kept ?? '') as Partial<Record<keyof Display, unknown>>
    const known = <T extends string>(all: readonly { id: T }[], value: unknown, otherwise: T[]) =>
      Array.isArray(value) ? all.map(({ id }) => id).filter((id) => value.includes(id)) : otherwise
    return {
      figures: known(FIGURES, figures, DISPLAY.figures),
      hidden: known(LAYERS, hidden, DISPLAY.hidden),
    }
  } catch {
    return DISPLAY
  }
}

/** With one turned on or off. Figures keep the order of the list. */
export const withFigure = (display: Display, id: Figure, on: boolean): Display => ({
  ...display,
  figures: FIGURES.map((figure) => figure.id).filter((other) => (other === id ? on : display.figures.includes(other))),
})
export const withLayer = (display: Display, id: Layer, on: boolean): Display => ({
  ...display,
  hidden: [...display.hidden.filter((other) => other !== id), ...(on ? [] : [id])],
})

/** A ride that does not say what it is goes by rail. */
export const layerOf = (vehicle: Vehicle | undefined): Layer =>
  vehicle === undefined || vehicle === 'train' || vehicle === 'tram'
    ? 'train'
    : vehicle === 'bus' || vehicle === 'boat'
      ? vehicle
      : 'car'

/** The layers this trip has anything for. */
export function layersOf(trip: TripOptions): { id: Layer; label: string }[] {
  const used = new Set<Layer>()
  for (const { steps } of tripJourneys(trip))
    for (const { mode, vehicle, path } of steps)
      if (path !== undefined && mode !== 'wait') used.add(mode === 'walk' ? 'walk' : layerOf(vehicle))
  if (tripStations(trip).length) used.add('station')
  if (trip.sights?.length) used.add('sight')
  return LAYERS.filter(({ id }) => used.has(id))
}
