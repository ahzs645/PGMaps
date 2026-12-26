import {
  litterReports,
  litterView,
  litterInView,
  litterWebLink,
  applyLitterWeights,
  allLitter,
} from '../src/maps/litter'
import type { Reader } from '../src/maps/source'
import { describe, expect, it } from 'vitest'
import { mapColours, foodPeriod, foodStats } from '@/lib/mapApps/colours'
import { featureDetails } from '@/lib/mapApps/featureDetails'
import { foodRating } from '@/lib/mapApps/foodView'
import { featuresFor, type Place } from '@/lib/mapApps/places'
import { resultTable } from '@/lib/mapApps/resultTable'
import {
  CELL_SITE_BAND_COLORS,
  cellSitePieData,
  selectCellSites,
  type CellSiteProperties,
} from '@/maps/networks/cellSites'
import { networkLegend } from '@/maps/networks/networkLegend'
import {
  applyNetworkBands,
  filterNetworkSites,
  matchingSiteCounts,
  networkChoices,
  siteMetadata,
} from '../src/maps/networkSites'
import { TO_DATE } from '@/lib/mapApps/mapTimelines'
import { foodAt, inspectionHistory, latestFood } from '../src/features/explore/food-safety/foodTimeline'
import { allTransit, transitFilters } from '../src/maps/transitFilters'
import { fieldTransit } from '../src/maps/transitDiagram'

const point: GeoJSON.Point = { type: 'Point', coordinates: [-122.77, 53.9] }

describe('Network coverage', () => {
  const site: CellSiteProperties = {
    location: 'Shared mast',
    province: 'BC',
    operators: ['TELUS', 'Bell'],
    technologies: ['5GNR', 'LTE'],
    bands: ['MBS', 'PCS'],
    structureTypes: ['T'],
    siteTypes: ['O'],
    records: 2,
    heightM: 20,
    lastChanged: null,
    byOperator: { TELUS: { technologies: ['5GNR'], bands: ['MBS'] }, Bell: { technologies: ['LTE'], bands: ['PCS'] } },
  }
  const tower = { title: 'Shared mast', layer: 'Cell sites', detail: [], geometry: point, ...siteMetadata(site) }
  it('uses exactly the same operator wedges, count and first visible colour as the web', () => {
    for (const hidden of [[], ['Bell'], ['TELUS']]) {
      const rows = filterNetworkSites([tower], hidden, {})
      const colours = mapColours('network', rows)
      const features = featuresFor(rows, colours.keys)
      applyNetworkBands(features, rows)
      const props = features.features[0].properties!
      const visible = new Set(site.operators.filter((op) => !hidden.includes(op)))
      const { counts } = selectCellSites(
        { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: point, properties: site }] },
        visible,
      )
      const key = networkLegend({ sites: matchingSiteCounts(rows), technologies: ['LTE', '5G'] })
      expect(key).toEqual(networkLegend({ sites: counts, technologies: ['5G', 'LTE'] }))
      expect(key.sections[1].entries).toHaveLength(visible.size)
      const web = cellSitePieData([{ type: 'Feature', geometry: point, properties: site }], visible).features[0]
        .properties!
      expect(features.features.length).toBe(web.count)
      expect(props.color).toBe(web.color)
      expect(CELL_SITE_BAND_COLORS.map((_, i) => props['site' + i])).toEqual(web.bandCounts)
    }
    expect(filterNetworkSites([tower], ['TELUS', 'Bell'], {})).toEqual([])
    expect(matchingSiteCounts(filterNetworkSites([tower], [], { technology: 'LTE' }))).toEqual(new Map([['Bell', 1]]))
  })
  it('requires the same licensee to match the selected band and technology', () => {
    const filter = { province: 'BC', structure: 'T', siteType: 'O', technology: 'LTE' }
    expect(filterNetworkSites([tower], [], filter)[0].operatorGroups).toEqual(['Bell'])
    expect(filterNetworkSites([tower], ['Bell'], filter)).toEqual([])
    expect(filterNetworkSites([tower], [], { ...filter, band: 'MBS' })).toEqual([])
    expect(filterNetworkSites([tower], [], { ...filter, province: 'AB' })).toEqual([])
    expect(networkChoices([tower]).find((o) => o.key === 'structure')?.options).toEqual([
      { value: 'T', label: 'Tower' },
    ])
  })
})

describe('Transit layers', () => {
  function line(route: string): Place {
    return {
      layer: 'Routes',
      title: route,
      detail: [],
      facts: { route: route + '-PRG', routeShortName: route },
      geometry: {
        type: 'LineString',
        coordinates: [
          [-122.77, 53.9],
          [-122.78, 53.91],
        ],
      },
    }
  }
  const stop = (
    id: string,
    routes: string[],
    city?: NonNullable<Place['facts']>['stopCity'],
    exchange?: string,
  ): Place => ({
    title: id,
    layer: 'Stops',
    geometry: point,
    detail: [],
    facts: { stop: id, stopRoutes: routes, stopCity: city, exchange },
  })
  const shared = stop('shared', ['10', '15'], { status: 'ACT', hasShelter: true, accessible: true })
  const regional = stop('regional', ['15'], undefined, 'UNBC')
  const removed = stop('removed', ['10'], { status: 'RMV', hasShelter: false, accessible: true })
  const routes = [line('10'), line('15')]
  const rows = [...routes, shared, regional, removed]
  it('keeps a shared stop when one service is hidden and removes both directions of the hidden route', () => {
    const view = transitFilters([...rows, line('10')], { ...allTransit, hidden: ['10'] })
    expect(view.filtered).toEqual([routes[1], shared, regional])
    expect([...fieldTransit(view.filtered, rows)!.rows.keys()]).toEqual(['15'])
    expect(transitFilters(rows, { ...allTransit, focus: '10' }).filtered).toEqual([routes[0], shared, removed])
    expect(transitFilters(rows, { ...allTransit, hidden: ['10', '15'] }).filtered).toEqual([])
  })
  it('preserves active, sheltered and accessibility flags independently after saving', () => {
    const stops = (filter: string, categories: string[] = []) =>
      transitFilters(JSON.parse(JSON.stringify(rows)), { ...allTransit, filter, categories })
        .filtered.slice(2)
        .map((p) => p.title)
    expect(stops('active')).toEqual(['shared'])
    expect(stops('shelter')).toEqual(['shared', 'regional'])
    expect(stops('accessible')).toEqual(['shared', 'removed'])
    expect(stops('accessible', ['shelter'])).toEqual(['removed'])
    const old = transitFilters([routes[0], stop('legacy', [])], { ...allTransit, hidden: ['10'], filter: 'active' })
    expect(old.filtered.map((p) => p.title)).toEqual(['legacy'])
    expect(old.filters.some((f) => f.value === 'active')).toBe(false)
  })
})

describe('Food Safety timeline', () => {
  const inspection = (date: string, rating: string, n: number) => ({
    date,
    rating,
    findings: Array<string>(n).fill('Report'),
    critical: n,
    other: 0,
  })
  const cafe: Place = {
    title: 'Cafe',
    layer: 'Food',
    geometry: point,
    detail: ['Hazard rating · Low'],
    dining: { rating: 'Low', category: null, inspections: [] },
    facts: {
      inspections: [
        inspection('1-Jun-2024', 'Low', 0),
        inspection('31-Mar-2024', 'High', 2),
        inspection('March 5, 2024', 'Unknown', 0),
        inspection('1-Oct-2023', 'Low', 3),
      ],
    },
  }
  const later: Place = { ...cafe, title: 'New cafe', facts: { inspections: [inspection('1-Apr-2024', 'Low', 1)] } }
  const history = inspectionHistory([cafe, later])!
  it('uses the shared month-end ratings, inclusive window and visit counts in the map, detail and table', () => {
    const view = foodAt(history, { date: '2024-03', window: 3, direction: 'worse' })
    expect(view.filtered.map((p) => p.title)).toEqual(['Cafe'])
    expect(view.places.map(foodRating)).toEqual(['High', 'Unknown'])
    expect(view).toMatchObject({ better: 0, worse: 1 })
    expect([history.changesByMonth, history.critical].map((counts) => counts.get('2024-02'))).toEqual([1, 2])
    expect(history.days).toEqual({ from: '2023-10-01', to: '2024-06-01' })
    const colours = mapColours('food', view.filtered, undefined, view.places)
    expect(colours.subtitle).toBe('Jan 2024 – Mar 2024')
    const table = resultTable(view.filtered, view.places, colours)
    expect(table.rows[0].cells.slice(1, 6)).toEqual([2, 2, 2, '2024-03-31', 'High'])
    const hazard = mapColours('food', view.filtered, { kind: 'hazard' }, view.places)
    expect(hazard.describe(view.filtered[0])).toBe('High')
    expect(featureDetails('food', view.filtered[0]).primary[0]).toContain('High')
    expect(view.webLink('https://example.test/foodmap?z=10', true)).toBe(
      'https://example.test/foodmap?z=10&date=2024-03&window=3&mode=hazard',
    )
    expect(view.downloadable(view.filtered)[0]).toBe(cafe)
    expect(view.filtered[0].dining?.rating).toBe('Low')
  })
  it('supports cumulative windows, empty months, older snapshots and resetting to the latest reports', () => {
    const year = foodAt(history, { date: '2024-03', window: TO_DATE, direction: 'all' })
    expect(foodStats(year.places[0], foodPeriod(year.places)!).total).toBe(5)
    expect(foodAt(history, { ...latestFood, date: '2024-02', direction: 'changed' }).filtered).toEqual([])
    expect(foodAt(history, { ...latestFood, direction: 'better' }).filtered).toEqual([cafe])
    expect(foodAt(history, latestFood).places).toBe(history.places)
    expect(inspectionHistory([{ ...cafe, facts: undefined }])).toBeUndefined()
  })
})

it('weights litter by item count, matches secondary tags, and scopes totals to the view', async () => {
  const reader = {
    geo: async () => [
      {
        geometry: point,
        properties: {
          categoryNames: ['alcohol', 'smoking'],
          objectNames: ['butt'],
          litterCount: 5,
          username: 'omitted',
        },
      },
      {
        geometry: { type: 'Point', coordinates: [-120, 52] },
        properties: { categoryNames: [], objectNames: [], litterCount: 0 },
      },
    ],
  } as unknown as Reader
  const { places } = await litterReports(reader)
  expect(litterInView(places, [-123, 53, -122, 54])).toEqual({ reports: 1, items: 5 })
  expect(JSON.stringify(places)).not.toContain('omitted')
  const selection = { category: 'smoking', object: 'butt' }
  const view = litterView(places, selection)
  expect(view.filtered.map((p) => p.legendLabel)).toEqual(['Smoking'])
  expect(litterView(places, { ...allLitter, category: 'Unknown' }).filtered).toHaveLength(1)
  const f = featuresFor(places)
  applyLitterWeights(f, places)
  expect(f.features.map((f) => f.properties?.weight)).toEqual([5, 1])
  expect(litterWebLink('/misc?tab=openLitterMap', selection, true)).toBe(
    '/misc?tab=openLitterMap&litterCategory=smoking&litterObject=butt&litterHeatmap=1',
  )
  expect(litterWebLink('/misc?tab=openLitterMap', allLitter, true, false)).toBe(
    '/misc?tab=openLitterMap&litterPoints=0&litterHeatmap=1',
  )
  expect(litterWebLink('/misc?tab=openLitterMap', allLitter, false, false, true)).toBe(
    '/misc?tab=openLitterMap&litterPoints=0&litterHexes=1',
  )
})
