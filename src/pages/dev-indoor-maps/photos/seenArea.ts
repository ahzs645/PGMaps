/**
 * The ground that the photos look over, as one flat shape: where it stops, no photo looks from near by. Walls are not
 * taken into account. No DOM.
 */
import union from '@turf/union'
import { viewerArcPoint } from '@/lib/geo/viewerCone'
import { sweepOf } from '@/lib/photoMatching/photoPose'
import type { LibraryPhoto } from './library'

type Area = GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>
type Seen = Pick<LibraryPhoto, 'camera' | 'pano'>

/** Metres a photo is taken to show the ground well for. */
export const SEEN_REACH = 14
/** Photos this near alike have one part of it, metres and degrees. A walk has many of each view. */
const [SAME_PLACE, SAME_WAY] = [1, 10]
const METRES_A_DEGREE = 111_320

function part({ camera, pano }: Seen): Area | undefined {
  if (!camera) return
  const point = (bearing: number) => {
    const { lng, lat } = viewerArcPoint(camera, bearing, SEEN_REACH)
    return [lng, lat]
  }
  const { bearing: middle, hfov } = sweepOf(camera)
  const wide = Math.min(170, Math.max(10, hfov))
  const arc = pano
    ? Array.from({ length: 24 }, (_, i) => point(i * 15))
    : [[camera.lng, camera.lat], ...Array.from({ length: 7 }, (_, i) => point(middle + wide * (i / 6 - 0.5)))]
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...arc, arc[0]]] } }
}

export function seenArea(photos: readonly Seen[]): GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon> {
  const alike = new Map<string, Seen>()
  for (const photo of photos) {
    const { camera, pano } = photo
    if (!camera) continue
    const north = camera.lat * METRES_A_DEGREE
    const east = camera.lng * METRES_A_DEGREE * Math.cos((camera.lat * Math.PI) / 180)
    const way = pano ? 'all' : Math.round((((camera.bearing % 360) + 360) % 360) / SAME_WAY)
    alike.set([Math.round(north / SAME_PLACE), Math.round(east / SAME_PLACE), way].join(), photo)
  }
  // From south to north, so that those joined first are near each other, and two by two, so that few joins are large.
  let areas = [...alike.values()].sort((a, b) => a.camera!.lat - b.camera!.lat).flatMap((photo) => part(photo) ?? [])
  while (areas.length > 1) {
    const joined: Area[] = []
    for (let i = 0; i < areas.length; i += 2)
      joined.push(areas[i + 1] ? (union(areas[i], areas[i + 1]) ?? areas[i]) : areas[i])
    areas = joined
  }
  return { type: 'FeatureCollection', features: areas }
}
