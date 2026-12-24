/**
 * The buildings' outlines as walls to draw a blocked area against outdoors, in metres from the middle of campus.
 * No DOM.
 */
import { city } from './alignment'
import { flatten, snapToWall, type Wall } from './areaDraw'
import { isInside, type XZ } from './areaShape'
import rawForestry from './unbc-187629.geojson?raw'
import rawSport from './unbc-187677.geojson?raw'

/** One flat measure for all of campus, which is under a kilometre across. */
export const ground = flatten([-122.8135, 53.8915])

const rings = [
  city.geometry.coordinates[0],
  ...[rawForestry, rawSport].map(
    (raw) => (JSON.parse(raw) as GeoJSON.Feature<GeoJSON.Polygon>).geometry.coordinates[0],
  ),
]
const outlines = rings.map((ring) => ring.map((at) => ground.to(at as XZ)))
export const outdoorWalls: Wall[] = outlines.flatMap((ring) => ring.slice(1).map((end, i): Wall => [ring[i], end]))

/** Whether a longitude and latitude is in one of the buildings, or against its wall. */
export const inBuilding = (at: XZ) => {
  const flat = ground.to(at)
  return outlines.some((ring) => isInside(flat, ring)) || !!snapToWall(outdoorWalls, flat, 1)
}
