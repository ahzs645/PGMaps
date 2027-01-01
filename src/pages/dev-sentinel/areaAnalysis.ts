import type { AreaEvent, AreaHistory } from './areaHistory'
import { fetchAreaInventory, type AreaInventory } from './areaInventory'
import type { AreaSample } from './areaImagery'
import { recovery } from './recovery'

export type Area = GeoJSON.Polygon | GeoJSON.MultiPolygon
export type Event = AreaEvent & { kind: 'fire' | 'harvest' }
export const eventDate = (e: AreaEvent) => e.endYear ?? e.year ?? e.startYear
export function historyRows(h: AreaHistory) {
  return (['fire', 'harvest'] as const)
    .flatMap((kind) => h[kind].events.map((e) => ({ ...e, kind })))
    .sort(
      (a, b) =>
        (eventDate(b) ?? 0) - (eventDate(a) ?? 0) || (b.year ?? 0) - (a.year ?? 0) || b.affectedHa - a.affectedHa,
    )
}
export function completeSummer(date = new Date()) {
  return date.getUTCFullYear() - Number(date.getUTCMonth() < 8)
}

/** A multi-season cut needs a baseline before work began, not before its midpoint. */
export function summerPlan(first: number | null, last: number | null, latest = completeSummer()) {
  const before = first === null ? null : first - 1
  const after = last === null ? null : last + 1
  if (before === null || after === null || before < 2017 || before >= after || after >= latest) return [latest]
  return [before, after, latest]
}

export interface Spectra {
  dates: { year: number; date: string; id: string; coverage: number; ndvi: number | null; nbr: number | null }[]
  comparison: ReturnType<typeof recovery>
}
function midpoint(values: Float32Array) {
  const sorted = values.filter(Number.isFinite).sort()
  return sorted.length
    ? (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2
    : null
}
export async function sampleSummers(
  shape: Area,
  years: number[],
  signal: AbortSignal,
  status: (msg: string) => void,
): Promise<Spectra> {
  const { prepareArea, loadAreaYear } = await import('./areaImagery')
  const grid = prepareArea(shape)
  if (grid.total < 10) throw Error('Fewer than ten 20 m cells. Try a larger area.')
  const samples: AreaSample[] = []
  for (const year of years) {
    signal.throwIfAborted()
    status('Reading summer ' + year + ' · ' + (samples.length + 1) + ' of ' + years.length)
    samples.push(await loadAreaYear(grid, year, signal))
  }
  const comparison = samples.length === 3 ? recovery(grid, samples[0], samples[1], samples[2]) : null
  const dates = samples.map((s, i) => ({
    year: s.year,
    date: s.date,
    id: s.id,
    coverage: s.coverage,
    ndvi: comparison?.ndvi[i] ?? (s.coverage >= 0.6 && s.clear >= 10 ? midpoint(s.ndvi) : null),
    nbr: comparison?.nbr[i] ?? (s.coverage >= 0.6 && s.clear >= 10 ? midpoint(s.nbr) : null),
  }))
  return { dates, comparison }
}

export interface Growth {
  inventory?: AreaInventory
  imagery?: Spectra
  inventoryError?: string
  imageryError?: string
}
export function message(err: unknown) {
  return err instanceof Error && !(err instanceof TypeError)
    ? err.message
    : 'Could not reach the data service. Try again later.'
}

/** Results arrive separately. A failed or stale inventory must never erase a usable satellite reading. */
export async function measureGrowth(
  shape: Area,
  first: number | null,
  last: number | null,
  signal: AbortSignal,
  update: (patch: Growth) => void,
  progress: (status: string) => void,
) {
  const send = (patch: Growth) => {
    if (!signal.aborted) update(patch)
  }
  await Promise.all([
    fetchAreaInventory(shape, last, signal).then(
      (inventory) => send({ inventory }),
      (err) => send({ inventoryError: message(err) }),
    ),
    sampleSummers(shape, summerPlan(first, last), signal, (msg) => {
      if (!signal.aborted) progress(msg)
    }).then(
      (imagery) => send({ imagery }),
      (err) => send({ imageryError: message(err) }),
    ),
  ])
}
