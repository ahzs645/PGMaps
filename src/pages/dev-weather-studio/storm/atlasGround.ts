import type { AtlasDetail } from '../atlasDetail'
import type { RadarVolume } from '../radar-volume/types'
import { atmosphericGround, paleGround, volumeRelief, type Relief } from './ground'
import { groundInk } from './groundInk'
import { domainKm } from './projection'

/** The detailed atlas adds little at coarser than ~2 km per texture pixel. */
export function regionalExtent(volume: RadarVolume) {
  const [width, height] = domainKm(volume, 1)
  return width > 0 && height > 0 && Math.max(width, height) <= 2000
}

function paint(
  detail: AtlasDetail,
  volume: RadarVolume,
  terrain: HTMLCanvasElement | null,
  lines: GeoJSON.Feature[],
  light: boolean,
) {
  const ink = groundInk(light)
  const [west, south, east, north] = volume.bounds
  const span = east > west ? east - west : east + 360 - west
  const [width, height] = domainKm(volume, 1)
  const scale = 1024 / Math.max(width, height)
  const canvas = document.createElement('canvas')
  const w = (canvas.width = Math.max(1, Math.round(width * scale)))
  const h = (canvas.height = Math.max(1, Math.round(height * scale)))
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const sx = w / span,
    sy = h / (north - south)
  const shore = new Path2D(),
    lakes = new Path2D(),
    rivers = [new Path2D(), new Path2D()],
    borders = new Path2D()
  const major = width > 600 || height > 600 ? 6 : 9
  for (const shift of [-360, 0, 360]) {
    const left = west - shift,
      right = left + span
    if (left > 180 || right < -180) continue
    function visible(feature: GeoJSON.Feature) {
      const b = feature.bbox ?? feature.geometry.bbox
      return !b || (b[0] <= right && b[2] >= left && b[1] <= north && b[3] >= south)
    }
    // Preserve polygon winding, including inland views entirely inside a
    // continent. A run beyond the same edge can be reduced to a single chord.
    function trace(path: Path2D, points: GeoJSON.Position[], close: boolean) {
      let edge = 0,
        lastX = 0,
        lastY = 0,
        skipped = false
      for (let i = 0; i < points.length; i++) {
        const x = (points[i][0] - left) * sx,
          y = (north - points[i][1]) * sy
        const out = (x < -4 ? 1 : x > w + 4 ? 2 : 0) | (y < -4 ? 4 : y > h + 4 ? 8 : 0)
        if (edge & out) {
          edge &= out
          lastX = x
          lastY = y
          skipped = true
          continue
        }
        if (skipped) path.lineTo(lastX, lastY)
        if (i) path.lineTo(x, y)
        else path.moveTo(x, y)
        edge = out
        skipped = false
      }
      if (skipped) path.lineTo(lastX, lastY)
      if (close) path.closePath()
    }
    for (const f of detail.land) if (visible(f)) for (const ring of f.geometry.coordinates) trace(shore, ring, true)
    for (const f of detail.rivers)
      if (visible(f)) trace(rivers[f.properties.rank <= major ? 1 : 0], f.geometry.coordinates, false)
    for (const f of detail.lakes) if (visible(f)) for (const ring of f.geometry.coordinates) trace(lakes, ring, true)
    for (const f of lines)
      if (visible(f)) {
        if (f.geometry.type === 'LineString') trace(borders, f.geometry.coordinates, false)
        if (f.geometry.type === 'MultiLineString')
          for (const line of f.geometry.coordinates) trace(borders, line, false)
      }
  }

  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  const stroke = (path: Path2D, color: string, width: number) => {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.stroke(path)
  }
  ctx.fillStyle = ink.land
  ctx.fillRect(0, 0, w, h)
  if (terrain) {
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(light ? paleGround(terrain) : terrain, 0, 0, w, h)
  }
  const water = new Path2D(shore)
  water.rect(0, 0, w, h)
  ctx.fillStyle = ink.water
  ctx.fill(water, 'evenodd')
  stroke(shore, ink.shore, 1.7)
  ctx.setLineDash([6, 4])
  stroke(borders, ink.border, 1.4)
  ctx.setLineDash([])
  rivers.forEach((river, i) => {
    stroke(river, ink.riverEdge, 3.2 + i)
    stroke(river, i ? ink.mainRiver : ink.river, 1.6 + i * 0.8)
  })
  ctx.fillStyle = ink.lake
  ctx.fill(lakes, 'evenodd')
  stroke(lakes, ink.lakeEdge, 1.25)
  return canvas
}

// Forecast frames can carry separate copies of an identical height grid.
function sameRelief(a: Relief | undefined, b: Relief | undefined) {
  return (
    a === b ||
    (!!a && !!b && a.width === b.width && a.height === b.height && a.metres.every((m, i) => Object.is(m, b.metres[i])))
  )
}

/** Keep one regional texture per mounted scene. */
export function regionalGround(detail: AtlasDetail) {
  let key = ''
  let elevation: Relief | undefined
  let borders: GeoJSON.Feature[] | undefined
  let canvas: HTMLCanvasElement | null = null
  return (volume: RadarVolume, localRelief: HTMLCanvasElement | null, lines: GeoJSON.Feature[], light = false) => {
    if (!regionalExtent(volume)) return null
    const next = [volume.bounds.join(','), volume.site, light].join()
    const dem = volume.atmosphere || volume.terrain || localRelief ? volumeRelief(volume) : undefined
    const cached = key === next && borders === lines && sameRelief(elevation, dem)
    elevation = dem
    if (cached) return canvas
    key = next
    borders = lines
    try {
      const terrain = volume.terrain || volume.atmosphere ? atmosphericGround(volume, false) : localRelief
      canvas = paint(detail, volume, terrain, lines, light)
    } catch {
      canvas = null
    }
    return canvas
  }
}
