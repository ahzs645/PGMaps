import { greatCircleMeters, scaleBarFor } from '@pgmaps/geo-toolkit/map-scale'

type Point = [number, number]

/** Match the web toolkit's MapScaleBar. MapLibre Native unprojects layout points
 * on both platforms, so the resulting length is already in layout points. */
export async function measureMapScale(map: { unproject(point: Point): Promise<Point> }, height: number, pitch: number) {
  if (pitch > 60 || height <= 0) return null
  const span = 100
  const y = height / 2
  const [a, b] = await Promise.all([map.unproject([0, y]), map.unproject([span, y])])
  const distance = greatCircleMeters({ lng: a[0], lat: a[1] }, { lng: b[0], lat: b[1] })
  return scaleBarFor(distance / span, span)
}
