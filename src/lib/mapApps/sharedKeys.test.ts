import { expect, it } from 'vitest'
import { monitorNetworks } from './airLegend'
import { assessmentBand, assessmentLegend } from './assessmentLegend'
import { pointDensityKeys, withPointDensity } from './densityLegend'
import { censusLegend } from './censusLegend'
import { hazardBands, violationBands } from './foodBands'
import { mapColours } from './colours'
import { monitorDensity } from '../../maps/airquality/density'
import { bcerDensity } from '../../maps/pgdata/bcerData'
import { crimeDensity } from '../../maps/pgdata/crimeData'
import { litterDensity } from '../../maps/pgdata/litterStyle'
import { getChoroplethColor } from '@pgmaps/geo-toolkit/map/map-styles'

it('uses the renderer ramps for point heatmaps and omits hidden point rows', () => {
  const surfaces = { air: monitorDensity, crime: crimeDensity, bcer: bcerDensity, openLitterMap: litterDensity }
  const key = { title: 'Stations', subtitle: 'Last month', bins: [{ label: 'Report', color: '#123456' }] }
  for (const id of Object.keys(surfaces) as (keyof typeof surfaces)[]) {
    const density = pointDensityKeys[id]
    const colors = surfaces[id].colorRamp.slice(1).map(([, color]) => color)
    expect(density.gradient.colors).toEqual(colors)
    expect(withPointDensity(id, key, true).sections.map((g) => g.title)).toEqual([key.title, density.title])
    expect(withPointDensity(id, key, false).bins.map((e) => e.color)).toEqual([colors[0], colors.at(-1)])
  }
})
it('counts and sorts available networks consistently, even when a network is hidden', () => {
  const names = ['B', 'A', 'C', 'C']
  const stations = names.map((layer) => ({ title: layer, layer, detail: [] }))
  const rows = monitorNetworks(names)
  expect(rows.map((r) => r.network)).toEqual(['C', 'A', 'B'])
  const actual = mapColours('air', stations.slice(1), undefined, stations)
  expect(actual.bins.map((r) => r.color)).toEqual(rows.map((r) => r.color))
  expect(actual.bins.map((r) => r.count)).toEqual([2, 1, 0])
})
it('uses the themed food marker fills and the same hazard order on web and Field', () => {
  for (const mode of ['light', 'dark'] as const) {
    const hazard = mapColours('food', [], { kind: 'hazard' }, [], mode === 'dark')
    expect(hazard.bins.map(({ label, color }) => ({ label, color }))).toEqual(hazardBands(mode))
    expect(violationBands(mode).at(-1)?.label).toEqual('Not inspected')
  }
})
it('keeps suppressed census units distinct and uses one range for map and legend', () => {
  const values = [1000, 1003, 1005, null]
  const key = censusLegend(values)
  const residents = mapColours(
    'census',
    values.map((n) => ({ title: 'Area', layer: 'Areas', detail: [], facts: { census: [n] } })),
    { kind: 'census', index: 0, ages: false },
  )
  expect(residents.keys.map((b) => b.color)).toEqual(values.map((n) => getChoroplethColor(n, 1000, 1005)))
  expect(key.hasMissing).toBe(true)
  expect(residents.ends).toEqual(key.ends)
  expect(censusLegend([null]).bands).toEqual([])
  expect(censusLegend([40, 40]).bands).toEqual([{ label: '40', color: getChoroplethColor(40, 40, 40) }])
})
it('labels the actual assessed metric and shows the open-ended top band', () => {
  expect(assessmentLegend('totalBuilding', true).title).toBe('Avg Building Value')
  expect(assessmentLegend('totalLand').title).toBe('Land Value')
  expect(assessmentLegend('yearBuilt').labels.at(-1)).toBe('> 2010')
  const key = assessmentLegend()
  expect(key.labels.at(-1)).toBe(key.bands[assessmentBand(6_000_000)].label)
})
