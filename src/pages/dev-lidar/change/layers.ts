import { inHarvest, insideTile, modelFor, tileStand } from './tileStand'
import { metricGrid, modelEvidence, plotOf } from './observations'
import { crownCell } from '@/lib/forestry/crowns'
import type { CustomLayerInterface } from 'maplibre-gl'
import { returnVertices, sceneLayer, sceneProjection, terrainVertices, type RGB } from '@/lib/geo/sceneLayers'
import { localFrame, surfaceHeight } from '@/lib/geo/sceneCamera'
import type { ForestScenario } from '@/lib/forestry/forestSimulation'
import { sceneStand, shrubGeometry, type Crown } from '@/lib/forestry/sceneStand'
import { imageOf, type Landscape } from './landscape'
import { cellHeights, type Tile, type View } from './surveys'

const ground: RGB = [152, 131, 106],
  low: RGB = [237, 165, 84]
const canopy: RGB[] = [
  [35, 125, 108],
  [77, 177, 131],
  [184, 222, 145],
  [252, 241, 173],
]
const delta: RGB[] = [
  [187, 74, 39],
  [248, 182, 110],
  [232, 230, 211],
  [92, 185, 174],
  [20, 100, 125],
]
const css = ([r, g, b]: RGB) => `rgb(${r},${g},${b})`
export const groundColor = css(ground)
export const lowColor = css(low)
export const heightColors = canopy.map(css)
const spectral: RGB[] = [
  [148, 58, 38],
  [233, 152, 81],
  [236, 224, 181],
  [105, 183, 154],
  [12, 89, 80],
]
export const spectralColors = spectral.map(css)
export const maskedColor: RGB = [95, 101, 115]
export const deltaColors = delta.map(css)
function interpolate(colors: RGB[], value: number): RGB {
  const t = Math.max(0, Math.min(colors.length - 1, value)),
    i = Math.min(colors.length - 2, Math.floor(t))
  const a = colors[i],
    b = colors[i + 1]
  return [a[0] + (b[0] - a[0]) * (t - i), a[1] + (b[1] - a[1]) * (t - i), a[2] + (b[2] - a[2]) * (t - i)]
}
export function heightColor(h: number) {
  return h < 0.5 ? ground : h <= 5 ? low : interpolate(canopy, (h - 5) / 10)
}

export function frameFor(tile: Tile) {
  return localFrame(tile.site)
}
function pixel(rgb: Uint8Array, k: number, channels = 3): RGB {
  return [rgb[k * channels], rgb[k * channels + 1], rgb[k * channels + 2]]
}
export { dotColor, returnMinimum, treeReturns } from '@/lib/forestry/forestScene'
function pointVertices(points: Int16Array, unit: number, onlyLow: boolean, photo?: Uint8Array) {
  const cell = (v: number) => Math.max(0, Math.min(199, 100 + Math.floor(v)))
  return returnVertices(points, unit, (h, east, north) => {
    if (onlyLow && (h < 0.5 || h > 5)) return null
    return photo ? pixel(photo, cell(east) + 200 * cell(north)) : heightColor(h)
  })
}

export const fitLegend = {
  matched: { label: 'Matched canopy', color: [41, 166, 141] },
  missed: { label: 'Missed canopy', color: [244, 170, 66] },
  excess: { label: 'Crown over gap', color: [219, 90, 115] },
  low: { label: 'Below or at 5 m', color: [55, 69, 76] },
  missing: { label: 'No LiDAR', color: [16, 30, 36] },
} satisfies Record<ReturnType<typeof crownCell>, { label: string; color: RGB }>

function meshVertices(tile: Tile, view: View, unit: number, plan: boolean, context?: Landscape) {
  const { flight, surface } = view
  const plots = metricGrid(tile.id, view)
  const footprint = surface === 'fit' ? modelFor(tile.scans[flight], view.crowns ?? 'fitted').footprint : undefined
  const { ground: z, canopy } = tile.scans[surface === 'change' ? 0 : flight]
  const study = context?.tiles[tile.id]
  const evidence = study?.masks[flight]
  const aerial = study?.photo[flight === 0 ? '2018' : '2022']
  const values = new Float32Array(40000 * 6 * 6)
  let p = 0
  const vertex = (i: number, j: number, c: RGB, light: number) => {
    values[p++] = (i - 100) * unit
    values[p++] = (100 - j) * unit
    values[p++] = (z[j * 201 + i] / 100 - (surface === 'low' ? 0.12 : 0)) * unit
    for (let k = 0; k < 3; k++) values[p++] = (c[k] * light) / 255
  }
  for (let j = 0; j < 200; j++)
    for (let i = 0; i < 200; i++) {
      const k = 201 * j + i,
        index = 200 * j + i,
        h = canopy[index] / 100
      if (z[k] === -32768 || z[k + 1] === -32768 || z[k + 201] === -32768 || z[k + 202] === -32768) continue
      let color: RGB,
        light = 1
      if (footprint) {
        color = fitLegend[crownCell(canopy[index], footprint[index])].color
      } else if (plots) {
        const value = plots[plotOf(index)]
        color = value === undefined ? maskedColor : interpolate(spectral, 2 + (surface === 'dnbr' ? -value : value) * 2)
      } else if (surface === 'shrubs' && evidence) {
        const kind = evidence.mask[index]
        const border =
          plan &&
          ((i > 0 && evidence.grid[index] !== evidence.grid[index - 1]) ||
            (j > 0 && evidence.grid[index] !== evidence.grid[index - 200]))
        color = border ? [232, 236, 228] : shrubColors[kind]
      } else if (surface === 'infrared' && aerial && study) {
        color = [study.infrared[flight][index], aerial[3 * index], aerial[3 * index + 1]]
      } else if (surface === 'change') {
        const { change } = cellHeights(tile, index)
        if (change === null) continue
        color = interpolate(delta, 2 + change / 5)
      } else if (surface === 'height') {
        if (h < 0) continue
        color = heightColor(h)
      } else {
        light = Math.max(0.4, Math.min(1.2, 0.85 + (z[k + 1] - z[k + 201]) * 0.0035))
        color = surface === 'low' ? [63, 73, 69] : h > 5 ? [97, 110, 83] : h >= 0.5 ? [167, 153, 104] : [170, 151, 121]
      }
      vertex(i, j, color, light)
      vertex(i + 1, j, color, light)
      vertex(i + 1, j + 1, color, light)
      vertex(i, j, color, light)
      vertex(i + 1, j + 1, color, light)
      vertex(i, j + 1, color, light)
    }
  return values.subarray(0, p)
}

export const shrubColors: RGB[] = [
  [57, 66, 69],
  [27, 94, 76],
  [237, 144, 52],
  [151, 201, 84],
  [215, 200, 167],
]
export const shrubLabels = ['Shadow or missing', 'Above 5 m', '0.5–5 m', 'Green below 0.5 m', 'Other ground']

function shrubs(tile: Tile, view: View, region: Landscape) {
  const scan = tile.scans[view.flight],
    mask = region.tiles[tile.id].masks[view.flight].mask
  const bushes: Crown[] = []
  for (let j = 1; j < 199; j += 2)
    for (let i = 1; i < 199; i += 2) {
      const k = j * 200 + i,
        z = scan.ground[j * 201 + i]
      if ((mask[k] !== 2 && mask[k] !== 3) || z === -32768) continue
      const seed = Math.abs(Math.sin(k * 7.38))
      bushes.push([
        i - 99.5 + seed * 0.4,
        j - 99.5 - seed * 0.4,
        z / 100,
        Math.min(2.3, Math.max(0.35, scan.canopy[k] / 100)),
        1 + seed * 1.8,
      ])
    }
  return bushes
}

type Extent = 'isolated' | 'overview' | 'tile'
function landscapeLayers(
  tile: Tile,
  view: View,
  region: Landscape,
  plan: boolean,
  cloud: boolean,
  fireDay: number | null,
  generated: boolean,
  scenario?: ForestScenario,
  extent: Extent = 'tile',
) {
  const frame = localFrame(region.center)
  const [cx, cy] = frame.offset(tile.site),
    epoch = region.epochs[view.flight]
  const id = imageOf(view),
    rgb = region.images[id],
    channels = id.length === 4 ? 3 : 4
  const height = (k: number) => epoch.ground[k] / 10 - tile.z
  const crowns: Crown[] = [],
    stems: Crown[] = []
  const sparse = region.sparse[id]
  const shadow = new Float32Array(241 * 241)
  const local = view.surface === 'landscape' && !cloud && extent !== 'overview'
  const stand = local ? tileStand(tile.scans[view.flight], view) : null
  const shade = (x: number, y: number, h: number, bare = false) => {
    const k = Math.round((y + 960 + h * 0.28) / 8) * 241 + Math.round((x + 960 - h * 0.28) / 8)
    if (k >= 0 && k < shadow.length) shadow[k] = Math.min(0.3, shadow[k] + (bare ? 0.025 : 0.17))
  }
  for (const [x, y, , h] of stand?.trees ?? []) shade(cx + x, cy + y, h)
  if (view.surface !== 'photo' && extent !== 'isolated') {
    for (let i = 0; i < epoch.trees.length; i += 3) {
      const x = epoch.trees[i],
        y = epoch.trees[i + 1],
        h = epoch.trees[i + 2] / 10
      // Either the detailed stand or the detailed points own this footprint.
      if ((cloud || local) && insideTile(x - cx, y - cy)) continue
      const u = (x + 960) / 8,
        v = (y + 960) / 8
      const z = surfaceHeight(epoch.ground, 241, u, v) / 10 - tile.z
      const bare = sparse?.[Math.round(v) * 241 + Math.round(u)]
      const group = bare ? stems : crowns
      group.push([x, y, z, h, Math.min(9, h * 0.21)])
      shade(x, y, h, !!bare)
    }
  }
  const colorAt = (k: number): RGB => {
    if (channels === 4 && !rgb[4 * k + 3]) return maskedColor
    const [r, g, b] = pixel(rgb, k, channels)
    if (fireDay !== null) {
      const day = region.localFire[k]
      if (day && day <= fireDay)
        return day >= fireDay - 1
          ? [r * 0.42 + 148, g * 0.42 + 94, b * 0.42 + 10]
          : [r * 0.58 + 88, g * 0.58 + 19, b * 0.58 + 9]
    }
    const light = 1 - shadow[k]
    return [r * light, g * light, b * light]
  }
  // Align the replacement patch to the 8 m overview mesh. Use the survey's own
  // 1 m ground at the measured stems and blend back to the overview at its edges.
  const px = Math.round(cx / 8) * 8,
    py = Math.round(cy / 8) * 8
  const data = terrainVertices(
    241,
    8,
    frame.unit,
    height,
    colorAt,
    cloud
      ? (x, y) => Math.abs(x - cx) < 98 && Math.abs(y - cy) < 98
      : local
        ? (x, y) => Math.abs(x - px) < 112 && Math.abs(y - py) < 112
        : undefined,
  )
  const layers: CustomLayerInterface[] = [sceneLayer('land', region.center, data)]
  if (stand) {
    const scan = tile.scans[view.flight]
    // Interpolate the same two triangles as the overview to avoid a blocky seam.
    const corner = ((py + 960 - 112) / 8) * 241 + (px + 960 - 112) / 8
    const patchRGB = [0, 1, 2].map((c) =>
      Float32Array.from({ length: 29 * 29 }, (_, k) => colorAt(corner + Math.floor(k / 29) * 241 + (k % 29))[c]),
    )
    const patch = terrainVertices(
      225,
      1,
      frame.unit,
      (k) => {
        const x = px + (k % 225) - 112,
          y = py + Math.floor(k / 225) - 112
        const east = x - cx,
          north = y - cy
        const base = surfaceHeight(epoch.ground, 241, (x + 960) / 8, (y + 960) / 8) / 10 - tile.z
        const edge = 100 - Math.max(Math.abs(east), Math.abs(north))
        if (edge <= 0) return base
        const z = surfaceHeight(scan.ground, 201, east + 100, north + 100) / 100
        return z < -300 ? base : base + (z - base) * Math.min(1, edge / 4)
      },
      (k) => {
        const x = px + (k % 225) - 112,
          y = py + Math.floor(k / 225) - 112
        const color = patchRGB.map((c) => surfaceHeight(c, 29, (k % 225) / 8, Math.floor(k / 225) / 8)) as RGB
        if (!view.harvest || !inHarvest(x - cx, y - cy)) return color
        // Tint the scenario footprint without claiming an aerial image of the cut.
        return [color[0] * 0.55 + 74, color[1] * 0.55 + 54, color[2] * 0.55 + 31]
      },
    )
    layers.push(sceneLayer('survey-ground', frame.point(px, py).toArray(), patch))
    layers.push(
      sceneStand(
        'survey-stand',
        tile.site,
        stand.trees,
        plan,
        'foliage',
        generated,
        scenario,
        scenario?.sentinel ? modelEvidence(tile.id, view) : undefined,
      ),
    )
  }
  if (stems.length) layers.push(sceneStand('regional-stems', region.center, stems, plan, 'bare', generated))
  if (crowns.length)
    layers.push(
      sceneStand(
        'regional-stand',
        region.center,
        crowns,
        plan,
        'foliage',
        generated,
        scenario,
        scenario?.sentinel ? modelEvidence(tile.id, view) : undefined,
      ),
    )
  return layers
}
export function surveyLayers(
  tile: Tile,
  view: View,
  plan: boolean,
  detail: boolean,
  region: Landscape | undefined,
  cloud: boolean,
  fireDay: number | null,
  generated: boolean,
  scenario?: ForestScenario,
  extent: Extent = 'tile',
) {
  const { unit } = frameFor(tile)
  const scan = tile.scans[view.flight]
  const layers: CustomLayerInterface[] = []
  const add = (id: string, vertices: Float32Array, points = false) =>
    layers.push(sceneLayer(id, tile.site, vertices, points ? (detail ? 3.8 : 2.6) : 0))
  if (view.surface === 'landscape' || view.surface === 'photo') {
    if (!region) return []
    layers.push(...landscapeLayers(tile, view, region, plan, cloud, fireDay, generated, scenario, extent))
    if (cloud) add('detail', pointVertices(scan.points, unit, false, region.tiles[tile.id].photo[imageOf(view)]), true)
  } else {
    if (view.surface !== 'points' && view.surface !== 'rgb') add('ground', meshVertices(tile, view, unit, plan, region))
    if (view.surface === 'points' || view.surface === 'low' || view.surface === 'rgb') {
      const aerial =
        view.surface === 'rgb' ? region?.tiles[tile.id].photo[view.flight === 0 ? '2018' : '2022'] : undefined
      add('returns', pointVertices(scan.points, unit, view.surface === 'low', aerial), true)
    }
    if (view.surface === 'trees')
      layers.push(
        sceneStand(
          'stand',
          tile.site,
          tileStand(scan, view).trees,
          plan,
          'foliage',
          generated,
          scenario,
          scenario?.sentinel ? modelEvidence(tile.id, view) : undefined,
        ),
      )
    if (view.surface === 'shrubs' && !plan && region) add('bushes', shrubGeometry(shrubs(tile, view, region), unit))
  }
  return layers.map((layer) => sceneProjection(layer, unit, plan))
}
