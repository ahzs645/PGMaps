import { projection } from './mapProjection'
import { warsWeight, relativeWarsIntensity } from '@/maps/pgdata/warsHeatmapDensity'
import type { WarsHeatmapSettings } from '@/maps/pgdata/warsDensity'
import type { Place } from '@/lib/mapApps/places'
import type { TabCamera } from '../components/FieldMap'

/** Native MapLibre reports the camera once the gesture finishes. Compute
 * the shared kernel peak in logical pixels without crossing the bridge for
 * each report. A pitched map uses a foreshortened plan-view approximation. */
export function warsIntensity(
  rows: Place[],
  settings: WarsHeatmapSettings,
  camera: TabCamera,
  width: number,
  height: number,
) {
  const { project } = projection(camera.z)
  const center = project([camera.lng, camera.lat])
  const radians = ((camera.bearing ?? 0) * Math.PI) / 180
  const cos = Math.cos(radians),
    sin = Math.sin(radians),
    pitch = Math.cos(((camera.pitch ?? 0) * Math.PI) / 180)
  const points = []
  for (const row of rows) {
    if (row.geometry?.type !== 'Point') continue
    const [lon, lat] = row.geometry.coordinates
    const p = project([lon, lat]),
      dx = p.x - center.x,
      dy = p.y - center.y
    const x = width / 2 + dx * cos + dy * sin,
      y = height / 2 + (dy * cos - dx * sin) * pitch
    if (x < -120 || x > width + 120 || y < -120 || y > height + 120) continue
    points.push({ x, y, weight: warsWeight(settings.weighting, row.facts?.wars?.quantity ?? 1) })
  }
  return relativeWarsIntensity(points, width, height, camera.z, settings.radius, settings.intensity)
}
