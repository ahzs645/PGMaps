import { WALKABILITY_SCORE_FIELDS } from '@/maps/pgdata/walkabilityFactors'
import { categoryPath } from '@/maps/census/variables'
import { ageGroups, type AgeData, canueSeries, months, reading } from '@/lib/mapApps/insights'
import type { Reader } from './source'
import type { Dataset } from './datasets'
import { regions, canueAggregate, type AreaLevel } from '@/lib/mapApps/boundaries'
import { openingViews } from '@/lib/mapApps/defaults'
import { calculateLab, prepareLab } from './labs'

type AirRow = { boundaryId: string; values: Record<string, number> }

export async function census(
  r: Reader,
  air: boolean,
  level: AreaLevel = air ? openingViews.canue.level : openingViews.census.level,
): Promise<Dataset> {
  const area = regions[level]
  const { year, field } = openingViews.canue
  const [features, values, ages] = await Promise.all([
    r.geo(area.file),
    air ? r.json<{ rows: AirRow[] }>(canueAggregate(level)) : null,
    air ? null : r.json<AgeData>(categoryPath(level, 'age')).catch(() => null),
  ])
  const rows = new Map(values?.rows.map((row) => [String(row.boundaryId), row.values]))
  const places = features.map(({ properties: p, geometry }) => {
    const id = String(p![area.id])
    const title = String(p![area.name] || id)
    if (air) {
      const row = rows.get(id) ?? {}
      const annualPm25 = reading(row[field])
      const detail = [
        'Annual mean PM2.5 · ' + (annualPm25 === null ? 'No reading' : annualPm25.toFixed(2) + ' µg/m³'),
        ...months.flatMap((month) => {
          const v = row['aqfpm_01__pm25_' + month.toLowerCase() + '_23']
          return Number.isFinite(v) ? [month + ' · PM2.5 · ' + v.toFixed(2) + ' µg/m³'] : []
        }),
      ]
      return {
        title,
        geometry,
        layer: 'Air quality',
        detail,
        facts: { boundary: level, geoUid: id, air: canueSeries(row), annualPm25 },
      }
    }
    const census = [p!.population, p!.households, p!.dwellings, p![openingViews.census.metric]].map(reading)
    return {
      title,
      geometry,
      layer: 'Census areas',
      facts: { boundary: level, geoUid: id, census, ages: ages ? ageGroups(ages, id) : undefined },
      detail: ['Population', 'Households', 'Dwellings', 'People per km²'].map(
        (label, i) => label + ' · ' + (census[i]?.toLocaleString() ?? 'Unavailable'),
      ),
    }
  })
  if (air && !places.some((p) => p.facts.annualPm25 != null))
    throw Error('No matching annual readings for ' + area.label + '.')
  return {
    places,
    note: air
      ? year + ' · ' + area.label + ' · CANUE grid cells grouped by centroid. Gaps indicate missing readings.'
      : '2021 Census · ' + area.label + (ages ? '' : ' · Age data unavailable'),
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
                v.endDate,
              ] as [string, number | null, string],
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
  walkability: [
    'Balanced walkability',
    'Pedestrian infrastructure',
    'Access to daily movement',
    'Safety-adjusted walkability',
    'Supplemented local walkability',
  ],
}

/** Small, named regional examples, using the published community scores and densities directly. */
export function regionalView(features: GeoJSON.Feature[], lens: Lens, choice: number): Dataset {
  const metric = ['transitStopDensity', 'parkAmenityDensity', 'intersectionDensity']
  const scores =
    lens === 'walkability'
      ? Object.values(WALKABILITY_SCORE_FIELDS)
      : ['balancedScore', 'accessScore', 'infrastructureScore']
  const [x, y] = [
    [0, 1],
    [0, 2],
    [1, 2],
  ][choice] ?? [0, 1]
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
      ? 'Existing walkability scores · highest first. Choose the index to edit weights.'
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
              lenses.walkability[choice] + ' · ' + value,
              ...scores.flatMap((key, index) => (index === choice ? [] : [lenses.walkability[index] + ' · ' + p[key]])),
              'Area · ' + p.areaSqKm + ' km²',
              'Walkways · ' + p.walkwayKm + ' km',
              'Intersections · ' + p.intersectionCount,
              'Crossings · ' + p.crossingCount,
              'Class 3 crosswalks · ' + p.class3CrosswalkCount,
              'Pedestrian crashes · ' + p.pedestrianCrashCount,
              'Supplemental points of interest · ' + p.supplementalPoiCount,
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
                ? lenses[lens][choice]
                : lenses.density[metric.indexOf(axes[0])] + ' per km²',
            cuts: [1, 2, 3, 4].map((k) => lo + ((hi - lo) * k) / 5),
            value,
          },
        },
      }
    }),
  }
}
export async function communityData(
  r: Reader,
  lens: Lens,
  level: AreaLevel = openingViews.labs.level,
): Promise<Dataset> {
  const area = regions[level]
  const features = await r.geo(area.file)
  if (lens !== 'walkability') {
    if (level !== 'communityPolygon' && level !== 'ct' && level !== 'da') throw Error('Unsupported lab geography')
    const input = prepareLab(level, lens, features)
    const initial = calculateLab(input)
    const opening = { places: initial.places, note: initial.note, lab: { input, initial } }
    const labels = {
      index: openingViews.labs.index,
      density: 'Monitor density',
      correlate: 'Population density vs park access',
    }
    if (level !== 'communityPolygon') return opening
    return {
      ...opening,
      choices: [labels[lens], ...lenses[lens]],
      select: (i) => (i ? regionalView(features, lens, i - 1) : opening),
    }
  }
  return { ...regionalView(features, lens, 0), choices: lenses[lens], select: (i) => regionalView(features, lens, i) }
}
