import {
  BufferAttribute,
  CanvasTexture,
  Color,
  DataTexture,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SRGBColorSpace,
  Texture,
} from 'three'
import type { Ground } from './catalogue'
import type { SurveyPair } from './surveys/pair'
import { bedrockPixels, type Bedrock } from './bedrock/grid'
import { layers, slopeRamp, type Display, type SiteMap } from './landmarks'

function colours(grid: Ground, slope: boolean) {
  const rgb = new Color()
  const ramp = slopeRamp.map((color) => new Color(color))
  const values = new Float32Array(grid.dm.length * 3)
  for (let i = 0; i < grid.dm.length; i++) {
    if (!slope) rgb.setHex(grid.dm[i] === null ? 0x505050 : 0xffffff)
    else if (!Number.isFinite(grid.slopes[i])) rgb.setHex(0x555d68)
    else {
      const t = Math.min(ramp.length - 1, grid.slopes[i] / 10)
      const k = Math.min(Math.floor(t), ramp.length - 2)
      rgb.copy(ramp[k]).lerp(ramp[k + 1], t - k)
    }
    rgb.toArray(values, i * 3)
  }
  return new BufferAttribute(values, 3)
}

/** Texture coordinates are at half-cell centres, the same as the top mesh and Sentinel crop. */
function mapTexture(grid: Ground, map: SiteMap, active: Display['layers'], way?: number, part = 0) {
  const canvas = document.createElement('canvas')
  canvas.width = 1792
  canvas.height = Math.round((canvas.width * grid.rows) / grid.columns)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const selected = map.features.find((feature) => feature.id === way)
  const features = selected ? [...map.features, { ...selected, paths: [selected.paths[part]] }] : map.features
  for (const [index, { layer, paths }] of features.entries()) {
    if (!active.includes(layer)) continue
    const highlight = index === map.features.length
    ctx.strokeStyle = '#08212d'
    ctx.lineWidth = highlight ? 16 : 8
    ctx.setLineDash([])
    ctx.beginPath()
    for (const path of paths) {
      for (const [i, [x, y]] of path.entries()) {
        const u = ((x + 0.5) * canvas.width) / grid.columns,
          v = ((y + 0.5) * canvas.height) / grid.rows
        if (i) ctx.lineTo(u, v)
        else ctx.moveTo(u, v)
      }
    }
    ctx.stroke()
    if (highlight) {
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 10
      ctx.stroke()
      ctx.strokeStyle = '#ff552d'
      ctx.lineWidth = 6
      ctx.stroke()
      continue
    }
    ctx.strokeStyle = layers[layer].color
    ctx.lineWidth = layer === 'water' ? 4 : 5
    if (layer === 'rail' || layer === 'line') ctx.setLineDash(layer === 'rail' ? [8, 9] : [17, 9])
    ctx.stroke()
  }
  const tex = new CanvasTexture(canvas)
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/** The viewer has its own top surface. Never modify the geometry, materials or colours
 * owned by the physical model used for GLB, Quick Look and WebXR. */
export function comparisons(grid: Ground, terrain: Mesh) {
  const original = terrain.material as MeshStandardMaterial
  const top = (terrain.geometry = terrain.geometry.clone())
  const heights = top.getAttribute('color')
  const flat = new MeshBasicMaterial({ vertexColors: true })
  const ink = new MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  })
  const sheet = new Mesh(top, ink)
  sheet.visible = false
  terrain.add(sheet)
  let slopes: BufferAttribute | undefined
  let mask: BufferAttribute | undefined
  let shared: MeshStandardMaterial | undefined
  let units: MeshStandardMaterial | undefined
  let active = ''
  return {
    show(
      display: Display,
      map: SiteMap | null,
      image: HTMLImageElement | null,
      way?: number,
      part = 0,
      pair?: SurveyPair,
      geology?: Bedrock,
    ) {
      if ((flat.map?.image ?? null) !== image) {
        flat.map?.dispose()
        flat.map = image ? new Texture(image) : null
        if (flat.map) {
          flat.map.colorSpace = SRGBColorSpace
          flat.map.anisotropy = 4
          flat.map.needsUpdate = true
        }
        flat.needsUpdate = true
      }
      const slope = display.surface === 'slope'
      if (pair && !shared) shared = new MeshStandardMaterial({ map: coverageTexture(pair), roughness: 0.96 })
      if (geology && !units) units = new MeshStandardMaterial({ map: bedrockTexture(geology), roughness: 0.96 })
      terrain.material = pair && shared ? shared : geology && units ? units : slope || image ? flat : original
      top.setAttribute(
        'color',
        slope ? (slopes ??= colours(grid, true)) : image ? (mask ??= colours(grid, false)) : heights,
      )
      const next =
        !pair && map && display.layers.length ? display.layers.join(',') + '/' + (way ?? '') + '/' + part : ''
      if (next !== active) {
        active = next
        ink.map?.dispose()
        ink.map = map && next ? mapTexture(grid, map, display.layers, way, part) : null
        ink.needsUpdate = true
        sheet.visible = !!ink.map
      }
    },
    dispose() {
      shared?.map?.dispose()
      shared?.dispose()
      units?.map?.dispose()
      units?.dispose()
      top.dispose()
      flat.map?.dispose()
      flat.dispose()
      ink.map?.dispose()
      ink.dispose()
    },
  }
}

/** The file starts at the north-west node. Upload row zero to the top of the mesh. */
export function bedrockTexture(geology: Bedrock) {
  const pixels = bedrockPixels(geology, true)
  for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3] === 0) pixels.set([95, 108, 120, 255], i)
  const map = new DataTexture(pixels, geology.columns, geology.rows)
  map.flipY = true
  map.colorSpace = SRGBColorSpace
  map.needsUpdate = true
  return map
}

/** One nearest-neighbour texel per block. DataTexture rows start at the south
 * edge of the model and the paired survey arrays start at its north edge. */
export function coverageTexture({ newer: { dm, rows, columns } }: SurveyPair) {
  const rgb = new Uint8Array(rows * columns * 4)
  const shared = [46, 207, 192, 255]
  const outside = [95, 108, 120, 255]
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < columns; x++)
      rgb.set(dm[y * columns + x] === null ? outside : shared, 4 * ((rows - y - 1) * columns + x))
  const coverage = new DataTexture(rgb, columns, rows)
  coverage.colorSpace = SRGBColorSpace
  coverage.needsUpdate = true
  return coverage
}
