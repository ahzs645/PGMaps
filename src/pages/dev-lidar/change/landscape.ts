import { eventAt, binaryGrid, type EventGrid } from '@/lib/geo/observationGrid'
import { localFrame, type Position } from '@/lib/geo/sceneCamera'
import type { Site, View } from './surveys'

export const observations = [
  ['2018', '2018-07-21', 'NAIP'],
  ['2018-07-24', '2018-07-24', 'Sentinel-2'],
  ['2018-09-27', '2018-09-27', 'Sentinel-2'],
  ['2020-06-23', '2020-06-23', 'Sentinel-2'],
  ['2020', '2020-07-10', 'NAIP'],
  ['2021-06-18', '2021-06-18', 'Sentinel-2'],
  ['2021-09-21', '2021-09-21', 'Sentinel-2'],
  ['2022-07-13', '2022-07-13', 'Sentinel-2'],
  ['2022', '2022-07-19', 'NAIP'],
].map(([id, date, source]) => ({
  id,
  date,
  source,
  tick:
    (source === 'NAIP' ? 'Air ' : date.slice(5, 7) === '09' ? 'Sep ' : date.slice(5, 7) === '06' ? 'Jun ' : 'Jul ') +
    date.slice(2, 4),
  label:
    new Date(date + 'T12:00:00Z').toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }) +
    ' · ' +
    source,
}))
export function imageOf(v: View) {
  return v.image ?? (v.flight === 0 ? '2018' : '2022')
}
export function observation(v: View) {
  return observations.find((o) => o.id === imageOf(v))!
}
export function withImage(v: View, id: string): View {
  return { ...v, image: id, flight: id < '2021-07' ? 0 : 1, surface: v.surface === 'photo' ? 'photo' : 'landscape' }
}
type Cell = [number, number, number, number]
type Mask<T, G> = { mask: T; grid: G; cells: Cell[]; valid: number; candidates: number }
type Study<T, G> = { infrared: T[]; site: Position; photo: Record<string, T>; masks: Mask<T, G>[] }
type Score = { day: string; holdout: string; before: number[]; after: number[] }
type Data<T, G, S> = {
  center: Position
  epochs: { ground: S; trees: S }[]
  tiles: Record<Site, Study<T, G>>
  sparse: Record<string, T>
  images: Record<string, T>
  scores: Score[]
  fire: Omit<EventGrid, 'days' | 'error'> & { days: G; error: T }
}
export type Landscape = Data<Uint8Array, Uint16Array, Int16Array> & { localFire: Uint16Array }
type Raw = Data<string, string, string>
export function decodeLandscape(d: Raw): Landscape {
  if (d.epochs.length !== 2 || d.fire.width * d.fire.height !== 84000) throw Error('Unexpected landscape dimensions')
  const tiles = {} as Landscape['tiles']
  for (const [key, v] of Object.entries(d.tiles)) {
    tiles[key as Site] = {
      site: v.site,
      infrared: v.infrared.map((x) => binaryGrid(x, 40000, 'byte')),
      photo: Object.fromEntries(Object.entries(v.photo).map(([year, p]) => [year, binaryGrid(p, 120000, 'byte')])),
      masks: v.masks.map((s) => ({
        ...s,
        mask: binaryGrid(s.mask, 40000, 'byte'),
        grid: binaryGrid(s.grid, 40000, 'unsigned'),
      })),
    }
  }
  const fire = {
    ...d.fire,
    days: binaryGrid(d.fire.days, 84000, 'unsigned'),
    error: binaryGrid(d.fire.error, 84000, 'byte'),
  }
  const frame = localFrame(d.center)
  const localFire = Uint16Array.from({ length: 241 ** 2 }, (_, k) => {
    const p = frame.point((k % 241) * 8 - 960, Math.floor(k / 241) * 8 - 960)
    return eventAt(fire, p.lng, p.lat)?.day ?? 0
  })
  return {
    ...d,
    tiles,
    sparse: Object.fromEntries(
      Object.entries(d.sparse).map(([year, data]) => [year, binaryGrid(data, 241 ** 2, 'byte')]),
    ),
    images: Object.fromEntries(
      observations.map(({ id }) => [id, binaryGrid(d.images[id], 241 ** 2 * (id.length === 4 ? 3 : 4), 'byte')]),
    ),
    epochs: d.epochs.map((s) => ({
      ground: binaryGrid(s.ground, 241 ** 2, 'short'),
      trees: binaryGrid(s.trees, atob(s.trees).length / 2, 'short'),
    })),
    fire,
    localFire,
  }
}
