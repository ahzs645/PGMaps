import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import RelateOp from 'jsts/org/locationtech/jts/operation/relate/RelateOp.js'
import { area, intersection, intersects, robust, toAlbers, toLngLat, union, type Shape } from '@/lib/geo/albersOverlay'
import type { CityFeature } from './cityLayers'

export const AREA_EPSILON = 0.01

export interface Measurement {
  squareMetres: number
  labels: { name: string; squareMetres: number }[]
  contacts: boolean
  geometry: Shape | null
}

export function measure(parcel: Geometry, features: CityFeature[], field?: string): Measurement {
  const pieces: Geometry[] = []
  const groups = new Map<string, Geometry[]>()
  let contacts = false
  for (const feature of features) {
    const geometry = toAlbers(feature.geometry)
    if (!intersects(parcel, geometry)) continue
    const piece = intersection(parcel, geometry)
    if (!piece) {
      contacts ||= robust(RelateOp.intersects, parcel, geometry)
      continue
    }
    pieces.push(piece)
    const label = field && feature.properties[field]
    const name = typeof label === 'string' && label.trim() ? label.trim() : null
    if (name) {
      const group = groups.get(name) ?? []
      group.push(piece)
      groups.set(name, group)
    }
  }
  const combined = union(pieces)
  return {
    squareMetres: area(combined),
    labels: Array.from(groups, ([name, group]) => ({ name, squareMetres: area(union(group)) })).sort(
      (a, b) => b.squareMetres - a.squareMetres || a.name.localeCompare(b.name),
    ),
    contacts,
    geometry: combined ? toLngLat(combined) : null,
  }
}

/** A review threshold for source alignment, in m². Small differences remain visible in the readout. */
export const alignmentTolerance = (parcelArea: number) => Math.max(5, parcelArea * 0.01)

export function nonSharedArea(a: Geometry | null, b: Geometry | null): number {
  return Math.max(0, area(a) + area(b) - (a && b ? 2 * area(intersection(a, b)) : 0))
}

export function checkCadastre(parcel: Geometry, features: CityFeature[]) {
  const city = union(features.map((feature) => toAlbers(feature.geometry)))
  const differentArea = nonSharedArea(parcel, city)
  const cityZones = Array.from(
    new Set(
      features.flatMap((feature) => {
        const field = feature.properties.Zoning
        return typeof field === 'string'
          ? field
              .split(';')
              .map((code) => code.trim())
              .filter(Boolean)
          : []
      }),
    ),
  ).sort()
  return { differentArea, cityZones, city }
}

export function commercialServicingZone(code: string) {
  return /^C[1-8][a-z]*$/i.test(code)
}
