import type { Place } from '@/lib/mapApps/places'
import {
  aggregateIcbcCrashFeatures,
  getIcbcMarkerSize,
  ICBC_CRASH_TYPE_LEGEND,
  icbcYearCounts,
  getIcbcCrashTypeColor,
  getIcbcDatasetLabel,
  type IcbcManifest,
  type IcbcManifestDataset,
  type IcbcCrashFeatureCollection,
} from '@/maps/pgdata/icbcData'
import { warsInMonths, warsMonthly, warsRecentStart, warsYearly } from '@/maps/pgdata/warsData'
import type { Reader } from './source'

export type IcbcSource = {
  manifest: IcbcManifest
  dataset: IcbcManifestDataset
  features: IcbcCrashFeatureCollection['features']
}
export async function readIcbc(r: Reader, manifest: IcbcManifest, dataset: IcbcManifestDataset): Promise<IcbcSource> {
  const { features } = await r.json<IcbcCrashFeatureCollection>(dataset.geojson)
  if (!Array.isArray(features)) throw Error('No crash locations.')
  return { manifest, dataset, features }
}
export async function icbcMap(r: Reader) {
  const manifest = await r.json<IcbcManifest>('/data/icbc/manifest.json')
  const icbc = await readIcbc(r, manifest, manifest.datasets[0])
  return { icbc, ...icbcView(icbc, 0, 1) }
}

export async function readCrashTypes(r: Reader, manifest: IcbcManifest) {
  return Promise.all(
    ICBC_CRASH_TYPE_LEGEND.map(({ id }) => {
      const row = manifest.datasets.find((d) => d.id === id)
      if (!row) throw Error('Incomplete crash types.')
      return readIcbc(r, manifest, row)
    }),
  )
}

/** Aggregate the selected file by location. The all-crashes file already includes
 * the other modes, so never append typed rows to it or sum them into its density. */
export function icbcView(
  { manifest, dataset, features }: IcbcSource,
  year: number,
  windowSize: number,
  types?: IcbcSource[],
) {
  const start = dataset.yearStart ?? manifest.yearStart ?? null
  const end = dataset.yearEnd ?? manifest.yearEnd ?? null
  const from = year && windowSize !== -1 ? year : start
  const to = year ? Math.min(end ?? Infinity, year + Math.max(1, windowSize) - 1) : end
  const period = from === to ? String(from ?? '') : [from, to].filter(Boolean).join('–')
  const label = getIcbcDatasetLabel(dataset)
  const aggregate = (rows: IcbcSource['features']) =>
    aggregateIcbcCrashFeatures(rows, !!year, year ? new Date(year, 0, 1) : null, windowSize, start)
  const locations = aggregate(features)
  const breakdown = new Map<string, Record<string, number>>()
  if (types && dataset.id === 'all_crashes')
    for (const source of types) {
      for (const { properties: p } of aggregate(source.features)) {
        const row = breakdown.get(p.location) ?? {}
        row[p.dataset] = p.crashCount
        breakdown.set(p.location, row)
      }
    }
  const annual = icbcYearCounts(features)
  let crashes = 0
  let maximum = 0
  const places = locations.map(({ geometry, properties: p }): Place => {
    const byType = breakdown.get(p.location)
    crashes += p.crashCount
    maximum = Math.max(maximum, p.crashCount)
    return {
      layer: 'Collisions',
      title: p.location,
      geometry,
      color: getIcbcCrashTypeColor(p.dataset),
      legendLabel: label,
      detail: [
        label + ' · ' + period,
        'Crashes · ' + p.crashCount,
        ...ICBC_CRASH_TYPE_LEGEND.flatMap(({ id, label }) => (byType?.[id] ? [label + ' · ' + byType[id]] : [])),
        'Matched to · ' + p.sourceLocationName,
        'Location match · ' + p.geocodeMatchType,
      ],
      facts: {
        icbc: {
          byType,
          count: p.crashCount,
          dataset: label,
          match: p.sourceLocationName,
          municipality: p.municipality,
        },
      },
    }
  })
  return { places, crashes, maximum, annual, note: [label, period, manifest.sourceLicense].filter(Boolean).join(' · ') }
}

export const allWildlife = { species: 'all', months: [] as number[], year: 'all' }
export function warsOptions(rows: Place[]) {
  const species = new Map<string, number>()
  const years = new Set<number>()
  for (const p of rows) {
    species.set(p.title, (species.get(p.title) ?? 0) + 1)
    const year = p.facts?.wars?.year
    if (year) years.add(year)
  }
  return { species: [...species].sort((a, b) => b[1] - a[1]), years: [...years].sort((a, b) => b - a) }
}
const monthOf = (p: Place) => p.facts?.wars?.month ?? null
const yearOf = (p: Place) => p.facts?.wars?.year ?? 0
export function warsView(rows: Place[], { species, months, year }: typeof allWildlife, latest: number) {
  const selected = species === 'all' ? rows : rows.filter((p) => p.title === species)
  const recent = warsRecentStart(latest)
  const period =
    year === 'all'
      ? selected
      : selected.filter((p) => (year === 'recent' && recent != null ? yearOf(p) >= recent : yearOf(p) === Number(year)))
  const filtered = warsInMonths(period, months, monthOf)
  const annual = warsYearly(warsInMonths(selected, months, monthOf), yearOf)
  const monthly = warsMonthly(period, monthOf)
  const animals = filtered.reduce((n, p) => n + (p.facts?.wars?.quantity ?? 0), 0)
  return { filtered, monthly, annual, animals }
}
export function applyCollisionWeights(data: GeoJSON.FeatureCollection, rows: readonly Place[]) {
  const maximum = rows[0]?.facts?.icbc ? rows.reduce((n, p) => Math.max(n, p.facts?.icbc?.count ?? 0), 0) : 0
  for (const f of data.features) {
    if (!f.properties) continue
    const facts = rows[f.properties.row]?.facts
    f.properties.weight = Math.max(1, facts?.icbc?.count ?? facts?.wars?.quantity ?? 1)
    if (facts?.icbc) {
      const counts = facts.icbc.byType
      if (counts) {
        for (const [id, n] of Object.entries(counts)) f.properties[id] = getIcbcMarkerSize(n, maximum) / 2
      } else {
        f.properties.locationRadius = getIcbcMarkerSize(facts.icbc.count, maximum) / 2
        f.properties.locationColor = rows[f.properties.row].color
      }
    }
  }
}
