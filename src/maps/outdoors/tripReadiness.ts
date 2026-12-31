/**
 * Before you go: whether a phone holds what a trip needs with no signal (`docs/outdoors-planner-layers.md`,
 * **Before you go**). It reports what it looked at and what is missing, and never that a trip is safe or
 * that every map is complete. The phone reads its files and settings and passes them in.
 *
 * Pure: no DOM, React Native or network access. `now` is always passed in.
 */
import type { Destination } from '@/lib/fieldNotes/departure'
import { tileId } from '@/lib/fieldNotes/streetTiles'
import { packFreshness } from '@/lib/offlinePacks/expiry'
import type { PackSummary } from '@/lib/offlinePacks/model'
import type { OutdoorsPlan } from './planModel'

/** `check`: something to sort out before leaving. `note`: nothing wrong was found, or it could not be read. */
export type ReadinessState = 'ready' | 'check' | 'note'
export type ReadinessId = 'maps' | 'conditions' | 'camps' | 'dates' | 'location' | 'battery' | 'storage'
export interface ReadinessItem {
  id: ReadinessId
  state: ReadinessState
  title: string
  detail: string
  /** The phone's settings page is where this is put right. */
  settings?: boolean
}

/** One saved street map, read from its archive: the tiles it holds at its deepest zoom. */
export interface SavedStreets {
  name: string
  zoom: number
  tiles: ReadonlySet<number>
}
export interface SavedConditions {
  name: string
  pack: PackSummary
}
export interface PhoneState {
  location: { on: boolean; granted: boolean; precise: boolean; background: boolean }
  /** 0–1, or undefined when the phone does not say. */
  battery?: number
  charging?: boolean
  lowPower?: boolean
  freeBytes?: number
}

export const LOW_BATTERY = 0.8
export const LOW_STORAGE = 1_000_000_000

const list = (names: readonly string[], most = 3) =>
  names.slice(0, most).join(', ') + (names.length > most ? ' and ' + (names.length - most) + ' more' : '')

/** Every place, line and outline of the plan. */
export function planDestinations(plan: OutdoorsPlan): Destination[] {
  return [
    ...plan.waypoints.map((w) => ({
      label: w.name || 'Unnamed place',
      points: [[w.lng, w.lat] as [number, number]],
    })),
    ...plan.routes.map((r) => ({ label: r.name || 'Unnamed route', points: r.coordinates })),
    ...plan.areas.map((a) => ({ label: a.name || 'Unnamed area', points: a.rings[0] ?? [], closed: true })),
  ]
}

/** The box round a plan, or undefined when nothing is drawn. */
export function planBounds(plan: OutdoorsPlan): [number, number, number, number] | undefined {
  const points = planDestinations(plan).flatMap((d) => d.points)
  if (!points.length) return
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [lng, lat] of points) {
    w = Math.min(w, lng)
    s = Math.min(s, lat)
    e = Math.max(e, lng)
    n = Math.max(n, lat)
  }
  return [w, s, e, n]
}

export const boxesMeet = (a: readonly number[], b: readonly number[]) =>
  a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]

const column = (lng: number) => (lng + 180) / 360
const row = (lat: number) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2

/**
 * The destinations some part of which no saved street map covers. A line is stepped a quarter of a tile at
 * a time at the deepest saved zoom, so a map clipped to a drawn outline is judged by the tiles
 * it holds rather than by the box round them.
 */
export function outsideMaps(destinations: readonly Destination[], maps: readonly SavedStreets[]) {
  const zoom = Math.max(0, ...maps.map((m) => m.zoom))
  const held = (x: number, y: number) =>
    maps.some((m) => {
      const n = 2 ** m.zoom
      return m.tiles.has(tileId(m.zoom, Math.floor(x * n), Math.floor(y * n)))
    })
  const step = 0.25 / 2 ** zoom
  return destinations.filter(({ points, closed }) => {
    if (!points.length) return false
    const path = points.map(([lng, lat]) => [column(lng), row(lat)])
    if (closed || path.length === 1) path.push(path[0])
    for (let i = 1; i < path.length; i++) {
      const [ax, ay] = path[i - 1],
        [bx, by] = path[i]
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step))
      for (let k = 0; k <= steps; k++)
        if (!held(ax + ((bx - ax) * k) / steps, ay + ((by - ay) * k) / steps)) return true
    }
    return false
  })
}

export function mapsItem(
  destinations: readonly Destination[],
  maps: readonly SavedStreets[],
  broken: readonly string[] = [],
): ReadinessItem {
  const id = 'maps'
  if (!destinations.length)
    return {
      id,
      state: 'note',
      title: 'Nothing drawn to check maps against',
      detail: 'Add places or a route, and this checks that saved maps cover them.',
    }
  const damaged = broken.length ? ' Could not be read: ' + list(broken) + '. Download again.' : ''
  if (!maps.length)
    return {
      id,
      state: 'check',
      title: 'No offline map covers this trip',
      detail: 'Save the area from Offline maps while you have a connection.' + damaged,
    }
  const outside = outsideMaps(destinations, maps)
  if (outside.length)
    return {
      id,
      state: 'check',
      title:
        outside.length === 1 ? 'Part of the trip has no offline map' : outside.length + ' parts have no offline map',
      detail: list(outside.map((d) => d.label)) + ' · beyond ' + list(maps.map((m) => m.name)) + '.' + damaged,
    }
  return {
    id,
    state: damaged ? 'check' : 'ready',
    title: 'Offline map covers the trip',
    detail: 'Every place and line drawn is inside ' + list(maps.map((m) => m.name)) + '.' + damaged,
  }
}

/** The start of `day` (yyyy-mm-dd), plus some days, where the phone is. */
const dayStart = (day: string, plusDays = 0) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d + plusDays)
}

export function conditionsItem(plan: OutdoorsPlan, saved: readonly SavedConditions[], now: Date): ReadinessItem {
  const id = 'conditions'
  const dated = saved.filter(({ pack }) => pack.sources.includes('weather') || pack.sources.includes('avalanche'))
  if (!dated.length)
    return {
      id,
      state: 'note',
      title: 'No forecast saved for this trip',
      detail: 'Weather and avalanche forecasts can be kept with an offline map.',
    }
  const old = dated.filter(({ pack }) => ['stale', 'expired'].includes(packFreshness(pack, now)))
  if (old.length) {
    const expired = old.filter(({ pack }) => packFreshness(pack, now) === 'expired')
    return {
      id,
      state: 'check',
      title: expired.length ? 'Saved forecast has expired' : 'Saved forecast is old',
      detail: 'Refresh conditions on ' + list((expired.length ? expired : old).map((s) => s.name)) + '.',
    }
  }
  const start = plan.startDate ? dayStart(plan.startDate) : undefined
  const short = start && dated.filter(({ pack }) => pack.expiresAt && Date.parse(pack.expiresAt) <= start.getTime())
  if (short?.length)
    return {
      id,
      state: 'check',
      title: 'Saved forecast ends before the trip',
      detail: 'Refresh conditions on ' + list(short.map((s) => s.name)) + ' the day you leave.',
    }
  return {
    id,
    state: 'ready',
    title: 'Forecast is current',
    detail: list(dated.map((s) => s.name)) + '. Refresh again just before you lose signal.',
  }
}

export function planItemsToCheck(plan: OutdoorsPlan, now: Date): ReadinessItem[] {
  const items: ReadinessItem[] = []
  const end = plan.endDate || plan.startDate
  if (end && now >= dayStart(end, 1))
    items.push({ id: 'dates', state: 'check', title: 'The trip dates have passed', detail: 'Ended ' + end + '.' })
  const camps = plan.waypoints.filter((w) => w.kind === 'camp')
  if (camps.length)
    items.push({
      id: 'camps',
      state: 'note',
      title: camps.length === 1 ? 'Look up closures for the camp' : 'Look up closures for ' + camps.length + ' camps',
      detail: list(camps.map((c) => c.name || 'Unnamed camp')) + '. Open each one while connected to read the records.',
    })
  return items
}

const gigabytes = (bytes: number) => (bytes / 1e9).toFixed(bytes < 1e10 ? 1 : 0) + ' GB'

export function phoneItems({ location, battery, charging, lowPower, freeBytes }: PhoneState): ReadinessItem[] {
  const items: ReadinessItem[] = []
  const place = (state: ReadinessState, title: string, detail: string) =>
    items.push({ id: 'location', state, title, detail, settings: state !== 'ready' })
  if (!location.on) place('check', 'Location is turned off', 'Turn on location for the phone in its settings.')
  else if (!location.granted)
    place('check', 'PGMaps Field cannot use your location', 'Allow location for PGMaps Field in settings.')
  else if (!location.precise)
    place('check', 'Only an approximate location is allowed', 'Turn on precise location for PGMaps Field in settings.')
  else if (!location.background)
    place(
      'note',
      'Location works while the app is open',
      'Recording with the screen locked asks for more when it starts.',
    )
  else place('ready', 'Location is ready', 'Precise, and allowed while the screen is locked.')

  if (battery !== undefined) {
    const level = Math.round(battery * 100) + '%'
    if (lowPower)
      items.push({
        id: 'battery',
        state: 'check',
        title: 'Low power mode is on · ' + level,
        detail: 'It can slow or stop position updates in the background.',
      })
    else if (battery < LOW_BATTERY && !charging)
      items.push({
        id: 'battery',
        state: 'check',
        title: 'Battery at ' + level,
        detail: 'Charge before leaving. Recording a track uses it faster.',
      })
    else
      items.push({
        id: 'battery',
        state: 'ready',
        title: 'Battery at ' + level,
        detail: charging ? 'Charging.' : 'Charged.',
      })
  }
  if (freeBytes !== undefined)
    items.push(
      freeBytes < LOW_STORAGE
        ? {
            id: 'storage',
            state: 'check',
            title: 'Only ' + gigabytes(freeBytes) + ' free',
            detail: 'Photos and downloads may not save. Remove what you no longer need.',
          }
        : {
            id: 'storage',
            state: 'ready',
            title: gigabytes(freeBytes) + ' free',
            detail: 'Room for photos and tracks.',
          },
    )
  return items
}

/** Things to sort out first, then notes, then what is ready. */
export function sortReadiness(items: readonly ReadinessItem[]) {
  const order: ReadinessState[] = ['check', 'note', 'ready']
  return [...items].sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state))
}

export function readinessSummary(items: readonly ReadinessItem[]) {
  const open = items.filter((i) => i.state === 'check').length
  return open ? open + (open === 1 ? ' thing' : ' things') + ' to sort out' : 'Nothing to sort out in these checks'
}
