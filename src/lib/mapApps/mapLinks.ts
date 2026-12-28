import { CORRECTION_MODEL_OPTIONS, DEFAULT_CORRECTION_MODEL } from '../../maps/airquality/lib/corrections'
import type { AirQualityCorrectionModel } from '../../maps/airquality/types'
import type { ColorMetric } from '../../maps/bcassessment/types'
import { droughtRange } from '../../maps/drought/constants'
import { icbcParams } from '../../maps/pgdata/icbcData'
import { ALL_CATEGORIES, ALL_OBJECTS } from '../../maps/pgdata/litterStyle'
import {
  DEFAULT_WARS_HEATMAP,
  parseWarsHeatmapSettings,
  serializeWarsHeatmapSettings,
  type WarsHeatmapSettings,
} from '../../maps/pgdata/warsDensity'
import { readTimelineLink, TO_DATE, writeTimelineLink } from './mapTimelines'
import { validRange, type Range } from './reportRange'

/**
 * The settings each map keeps in its address, read and written in one place. The web page and PGMaps
 * Field both use these, so a link opens the same view on either. `links.ts` lists the names that may
 * pass between them; a value is still only a request, and each map falls back when it has no such choice.
 */
type Reader = { get: (key: string) => string | null }
type Writer = { set: (key: string, value: string) => void; delete: (key: string) => void }

function put(params: Writer, key: string, value: string | false | null | undefined) {
  if (value) params.set(key, value)
  else params.delete(key)
}
const year = (value: string | null) => (value && /^\d{4}$/.test(value) ? Number(value) : undefined)

export type ExplorerLink = { datasets?: string[]; range: Range; heat: boolean }
/** `datasets` is undefined for the opening layers, and `['all']` for every layer. */
export function readExplorerLink(params: Reader): ExplorerLink {
  const list = params.get('datasets')
  const range = { from: params.get('from') ?? '', to: params.get('to') ?? '' }
  return {
    datasets: list ? (list === 'none' ? [] : list.split(',')) : undefined,
    range: validRange(range) ? range : { from: '', to: '' },
    heat: params.get('heatmap') === '1',
  }
}

/** `months` is the violation window, 0 for every inspection up to the date. */
export type FoodLink = { date: string; months: number; hazard: boolean }
export function readFoodLink(params: Reader): FoodLink {
  const { date, window } = readTimelineLink('food', params)
  return { date, months: window === TO_DATE ? 0 : window, hazard: params.get('mode') === 'hazard' }
}
export function writeFoodLink(params: Writer, { date, months, hazard }: FoodLink) {
  writeTimelineLink('food', params, { date, window: months || TO_DATE })
  put(params, 'mode', hazard && 'hazard')
}

export type IcbcLink = { dataset: string; points: boolean; heat: boolean }
export function readIcbcLink(params: Reader): IcbcLink {
  return {
    dataset: params.get('icbcDataset') ?? '',
    points: params.get('icbcPoints') === '1',
    heat: params.get('icbcHeatmap') !== '0',
  }
}
export const writeIcbcLink = icbcParams

export type WarsLink = {
  species: string
  points: boolean
  heat: boolean
  settings: WarsHeatmapSettings
  winterRange: boolean
}
export const ALL_WILDLIFE = 'all'
export function readWarsLink(params: Reader): WarsLink {
  return {
    species: params.get('warsSpecies') || ALL_WILDLIFE,
    points: params.get('warsPoints') !== '0',
    heat: params.get('warsHeatmap') === '1',
    settings: parseWarsHeatmapSettings(params.get('warsHeatmapOptions')),
    winterRange: params.get('warsWinterRange') === '1',
  }
}
/** Leaves only the settings that differ from the opening view. Without a link, clears them all. */
export function writeWarsLink(params: Writer, link?: WarsLink) {
  put(params, 'warsSpecies', link && link.species !== ALL_WILDLIFE && link.species)
  put(params, 'warsPoints', link && !link.points && '0')
  put(params, 'warsHeatmap', link?.heat && '1')
  const options = link && serializeWarsHeatmapSettings(link.settings)
  put(params, 'warsHeatmapOptions', options !== serializeWarsHeatmapSettings(DEFAULT_WARS_HEATMAP) && options)
  put(params, 'warsWinterRange', link?.winterRange && '1')
}

export type LitterLink = { category: string; object: string; points: boolean; heat: boolean; hexes: boolean }
export function readLitterLink(params: Reader): LitterLink {
  return {
    category: params.get('litterCategory') || ALL_CATEGORIES,
    object: params.get('litterObject') || ALL_OBJECTS,
    points: params.get('litterPoints') !== '0',
    heat: params.get('litterHeatmap') === '1',
    hexes: params.get('litterHexes') === '1',
  }
}
export function writeLitterLink(params: Writer, link?: LitterLink) {
  put(params, 'litterCategory', link && link.category !== ALL_CATEGORIES && link.category)
  put(params, 'litterObject', link && link.object !== ALL_OBJECTS && link.object)
  put(params, 'litterPoints', link && !link.points && '0')
  put(params, 'litterHeatmap', link?.heat && '1')
  put(params, 'litterHexes', link?.hexes && '1')
}

export type AirLink = { heat: boolean; model: AirQualityCorrectionModel }
export function readAirLink(params: Reader): AirLink {
  const model = params.get('model')
  return {
    heat: params.get('heatmap') === '1',
    model: CORRECTION_MODEL_OPTIONS.find((option) => option.value === model)?.value ?? DEFAULT_CORRECTION_MODEL,
  }
}

/** The metrics Field draws from its own figures, in its order; the web lists more. */
export const CENSUS_LINK_METRICS = ['population', 'households', 'dwellings', 'populationDensity'] as const
export type CensusLink = { level?: string; metric: number; category?: string; variable?: string }
export function readCensusLink(params: Reader): CensusLink {
  const category = params.get('category') || undefined
  const variable = params.get('variable') || undefined
  return {
    level: params.get('level') || undefined,
    metric: CENSUS_LINK_METRICS.findIndex((metric) => metric === params.get('metric')),
    ...(category && variable ? { category, variable } : {}),
  }
}

export type DroughtLink = { range?: Range; year?: number }
export function readDroughtLink(params: Reader): DroughtLink {
  return { range: droughtRange(params), year: year(params.get('droughtYear')) }
}

export const ASSESSMENT_METRICS: readonly ColorMetric[] = ['totalAssessed', 'totalLand', 'totalBuilding', 'yearBuilt']
export type AssessmentLink = {
  metric: ColorMetric
  year?: number
  property?: string
  amendments: boolean
  amendmentAddresses: boolean
  amendmentYear: string
}
export function readAssessmentLink(params: Reader): AssessmentLink {
  return {
    metric: ASSESSMENT_METRICS.find((metric) => metric === params.get('metric')) ?? 'totalAssessed',
    year: Number(readTimelineLink('assessment', params).date.slice(0, 4)) || undefined,
    property: params.get('property') || undefined,
    amendments: params.get('amendments') === '1',
    amendmentAddresses: params.get('amendmentAddresses') === '1',
    amendmentYear: String(year(params.get('amendmentYear')) ?? 'all'),
  }
}

/** `areas` is the boundaries shaded by count, and undefined for the points alone. */
export type WaterLink = { notices: boolean; heat: boolean; areas?: string }
export function readWaterLink(params: Reader): WaterLink {
  return {
    notices: params.get('waterView') === 'notices',
    heat: params.get('waterHeatmap') === '1',
    areas: params.get('waterAreas') || undefined,
  }
}
/** `view` may be the web's `samples`, which Field opens as its facilities. */
export function writeWaterLink(
  params: Writer,
  link?: { view: 'facilities' | 'samples' | 'notices'; heat: boolean; areas?: string },
) {
  put(params, 'waterView', link && link.view !== 'facilities' && link.view)
  put(params, 'waterHeatmap', link?.heat && '1')
  writeWaterAreas(params, link?.areas)
}
export function writeWaterAreas(params: Writer, level?: string) {
  put(params, 'waterAreas', level)
}
export function writeAssessmentLink(params: Writer, { metric, year }: { metric: ColorMetric; year?: number }) {
  put(params, 'metric', metric !== 'totalAssessed' && metric)
  writeTimelineLink('assessment', params, year === undefined ? undefined : { date: String(year), window: 1 })
}
