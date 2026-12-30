import { lngLatToMercator, mercatorToLngLat } from '@pgmaps/geo-toolkit/terrain'
import { createLabelLayout, type LabelBox } from '@pgmaps/geo-toolkit/map/illustration/labels'
import type { Point } from './model'

// A rounded envelope of the NTS mainland and islands. It can frame the
// initial camera before the full coastline register has arrived.
const envelope: Point[] = [
  [-139.2, 60.05],
  [-132.8, 52.75],
  [-127, 49.3],
  [-123.7, 48.15],
  [-114, 48.95],
  [-114.6, 50.6],
  [-119.9, 60.05],
]

/** Fit the province after bearing and pitch. In a tilted Mercator view a
 * ground offset (u, v) projects to (u, v cos(pitch)) / (1 - k v).
 * Invert the vertical margins, then fit both sloping sides. */
export function provinceCamera(width: number, height: number, fov: number, terrain: boolean) {
  const wide = width > height * 1.12 && width >= 560
  const pitch = wide ? (terrain ? 47 : 37) : terrain ? 37 : 24
  const bearing = wide ? 14 : -3
  const sin = Math.sin((bearing * Math.PI) / 180)
  const cos = Math.cos((bearing * Math.PI) / 180)
  const turned = envelope.map(([lon, lat]) => {
    const [x, y] = lngLatToMercator(lon, lat)
    return [x * cos + y * sin, y * cos - x * sin]
  })
  const top = Math.min(height * 0.25, wide ? 70 : 96) - height / 2
  const bottom = height / 2 - Math.min(height * 0.15, 48)
  const left = 16 - width / 2
  const right = width / 2 - Math.min(57, width * 0.2)
  const tilt = (pitch * Math.PI) / 180
  const k = (Math.sin(tilt) * 2 * Math.tan((fov * Math.PI) / 360)) / height
  const north = top / (Math.cos(tilt) + top * k)
  const south = bottom / (Math.cos(tilt) + bottom * k)
  const mid = (north + south) / 2
  const minY = Math.min(...turned.map((p) => p[1]))
  const maxY = Math.max(...turned.map((p) => p[1]))
  const y = (minY + maxY) / 2
  const minX = Math.min(...turned.map(([x, v]) => x + left * (v - y) * k))
  const maxX = Math.max(...turned.map(([x, v]) => x + right * (v - y) * k))
  const scale = Math.min((south - north) / (maxY - minY), ((right - left) * (1 - k * mid)) / (maxX - minX))
  const cx = (minX + maxX - ((left + right) * (1 - k * mid)) / scale) / 2
  const cy = y - mid / scale
  return {
    center: mercatorToLngLat(cx * cos - cy * sin, cx * sin + cy * cos),
    zoom: Math.log2(scale / 512),
    bearing,
    pitch,
  }
}

/** The same layout reserves space for map controls, pinned labels, featured
 * sites and towns. The box includes the full label background and badge. */
export function labelSpace(width: number, height: number, obstacles: LabelBox[]) {
  const heading = Math.min(350, width - 60)
  const headingHeight = width < 600 ? 120 : 143
  const layout = createLabelLayout({
    width,
    height,
    zoom: 0,
    gap: 3,
    obstacles: [
      { x: heading / 2, y: headingHeight / 2, width: heading, height: headingHeight },
      { x: width - 29, y: 142, width: 58, height: 284 },
      { x: width / 2, y: height - 16, width, height: 32 },
      ...obstacles,
    ],
  })
  return (x: number, y: number, w: number, offset: number, town = false) => {
    if (x < 0 || y < 0 || x > width || y > height) return null
    const above = [x, y - offset]
    const right = [x + w / 2 + (town ? 7 : 14), y]
    const left = [x - w / 2 - (town ? 7 : 14), y]
    const positions = town
      ? [right, left, above]
      : [above, right, left, [x, y + 27], [x - w * 0.4, y - offset], [x + w * 0.4, y - offset]]
    const chosen = layout.place({ alternatives: positions.map(([cx, cy]) => [{ x: cx, y: cy, width: w, height: 19 }]) })
    return chosen?.boxes[0] ?? null
  }
}

export const siteShape = (group: string) =>
  group === 'Exploration' ? 'diamond' : group === 'Smelters' ? 'square' : undefined
