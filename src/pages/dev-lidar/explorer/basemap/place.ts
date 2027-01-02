import proj4 from 'proj4'
import { definition } from '../../imports/coordinates'
import type { Cloud } from '../cloud'
import { centre, lonLat, publicPlot, siteOf, type Point } from '../overview/location/site'

/** Where a plot lies. Its local metres are east and north of `cloud.origin` in its own projection. */
export interface Place {
  lngLat: Point
  toLngLat: (x: number, y: number) => Point
  /** West, south, east and north of the plot and a little beside it, in degrees. */
  beside: [number, number, number, number]
}

const BESIDE_M = 45

/** Null for anything but a published plot. Nothing may be requested for a place this does not give. */
export function placeOf(cloud: Cloud): Place | null {
  if (!publicPlot(cloud)) return null
  const site = siteOf(cloud)
  const lngLat = lonLat(centre(site.bounds), site.crs)
  if (!lngLat) return null
  const [w, s, e, n] = site.bounds
  const [x, y] = cloud.origin
  const projection = proj4('EPSG:4326', definition('EPSG:' + site.crs))
  const at = (east: number, north: number) => projection.inverse([east, north]) as Point
  const corners = [w - BESIDE_M, e + BESIDE_M].flatMap((east) => [s - BESIDE_M, n + BESIDE_M].map((v) => at(east, v)))
  const [lng, lat] = [0, 1].map((axis) => corners.map((corner) => corner[axis]))
  return {
    lngLat,
    toLngLat: (east, north) => at(east + x, north + y),
    beside: [Math.min(...lng), Math.min(...lat), Math.max(...lng), Math.max(...lat)],
  }
}
