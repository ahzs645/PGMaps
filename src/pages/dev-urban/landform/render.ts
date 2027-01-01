import { csvRows, toWavefrontObj, type ObjVertex } from '@pgmaps/geo-toolkit/export'
import {
  buildTerrainDisplay,
  type TerrainDisplay,
  type TerrainDisplayOptions,
  type TerrainProfile,
} from '@pgmaps/geo-toolkit/grids'
import { pointInPolygon } from '@pgmaps/geo-toolkit/calculations'
import { formatMeasure } from '@/lib/format'
import type { TerrainFace } from '../../dev-forestry-roads/TerrainGround'
import type { Study } from '../types'
import type { Surface } from './sources'
import { MODES, storageMeasure, type TerrainLayer } from './analysis'

/** Compact caption for the shared map PNG. Keep arbitrary upload metadata bounded. */
export function terrainImageNote(
  surface: Surface,
  display: TerrainDisplay,
  options: {
    mode: TerrainLayer
    opacity: number
    contours: boolean
    sunAzimuth: number
    sunElevation: number
    waterLevel?: number
  },
) {
  if (!options.opacity) return 'Terrain hidden.'
  const compact = (text: string) => {
    const line = text.trim().replace(/\s+/g, ' ')
    return line.length <= 48 ? line : line.slice(0, 47) + '…'
  }
  const [min, max] = display.elevationRange
  const { mode } = options
  const parts = [
    typeof mode === 'string'
      ? MODES.find(({ value }) => value === mode)!.label
      : mode.kind === 'position'
        ? `Ridges and hollows · ${mode.radiusM} m radius · ±${mode.thresholdM} m`
        : `Static depression storage · ${storageMeasure(mode.volumeM3, 'm³')}`,
    compact(surface.name),
    surface.kind !== 'demo' && compact(surface.datum),
    `Ground ${formatMeasure(min)}–${formatMeasure(max, 'm')}`,
    options.mode === 'hillshade' && `Sun ${options.sunAzimuth}° azimuth, ${options.sunElevation}° elevation`,
    options.contours &&
      display.contours.features.length > 0 &&
      `${formatMeasure(display.contourInterval, 'm')} contours`,
    options.waterLevel != null &&
      `Water threshold ${formatMeasure(options.waterLevel, 'm', { maximumFractionDigits: 2 })}`,
  ]
  return parts.filter(Boolean).join(' · ')
}

/** Count only preview cell centres inside the site, excluding polygon holes. */
export function preview(
  surface: Surface,
  { site, bounds }: Pick<Study, 'site' | 'bounds'>,
  options: TerrainDisplayOptions,
) {
  let insideCells = 0
  const display = buildTerrainDisplay(
    {
      elevationAt(lon, lat) {
        if (!pointInPolygon(site, lon, lat)) return NaN
        insideCells++
        return surface.source.elevationAt(lon, lat)
      },
    },
    bounds,
    144,
    options,
  )
  if (!display.coveredCells)
    throw Error('No terrain samples cover this site. Check the source extent or choose another source.')
  return { display, insideCells }
}

/** Geographic coordinates of the sampled centre. They are separate from the image corners. */
function centre(display: TerrainDisplay, i: number) {
  const { width, height } = display.grid
  const [[west, north], , [east, south]] = display.coordinates
  return [
    west + (((i % width) + 0.5) / width) * (east - west),
    north - ((Math.floor(i / width) + 0.5) / height) * (north - south),
  ]
}

const columns = ['Source', 'Vertical reference', 'Source grid spacing (m)']
const metadata = (surface: Surface) => [surface.name, surface.datum, surface.spacing]

export function profileCsv(surface: Surface, profile: TerrainProfile) {
  return csvRows([
    [...columns, 'Distance (m)', 'Longitude', 'Latitude', 'Elevation (m)'],
    ...profile.points.map((point) => [...metadata(surface), point.distance, ...point.coordinate, point.elevation]),
  ])
}

export function terrainCsv(surface: Surface, display: TerrainDisplay, mode: TerrainLayer = 'elevation') {
  const { values, dx, dy } = display.grid
  const analysis = typeof mode === 'string' ? undefined : mode
  const extra =
    analysis?.kind === 'position'
      ? ['Position radius (m)', 'Relief threshold (m)', 'Topographic position index (m)', 'Terrain position']
      : analysis?.kind === 'storage'
        ? ['Depth to spill (m)', 'Static depression storage per cell (m³)']
        : []
  const rows: unknown[][] = [
    [...columns, 'Preview width (m)', 'Preview height (m)', 'Longitude', 'Latitude', 'Elevation (m)', ...extra],
  ]
  const fields = metadata(surface)
  for (let i = 0; i < values.length; i++) {
    const row: unknown[] = [...fields, dx, dy, ...centre(display, i), Number.isFinite(values[i]) ? values[i] : null]
    if (analysis?.kind === 'position') {
      const valid = Number.isFinite(analysis.offsets[i])
      row.push(
        analysis.radiusM,
        analysis.thresholdM,
        valid ? analysis.offsets[i] : null,
        valid ? analysis.classes[i] : null,
      )
    }
    if (analysis?.kind === 'storage') {
      const depth = analysis.depthM[i]
      if (Number.isFinite(depth)) row.push(depth, depth * dx * dy)
      else row.push(null, null)
    }
    rows.push(row)
  }
  return csvRows(rows)
}

export function contourGeoJson(surface: Surface, display: TerrainDisplay) {
  return JSON.stringify({
    ...display.contours,
    features: display.contours.features.map((feature) => ({
      ...feature,
      properties: {
        ...feature.properties,
        source_name: surface.name,
        vertical_reference: surface.datum,
        source_grid_m: surface.spacing,
      },
    })),
  })
}

/**
 * Build a lightweight model of this exact preview. Keep the screen sample locations
 * and skip any face touching a missing cell, even inside a downsampled face.
 * The model's local origin is the south-west image corner and z is unscaled.
 */
export function reliefFaces(display: TerrainDisplay, mode: TerrainLayer): TerrainFace[] {
  const { width, height, dx, dy, values } = display.grid
  const { pixels } = display
  const texture = typeof mode === 'string' ? pixels[mode] : mode.pixels
  const faces: TerrainFace[] = []
  const step = Math.ceil(Math.max(width, height) / 72)
  const vertex = (col: number, row: number) => ({
    x: (col + 0.5) * dx,
    y: (height - row - 0.5) * dy,
    z: values[row * width + col],
  })
  for (let row = 0; row < height - 1; row += step) {
    const south = Math.min(row + step, height - 1)
    for (let col = 0; col < width - 1; col += step) {
      const east = Math.min(col + step, width - 1)
      let covered = true
      for (let r = row; r <= south; r++)
        for (let c = col; c <= east; c++) if (!Number.isFinite(values[r * width + c])) covered = false
      if (!covered) continue
      const i = (Math.floor((row + south) / 2) * width + Math.floor((col + east) / 2)) * 4
      const wet = pixels.water?.[i + 3]
      const rgba = wet && pixels.water ? pixels.water : texture
      const shade =
        mode === 'hillshade' || wet || !pixels.hillshade[i + 3] ? 1 : 0.32 + (pixels.hillshade[i] / 255) * 0.82
      const channel = (offset: number) => Math.min(255, Math.round(rgba[i + 3] ? rgba[i + offset] * shade : 160))
      const fill = `rgb(${channel(0)} ${channel(1)} ${channel(2)})`
      // Counterclockwise from above, with positive y pointing north.
      faces.push({ vertices: [vertex(col, south), vertex(east, south), vertex(east, row), vertex(col, row)], fill })
    }
  }
  return faces
}

/** Triangulate non-planar quads for interchange. Never bake camera exaggeration into the model. */
export function terrainObj(surface: Surface, display: TerrainDisplay, faces: TerrainFace[]) {
  const [w, s] = display.coordinates[3]
  function* triangles() {
    for (const { vertices } of faces) {
      const [a, b, c, d] = vertices.map(({ x, y, z }): ObjVertex => [x, y, z])
      yield [a, b, c]
      yield [a, c, d]
    }
  }
  return toWavefrontObj([{ name: 'Terrain', faces: triangles() }], {
    comments: [
      'Site terrain preview. Local east, north and elevation in metres.',
      `WGS84 origin (longitude, latitude): ${w}, ${s}`,
      `Source: ${surface.name}`,
      `Vertical reference: ${surface.datum}`,
      `Preview spacing (m): ${display.grid.dx}, ${display.grid.dy}`,
    ],
  })
}
