import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import type { Feature, FeatureCollection } from 'geojson'
import { Bundle, Geometry, Graph } from '../../src/pages/dev-flatten/engine.js'
import type { BusyStreet } from '../../src/lib/cityAccess/crossings'
import type { LonLat, Service, TimeWindow, Who } from '../../src/lib/cityAccess/types'
import { metresBetween } from '../../src/lib/cityAccess/geo'

export const root = resolve(import.meta.dirname, '../..')

type Rule = {
  path: string
  /** Property (dots reach inside) to pattern, all of which must match; case is ignored. */
  match: Record<string, string>
  /** Any of these matching leaves the place out. */
  not?: Record<string, string>
  name: string
  titleCase?: boolean
}
export type CityConfig = {
  id: string
  /** Goes up with every published build. */
  release: string
  name: string
  inputs: {
    blocks: string
    age: string
    income: string
    indigenous: string
    deprivation: string
    areas: { path: string; name: string }
    timetable: string
    cycling: { data: string; folder: string }
    links: { path: string; where: Record<string, string> }
    crashes: string
    /** The city's own street lines, with their class and when they are ploughed. */
    roads: string
    /** OpenStreetMap crossings, and the city's signals in its own projection. */
    crossings: string
    signals: { path: string; projection: string }
  }
  labels: Record<'census' | 'streets' | 'links' | 'crashes', string>
  windows: Record<TimeWindow, [string, string]>
  walk: { kmh: number; snapMetres: number }
  cycle: { kmh: number; climbSecondsPerMetre: number; calmStress: number; snapMetres: number }
  crossings: {
    /** Least busy first. `cycling` lists the OpenStreetMap classes that match. */
    streets: (BusyStreet & { roadClass: string; cycling: string[] })[]
    signal: { cycleSeconds: number; walkSeconds: number }
    markedSeconds: number
    /** Nobody waits longer: they walk to a better place to cross, or drivers let them over. */
    mostSeconds: number
  }
  /** Shares of the usual speed with the first streets ploughed and the rest not. */
  winter: {
    clearedFirst: string[]
    walk: Record<'cleared' | 'uncleared', number>
    cycle: Record<'cleared' | 'uncleared', number>
  }
  samplesPerBlock: number
  limitMinutes: number
  busStopWalkMetres: number
  links: { stepMetres: number; snapMetres: number; crashMetres: number; rideMinutes: number; meetMetres: number }
  services: (Pick<Service, 'id' | 'label' | 'noun' | 'standard' | 'window' | 'everyday'> & {
    who: Who
    places?: Service['places']
    find?: Rule[]
    /** Pattern to the name a customer knows, for a source that has the company's or a misspelling. */
    names?: Record<string, string>
    /** Areas each served by the place they are named after, and the property with that name. */
    zones?: { path: string; name: string }
  })[]
  goals: { id: string; label: string; description: string; services: string[]; quintiles?: number[] }[]
  /** Other assumptions to build the order with. Ranges are drawn from evenly, `spread`s from a bell curve. */
  tests: {
    runs: number
    first: number
    cycleKmh: [number, number]
    climbSecondsPerMetre: [number, number]
    calmStress: [number, number]
    crossings: [number, number]
    rideMinutes: [number, number]
    /** For the shares: how many runs, walking speeds, and what the speeds on snow are multiplied by. */
    shares: { runs: number; walkKmh: [number, number]; snow: [number, number]; everyMinutes: number }
    /** How much each service counts beside the others. */
    serviceWeight: [number, number]
    /** Each link's own cost a kilometre: the spread of its logarithm. */
    costSpread: number
    /** A service that half of the runs count in place of another. */
    instead: Record<string, string>
  }
}

/** `vendor:` paths are in the scraper submodule, the rest in this repository. */
export function inputPath(path: string) {
  const file = path.startsWith('vendor:')
    ? join(root, 'vendor/bcdatamapper/datascrapers', path.slice('vendor:'.length))
    : join(root, path)
  if (!existsSync(file)) throw new Error(`Missing input: ${file}`)
  return file
}

export function readJson<T>(path: string): T {
  const bytes = readFileSync(inputPath(path))
  return JSON.parse((path.endsWith('.gz') ? gunzipSync(bytes) : bytes).toString('utf8')) as T
}

export const readFeatures = (path: string) => readJson<FeatureCollection>(path).features

/** A table of census counts by dissemination area. */
export function censusTable(path: string) {
  const { vectors, data } = readJson<{ vectors: string[]; data: Record<string, (number | null)[]> }>(path)
  return (area: string, vector: string) => {
    const column = vectors.indexOf(vector)
    if (column < 0) throw new Error(`${path} has no ${vector}`)
    return data[area]?.[column] ?? 0
  }
}

const property = (feature: Feature, path: string) =>
  String(path.split('.').reduce<unknown>((value, key) => (value as never)?.[key], feature.properties) ?? '')
const titled = (text: string) =>
  text.toLowerCase().replace(/(^|[\s(#])([a-z])/g, (_, before: string, letter: string) => before + letter.toUpperCase())

/** The places a service is reached at: listed, or found by rule, one for each spot. */
export function findPlaces(service: CityConfig['services'][number]): Service['places'] {
  const places = [...(service.places ?? [])]
  for (const rule of service.find ?? []) {
    const test = ([path, pattern]: [string, string], feature: Feature) =>
      new RegExp(pattern, 'i').test(property(feature, path))
    for (const feature of readFeatures(rule.path)) {
      if (feature.geometry?.type !== 'Point') continue
      if (!Object.entries(rule.match).every((entry) => test(entry, feature))) continue
      if (Object.entries(rule.not ?? {}).some((entry) => test(entry, feature))) continue
      const point = feature.geometry.coordinates.slice(0, 2) as LonLat
      const source = property(feature, rule.name)
      const known = Object.entries(service.names ?? {}).find(([pattern]) => new RegExp(pattern, 'i').test(source))
      const name = known?.[1] ?? (rule.titleCase ? titled(source) : source)
      // One shop in two sources is geocoded a car park apart, and further at a mall.
      if (places.some((place) => metresBetween(place.point, point) < (place.name === name ? 400 : 100))) continue
      places.push({ name, point })
    }
  }
  if (!places.length) throw new Error(`No places found for ${service.id}`)
  return places
}

export function readCyclingGraph({ data, folder }: CityConfig['inputs']['cycling']) {
  const { manifest, meta, bundle_url } = readJson<{ manifest: unknown; meta: never; bundle_url: string }>(data)
  const bytes = gunzipSync(readFileSync(inputPath(join(folder, bundle_url))))
  const bundle = new Bundle(new Uint8Array(bytes), manifest)
  return { graph: new Graph(bundle, meta), geometry: new Geometry(bundle, meta) }
}
