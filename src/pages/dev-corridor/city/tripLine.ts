import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js'
import type { XY } from './sceneData'
import { pictureColour } from '@/lib/theme/picture'
import type { Ground } from './terrain'
import { drapedPath } from './networkPath'

export const ROUTE_COLOUR = '#ff94dc'

/** Trace the published onward shape. A trip that leaves the downtown window may re-enter elsewhere.
 * Draw disjoint segments so that no line crosses the gap. This is a surface overlay, without a vehicle. */
export function departureTrace(ground: Ground) {
  const line = new LineSegments2(
    new LineSegmentsGeometry(),
    new LineMaterial({
      color: ROUTE_COLOUR,
      linewidth: 3,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
  )
  line.renderOrder = 7.5
  line.visible = false
  function update(parts: XY[][] | null) {
    const positions: number[] = []
    for (const path of parts ?? []) {
      const points = drapedPath(ground.grid, path, 1.5)
      for (let i = 1; i < points.length; i++) positions.push(...points[i - 1], ...points[i])
    }
    line.geometry.dispose()
    line.geometry = new LineSegmentsGeometry()
    line.visible = positions.length > 0
    if (line.visible) line.geometry.setPositions(positions)
  }
  const setLight = (light: boolean) => line.material.color.set(pictureColour(ROUTE_COLOUR, light))
  return { line, update, setLight }
}
