import type { RadarVolume } from '../radar-volume/types'
import demUrl from './el-reno-dem.png?url'
import { groundInk } from './groundInk'
import { domainKm } from './projection'

/**
 * USGS 3DEP, public domain. Retrieved 2026-12-29 from
 * https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?bbox=-98.46%2C35.10%2C-97.47%2C35.90&bboxSR=4326&size=480%2C384&imageSR=4326&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&adjustAspectRatio=false&f=image
 * Original GeoTIFF SHA256 491421af16e6c8544ad7422942849b223c0738f816fe622cfe2d29982dff15cf
 * gdal_translate -of PNG -ot Byte -scale 256 574.75 0 255 elreno.tif el-reno-dem.png
 * Pixel centres, NW row first. Each code represents 256 + code * 1.25 metres.
 */
const RELIEF_BOUNDS = [-98.46, 35.1, -97.47, 35.9]
export function hasRelief(volume: RadarVolume) {
  return RELIEF_BOUNDS.every((v, i) => v === volume.bounds[i])
}

export interface Relief {
  width: number
  height: number
  metres: Float32Array
}

// The renderer, sections and flight readout share a single local 3DEP decode.
let elevation: Relief | undefined
let surface: Promise<HTMLCanvasElement> | undefined
export function reliefElevation() {
  return elevation
}

const atmosphericRelief = new WeakMap<Float32Array, Relief>()

/** A stable, north-first source grid shared by the shader and CPU sampling. */
export function volumeRelief(volume: RadarVolume): Relief | undefined {
  if (volume.terrain) return volume.terrain
  if (volume.atmosphere) {
    const { terrain, grid } = volume.atmosphere
    if (terrain.length !== grid.width * grid.height) return undefined
    let relief = atmosphericRelief.get(terrain)
    if (!relief) {
      relief = { width: grid.width, height: grid.height, metres: terrain }
      atmosphericRelief.set(terrain, relief)
    }
    return relief
  }
  return hasRelief(volume) ? reliefElevation() : undefined
}

export function loadRelief(volume: RadarVolume) {
  if (!hasRelief(volume)) return Promise.reject(new Error('Outside the El Reno terrain extent.'))
  return (surface ??= renderRelief(volume).catch((error) => {
    surface = undefined
    throw error
  }))
}

async function renderRelief(volume: RadarVolume) {
  const image = new Image()
  image.src = demUrl
  await image.decode()
  const canvas = document.createElement('canvas')
  const w = (canvas.width = image.naturalWidth)
  const h = (canvas.height = image.naturalHeight)
  if (w !== 480 || h !== 384) throw new Error('Unexpected El Reno terrain dimensions.')
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(image, 0, 0)
  const pixels = ctx.getImageData(0, 0, w, h)
  const rgba = pixels.data
  const [east, north] = domainKm(volume, 1)
  const dx = (east * 1000) / w
  const dy = (north * 1000) / h
  const dem = Float32Array.from({ length: w * h }, (_, i) => 256 + 1.25 * rgba[4 * i])
  for (let i = 0; i < dem.length; i++) {
    // Central differences, 16x slope for shading and a NW light 45 degrees above the horizon.
    const mx = (8 * (dem[i % w < w - 1 ? i + 1 : i] - dem[i % w > 0 ? i - 1 : i])) / dx
    const my = (8 * ((dem[i - w] ?? dem[i]) - (dem[i + w] ?? dem[i]))) / dy
    const light = (Math.SQRT1_2 + (mx - my) * 0.5) / Math.sqrt(1 + mx * mx + my * my)
    const tint = (dem[i] - 277) / 267
    const shade = (light - Math.SQRT1_2) * 110
    rgba[4 * i] = 48 + 116 * tint + shade
    rgba[4 * i + 1] = 101 + 74 * tint + shade
    rgba[4 * i + 2] = 126 + 5 * tint + 0.7 * shade
  }
  ctx.putImageData(pixels, 0, 0)
  elevation = { width: w, height: h, metres: dem }
  return canvas
}

function trace(path: Path2D, positions: GeoJSON.Position[], closed: boolean) {
  if (!positions.length) return
  path.moveTo(positions[0][0], positions[0][1])
  for (let i = 1; i < positions.length; i++) path.lineTo(positions[i][0], positions[i][1])
  if (closed) path.closePath()
}

const surfaces = new WeakMap<Float32Array, HTMLCanvasElement>()

/** Model or ETOPO elevation tint and lighting, independent of vertical exaggeration. */
export function atmosphericGround(volume: RadarVolume, shadeSeaLevel = true) {
  const relief = volumeRelief(volume)
  if (!relief) return null
  const { width, height, metres: dem } = relief
  if (dem.length !== width * height) return null
  const cached = shadeSeaLevel && surfaces.get(dem)
  if (cached) return cached
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const pixels = ctx.createImageData(width, height)
  const [east, north] = domainKm(volume, 1)
  const dx = (east * 1000) / width
  const dy = (north * 1000) / height
  const sample = (i: number, fallback: number) => (Number.isFinite(dem[i]) ? dem[i] : fallback)
  // The Florida coast spans just 104 m. Use a local colour scale and slope
  // contrast while retaining the original metres for displacement and labels.
  const coastal = volume.site === 'KTBW' && !!volume.terrain
  const interior = volume.site === 'HRDPS'
  const boost = volume.atmosphere ? 3.5 : coastal ? 8 : 1.4
  for (let i = 0; i < dem.length; i++) {
    const z = dem[i]
    if (!Number.isFinite(z)) continue
    // Central differences, NW lighting, stronger contrast on the coarser model grid.
    const mx = (boost * (sample(i % width < width - 1 ? i + 1 : i, z) - sample(i % width ? i - 1 : i, z))) / dx
    const my = (boost * (sample(i - width, z) - sample(i + width, z))) / dy
    const light = (Math.SQRT1_2 + (mx - my) * 0.5) / Math.sqrt(1 + mx * mx + my * my)
    const shade = (light - 0.54) * 105
    const t = Math.max(
      0,
      Math.min(1, (z - (interior ? 450 : 0)) / (coastal ? 150 : volume.site === 'GFS' ? 4200 : 1900)),
    )
    // Fall back to ETOPO's sea-level tint only without a coastline mask.
    // Deltas and low-lying inland valleys can also be at zero elevation.
    const sea = shadeSeaLevel && z === 0
    pixels.data[4 * i] = sea ? 16 : 36 + 131 * t + shade
    pixels.data[4 * i + 1] = sea ? 59 : 91 + 73 * t + shade
    pixels.data[4 * i + 2] = sea ? 87 : 84 + 67 * t + shade
    pixels.data[4 * i + 3] = 255
  }
  ctx.putImageData(pixels, 0, 0)
  // The detailed atlas caches its finished texture instead of this underlay.
  if (shadeSeaLevel) surfaces.set(dem, canvas)
  return canvas
}

const paleSurfaces = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>()

/** An elevation tint lifted towards paper for a light page, with its hue and hill shading kept. */
export function paleGround(surface: HTMLCanvasElement) {
  const cached = paleSurfaces.get(surface)
  if (cached) return cached
  const canvas = document.createElement('canvas')
  canvas.width = surface.width
  canvas.height = surface.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return surface
  ctx.drawImage(surface, 0, 0)
  ctx.fillStyle = 'rgba(255,255,255,.45)'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  paleSurfaces.set(surface, canvas)
  return canvas
}

/** Same Natural Earth geometry as the weather map. Cache the paths across frames
 * so a remote image failure or a disabled imagery layer still leaves a map. */
export function localGround(land: GeoJSON.Feature[], lines: GeoJSON.Feature[]) {
  const shore = new Path2D()
  const borders = new Path2D()
  for (const { geometry } of land) {
    const polygons =
      geometry.type === 'Polygon'
        ? [geometry.coordinates]
        : geometry.type === 'MultiPolygon'
          ? geometry.coordinates
          : []
    for (const polygon of polygons) for (const ring of polygon) trace(shore, ring, true)
  }
  for (const { geometry } of lines) {
    const segments =
      geometry.type === 'LineString'
        ? [geometry.coordinates]
        : geometry.type === 'MultiLineString'
          ? geometry.coordinates
          : []
    for (const line of segments) trace(borders, line, false)
  }
  let key = ''
  let canvas: HTMLCanvasElement
  return (volume: RadarVolume, light = false) => {
    const ink = groundInk(light)
    const [west, south, east, north] = volume.bounds
    const span = east > west ? east - west : east + 360 - west
    const id = volume.bounds.join(',') + light
    if (key === id) return canvas
    // A fresh surface makes the WebGL texture cache notice an extent change.
    canvas = document.createElement('canvas')
    const [width, height] = domainKm(volume, 1)
    const scale = 1024 / Math.max(width, height)
    canvas.width = Math.max(1, Math.round(scale * width))
    canvas.height = Math.max(1, Math.round(scale * height))
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = ink.water
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const x = canvas.width / span
    const y = canvas.height / (north - south)
    for (const offset of [-360, 0, 360]) {
      if (offset + 180 < west || offset - 180 > west + span) continue
      ctx.setTransform(x, 0, 0, -y, (offset - west) * x, north * y)
      ctx.fillStyle = ink.land
      ctx.fill(shore, 'evenodd')
      ctx.lineWidth = 1.7 / Math.sqrt(x * y)
      ctx.strokeStyle = ink.shore
      ctx.stroke(shore)
      ctx.strokeStyle = ink.border
      ctx.stroke(borders)
    }
    key = id
    return canvas
  }
}
