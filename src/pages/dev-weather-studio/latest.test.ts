import { expect, it } from 'vitest'
import { latestSummary } from './latest'
import type { HazardId, HazardStatus } from './hazards/catalog'

const clear = { forecast: false, observations: false, region: false, stations: false, smoke: null, hazards: {} }
const ready: HazardStatus = { count: 1, state: 'ready', message: '', asOf: null }

it('labels forecasts, analyses and agency guidance on Latest independently of retrieval time', () => {
  const cases: [HazardId, string][] = [
    ['fronts', 'Forecast'],
    ['warnings-us', 'Guidance'],
    ['warnings-ca', 'Guidance'],
    ['warnings-no', 'Guidance'],
    ['hurricanes', 'Guidance'],
    ['tropical-axes', 'Analysis'],
    ['earthquakes', 'Observed'],
    ['hotspots', 'Observed'],
    ['fire-danger', 'Archive'],
  ]
  for (const [id, badge] of cases) {
    expect(latestSummary({ ...clear, hazards: { [id]: ready } }).badge).toBe(badge)
  }
  expect(latestSummary({ ...clear, forecast: true, hazards: { fronts: ready } }).badge).toBe('Forecast')
  expect(latestSummary({ ...clear, hazards: { fronts: ready, hurricanes: ready } }).badge).toBe('Mixed')
})

it('only names archives actually on the map, including a stale but still visible overlay', () => {
  const missing = { 'fire-danger': { ...ready, state: 'error' as const } }
  expect(latestSummary({ ...clear, hazards: missing })).toMatchObject({ badge: 'No data', archive: false })
  expect(latestSummary({ ...clear, hazards: missing, smoke: 'modelled' })).toMatchObject({
    badge: 'Archive',
    title: 'Smoke archive',
  })
  expect(latestSummary({ ...clear, smoke: 'native' }).title).toBe('PM2.5 archive')
  expect(latestSummary({ ...clear, smoke: 'visible-1' }).title).toBe('Smoke archive')
  const hazards = { 'fire-danger': { ...ready, state: 'stale' as const }, earthquakes: { ...ready, count: 0 } }
  expect(latestSummary({ ...clear, hazards, stations: true })).toEqual({
    badge: 'Archive',
    title: 'Station + Fire danger archive',
    archive: true,
  })
  expect(latestSummary({ ...clear, hazards, observations: true })).toMatchObject({ badge: 'Mixed', archive: true })
  expect(latestSummary({ ...clear, region: true }).badge).toBe('Region')
})
