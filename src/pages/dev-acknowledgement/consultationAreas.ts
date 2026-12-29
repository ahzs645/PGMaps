/**
 * The Province's preliminary consultation contacts, from a file the person has.
 *
 * B.C. publishes the Consultative Areas Database as a map and a report, not as data to redistribute,
 * so PGMaps ships none of it. Someone holding a grid of report results (one polygon per sampled
 * square, listing the organizations its report named) can add it here: it is read and kept in this
 * browser only. A square says who the Province would contact about it, not whose territory it is.
 */
import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import { point } from '@turf/helpers'
import * as Effect from 'effect/Effect'
import { indexedDbStore } from '@/lib/state/web/indexedDbStore'
import type { SourceMatch } from './types'

/** Version 1 of the page's own database; `siteStorage.ts` lists it for the storage dialog. */
export const CONSULTATION_DATABASE = 'pgmaps-acknowledgement-v1'
const PLACE = { database: CONSULTATION_DATABASE, version: 1, store: 'files', stores: ['files'] }
const KEY = 'consultation-areas'

export type ConsultationCell = {
  /** Outer rings and holes, longitude first. */
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon
  bbox: [number, number, number, number]
  names: string[]
  sizeKm: number | null
}
export type ConsultationAreas = { fileName: string; addedAt: string; cells: ConsultationCell[] }

const strings = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '').map((item) => item.trim())
    : []

const NOT_THIS_FILE =
  'This file has no consultation areas PGMaps can read. Choose the grid GeoJSON (L1_cells_4326.geojson), where each square lists its organizations.'

/** Keeps the squares and organization names; contact details or anything else in the file is dropped. */
export function readConsultationAreas(text: string, fileName: string, addedAt: string): ConsultationAreas {
  let data: { type?: unknown; features?: unknown }
  try {
    data = JSON.parse(text) as typeof data
  } catch {
    throw Error('This file is not GeoJSON.')
  }
  if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features)) throw Error(NOT_THIS_FILE)
  const cells = (data.features as Partial<GeoJSON.Feature>[]).flatMap((feature): ConsultationCell[] => {
    const geometry = feature?.geometry
    const properties = feature?.properties ?? {}
    if (geometry?.type !== 'Polygon' && geometry?.type !== 'MultiPolygon') return []
    if (!Array.isArray(properties.names) && !Array.isArray(properties.orgs)) return []
    const points = (geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates.flat()).flat()
    const lngs = points.map((position) => position[0])
    const lats = points.map((position) => position[1])
    if (!points.length || ![...lngs, ...lats].every(Number.isFinite)) return []
    const bbox: ConsultationCell['bbox'] = [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)]
    if (bbox[0] < -180 || bbox[2] > 180 || bbox[1] < -90 || bbox[3] > 90)
      throw Error('This file is not in longitude and latitude. Choose the version ending in 4326.')
    const names = strings(properties.names)
    const sizeKm = Number(properties.size_km)
    return [
      {
        geometry,
        bbox,
        names: [...new Set(names.length ? names : strings(properties.orgs))],
        sizeKm: Number.isFinite(sizeKm) && sizeKm > 0 ? sizeKm : null,
      },
    ]
  })
  if (!cells.length) throw Error(NOT_THIS_FILE)
  return { fileName, addedAt, cells }
}

export function consultationCellAt(areas: ConsultationAreas, latitude: number, longitude: number) {
  const pt = point([longitude, latitude])
  return (
    areas.cells.find(
      ({ bbox, geometry }) =>
        longitude >= bbox[0] &&
        longitude <= bbox[2] &&
        latitude >= bbox[1] &&
        latitude <= bbox[3] &&
        booleanPointInPolygon(pt, geometry),
    ) ?? null
  )
}

export function consultationMatches(areas: ConsultationAreas, latitude: number, longitude: number): SourceMatch[] {
  const cell = consultationCellAt(areas, latitude, longitude)
  if (!cell) return []
  return cell.names.map((name) => ({
    source: 'cad' as const,
    name,
    label: 'Preliminary consultation contact',
    detail: cell.sizeKm
      ? `for the ${cell.sizeKm} km square around this location`
      : 'for the square around this location',
  }))
}

const kept = () => indexedDbStore().open(PLACE)

/** Null when nothing is kept, or when this browser has no storage to keep it in. */
export async function loadConsultationAreas(): Promise<ConsultationAreas | null> {
  try {
    return (await Effect.runPromise(kept().get<ConsultationAreas>(KEY))) ?? null
  } catch {
    return null
  }
}
export const keepConsultationAreas = (areas: ConsultationAreas) => Effect.runPromise(kept().set(KEY, areas))
export const removeConsultationAreas = () => Effect.runPromise(kept().remove(KEY))
