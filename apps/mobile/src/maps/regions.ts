import { ageGroups, type AgeData, canueSeries, months, reading } from '@/lib/mapApps/insights'
import type { Reader } from './source'
import type { Dataset } from './datasets'

const da = '/data/census/prince_george_da.geo.json'
type AirRow = { boundaryId: string; values: Record<string, number> }

export async function census(r: Reader, air: boolean): Promise<Dataset> {
  const [features, values, ages] = await Promise.all([
    r.geo(da),
    air
      ? r.json<{ rows: AirRow[] }>(
          'https://data.map.ahmad.sh/canue/aggregates-v2/census/da/air-quality_2023_aggregate.json',
        )
      : null,
    air ? null : r.json<AgeData>('/data/census/variables/da/age.json').catch(() => null),
  ])
  const rows = new Map(values?.rows.map((row) => [row.boundaryId, row.values]))
  return {
    note: air
      ? '2023 monthly PM2.5 and ozone · grid cells grouped by centroid in Prince George dissemination areas. Areas without data are omitted.'
      : '2021 Census · Prince George dissemination areas' + (ages ? '' : ' · Age data unavailable'),
    places: features.flatMap(({ properties: p, geometry }) => {
      const id = String(p!.id)
      const row = rows.get(id)
      if (air && !row) return []
      const facts = row
        ? { air: canueSeries(row) }
        : {
            ages: ages ? ageGroups(ages, id) : undefined,
            census: [p!.population, p!.households, p!.dwellings, p!.populationDensity].map(reading),
          }
      const detail = row
        ? months.flatMap((month) => {
            const v = row['aqfpm_01__pm25_' + month.toLowerCase() + '_23']
            return Number.isFinite(v) ? [month + ' · PM2.5 · ' + v.toFixed(2) + ' µg/m³'] : []
          })
        : [
            'Population · ' + p!.population,
            'Households · ' + p!.households,
            'Dwellings · ' + p!.dwellings,
            'People per km² · ' + p!.populationDensity,
          ]
      return detail.length || facts.air?.some((s) => s.values.some((v) => v !== null))
        ? [{ facts, title: 'Area ' + id, geometry, layer: air ? 'Air quality' : 'Census areas', detail }]
        : []
    }),
  }
}

type BasinRecord = {
  basinId: string
  startDate: string
  endDate: string
  droughtLevelRaw: string
  droughtLevel: number | null
}
export async function drought(r: Reader): Promise<Dataset> {
  const [areas, history] = await Promise.all([
    r.geo('/data/drought/basins.geojson'),
    r.json<{ records: BasinRecord[] }>('/data/drought/timeseries.json'),
  ])
  const records = new Map<string, BasinRecord[]>()
  for (const row of history.records) {
    const series = records.get(row.basinId) ?? []
    series.push(row)
    records.set(row.basinId, series)
  }
  return {
    note: 'Open Basin history for the full archive. Details show the last 12 reports.',
    places: areas.map(({ properties: p, geometry }) => {
      const series = records.get(p!.basinId) ?? []
      series.sort((a, b) => b.startDate.localeCompare(a.startDate))
      return {
        title: p!.basinName,
        layer: 'Basins',
        facts: {
          drought: series.map(
            (v) =>
              [
                v.startDate,
                v.droughtLevel != null && v.droughtLevel >= 0 && v.droughtLevel <= 5 ? reading(v.droughtLevel) : null,
              ] as [string, number | null],
          ),
        },
        geometry,
        detail: series.slice(0, 12).map((v) => v.startDate + ' to ' + v.endDate + ' · ' + v.droughtLevelRaw),
      }
    }),
  }
}

type Lens = 'walkability' | 'index' | 'density' | 'correlate'
export const lenses = {
  index: ['Balanced score', 'Access score', 'Infrastructure score'],
  density: ['Transit stops', 'Park amenities', 'Intersections'],
  correlate: ['Stops and amenities', 'Stops and intersections', 'Amenities and intersections'],
  walkability: ['Community profile'],
}

/** Small, named regional examples, using the published community scores and densities directly. */
export function regionalView(features: GeoJSON.Feature[], lens: Lens, choice: number): Dataset {
  const metric = ['transitStopDensity', 'parkAmenityDensity', 'intersectionDensity']
  const scores = ['balancedScore', 'accessScore', 'infrastructureScore']
  const [x, y] = [
    [0, 1],
    [0, 2],
    [1, 2],
  ][choice]
  const axes = lens === 'correlate' ? [metric[x], metric[y]] : [lens === 'density' ? metric[choice] : scores[choice]]
  const items = features.flatMap(({ properties: p, geometry }) => {
    if (!p || !axes.every((key) => Number.isFinite(p[key]))) return []
    return [{ value: p[axes[0]] as number, second: p[axes[1]] as number, geometry, p }]
  })
  items.sort((a, b) => b.value - a.value)
  const lo = items.at(-1)?.value ?? 0,
    hi = items[0]?.value ?? 0
  let note =
    lens === 'index'
      ? 'Existing walkability scores · highest first. Open the web lab to edit weights.'
      : lens === 'density'
        ? 'Count per km² · highest first.'
        : 'Community walkability scores and infrastructure'
  if (lens === 'correlate') {
    const n = items.length
    const mx = items.reduce((s, i) => s + i.value, 0) / n,
      my = items.reduce((s, i) => s + i.second, 0) / n
    let xx = 0,
      yy = 0,
      xy = 0
    for (const i of items) {
      xx += (i.value - mx) ** 2
      yy += (i.second - my) ** 2
      xy += (i.value - mx) * (i.second - my)
    }
    note =
      'Community densities per km² · ' +
      (xx * yy > 0 ? 'Pearson r = ' + (xy / Math.sqrt(xx * yy)).toFixed(3) : 'Correlation unavailable') +
      ' · ' +
      n +
      ' areas · colour follows the first measure.'
  }
  return {
    note,
    places: items.map(({ value, geometry, p }, i) => {
      const detail =
        lens === 'walkability'
          ? [
              'Balanced score · ' + value,
              'Sidewalks · ' + p.sidewalkKm + ' km',
              'Transit stops · ' + p.transitStopCount,
              'Park amenities · ' + p.parkAmenityCount,
            ]
          : lens === 'index'
            ? [lenses.index[choice] + ' · ' + value, 'Rank · ' + (i + 1) + ' of ' + items.length]
            : axes.map((axis) => lenses.density[metric.indexOf(axis)] + ' per km² · ' + p[axis])
      const color = ['#c6dbef', '#9ecae1', '#6baed6', '#3182bd', '#08519c'][
        Math.floor((4 * (value - lo)) / (hi - lo || 1))
      ]
      return {
        geometry,
        detail,
        title: p.communityName,
        layer: 'Communities',
        color,
        facts: {
          community: {
            label:
              lens === 'index' || lens === 'walkability'
                ? lenses.index[choice]
                : lenses.density[metric.indexOf(axes[0])] + ' per km²',
            cuts: [1, 2, 3, 4].map((k) => lo + ((hi - lo) * k) / 5),
            value,
          },
        },
      }
    }),
  }
}
export async function communityData(r: Reader, lens: Lens): Promise<Dataset> {
  const features = await r.geo('/data/walkability/community_walkability.geojson')
  return { ...regionalView(features, lens, 0), choices: lenses[lens], select: (i) => regionalView(features, lens, i) }
}
