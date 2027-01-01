import { describe, expect, it } from 'vitest'
import {
  readAirLink,
  readAssessmentLink,
  readCensusLink,
  readDroughtLink,
  readExplorerLink,
  readFoodLink,
  readLitterLink,
  readWarsLink,
  readWaterLink,
  writeAssessmentLink,
  writeFoodLink,
  writeLitterLink,
  writeWarsLink,
  writeWaterLink,
} from './mapLinks'
import type { MapAppId } from './catalogue'
import { phoneLink, readPhoneLink } from './links'
import { inReportRange, reportDay } from './reportRange'
import { floodFigures, type FloodStationProperties } from '../../maps/pgdata/floodData'

/** What a map opens on after its settings cross to the phone in a link. */
const carried = (id: MapAppId, params: URLSearchParams) =>
  new URLSearchParams(readPhoneLink(phoneLink({ id, selection: params.toString() }))?.selection)

describe('a link opens the same view on the web and in Field', () => {
  it('keeps the wildlife species, its layers and the heatmap settings', () => {
    const link = {
      ...readWarsLink(new URLSearchParams()),
      species: 'Black Bear',
      points: false,
      heat: true,
      winterRange: true,
    }
    link.settings = { ...link.settings }
    const params = new URLSearchParams()
    writeWarsLink(params, link)
    expect(readWarsLink(carried('wars', params))).toEqual(link)
    writeWarsLink(params)
    expect(params.toString()).toBe('')
  })
  it('keeps the litter tags, whose names have spaces', () => {
    const link = { category: 'soft drinks', object: 'can', points: false, heat: true, hexes: true }
    const params = new URLSearchParams()
    writeLitterLink(params, link)
    expect(readLitterLink(carried('openLitterMap', params))).toEqual(link)
    writeLitterLink(params)
    expect(params.toString()).toBe('')
  })
  it('keeps the food month, window and hazard view', () => {
    const link = { date: '2024-03', months: 0, hazard: true }
    const params = new URLSearchParams()
    writeFoodLink(params, link)
    expect(readFoodLink(carried('food', params))).toEqual(link)
    // The violation window ends at a month whether or not the timeline is open, so it stands alone.
    expect(readFoodLink(new URLSearchParams('window=all'))).toEqual({ date: '', months: 0, hazard: false })
  })
  it('keeps the water view and the assessment metric, year and property', () => {
    const water = new URLSearchParams()
    writeWaterLink(water, { view: 'notices', heat: true, areas: 'lha' })
    expect(readWaterLink(carried('water', water))).toEqual({ notices: true, heat: true, areas: 'lha' })
    // The map opens on its points alone, so a link names the areas only while they are shaded.
    writeWaterLink(water, { view: 'facilities', heat: false })
    expect(water.toString()).toBe('')
    const params = new URLSearchParams('property=012-345')
    writeAssessmentLink(params, { metric: 'yearBuilt', year: 2019 })
    expect(readAssessmentLink(carried('assessment', params))).toMatchObject({
      metric: 'yearBuilt',
      year: 2019,
      property: '012-345',
    })
  })
  it('keeps the Explorer, air, census and drought choices', () => {
    const explorer = new URLSearchParams('datasets=businesses,incidents&from=2024-01-01&to=2024-03-18&heatmap=1')
    expect(readExplorerLink(carried('explorer', explorer))).toEqual({
      datasets: ['businesses', 'incidents'],
      range: { from: '2024-01-01', to: '2024-03-18' },
      heat: true,
    })
    expect(readAirLink(carried('air', new URLSearchParams('heatmap=1'))).heat).toBe(true)
    expect(readCensusLink(carried('census', new URLSearchParams('level=DA&metric=households')))).toEqual({
      level: 'DA',
      metric: 1,
    })
    expect(readDroughtLink(carried('drought', new URLSearchParams('droughtYear=2023'))).year).toBe(2023)
  })
  it('drops what a map has no setting for, and falls back on a bad value', () => {
    expect(carried('water', new URLSearchParams('waterView=notices&q=my+house')).toString()).toBe('waterView=notices')
    expect(readAssessmentLink(new URLSearchParams('metric=owner&assessmentYear=last'))).toMatchObject({
      metric: 'totalAssessed',
      year: undefined,
    })
    expect(readExplorerLink(new URLSearchParams('from=2024-13-40')).range).toEqual({ from: '', to: '' })
  })
})

describe('a range of report dates', () => {
  const range = { from: '2024-03-01', to: '2024-03-18' }
  it('reads each source by its calendar day and keeps both ends', () => {
    expect(reportDay('18-Mar-2024')).toBe('2024-03-18')
    // Midnight in British Columbia.
    expect(reportDay(new Date('2024-03-18T07:00:00Z'))).toBe('2024-03-18')
    for (const day of ['18-Mar-2024', '2024-03-01', '2024-03-18T23:59:00', new Date('2024-03-18T07:00:00Z')])
      expect(inReportRange(day, range)).toBe(true)
    for (const day of ['19-Mar-2024', '2024-02-29', 'soon', '', null]) expect(inReportRange(day, range)).toBe(false)
  })
  it('hides nothing when no dates are chosen', () => {
    expect(inReportRange(undefined, { from: '', to: '' })).toBe(true)
  })
})

it('names a flood gauge’s figures for what they are', () => {
  const station = {
    observedReturnPeriod: '2-5 year',
    forecastReturnPeriod: '5-10 year',
    forecastMaximum: '140',
  } as FloodStationProperties
  expect(floodFigures({ ...station, mode: 'current' }).map((row) => row.label)).toEqual([
    'Return period',
    'Percent of mean annual discharge',
  ])
  expect(floodFigures({ ...station, mode: 'clever' }).map((row) => row.label)).toEqual([
    'Observed return period',
    'Forecast return period',
    'Five-day maximum',
  ])
})
