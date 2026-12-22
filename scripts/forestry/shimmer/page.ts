/** The browser's half of `run.mjs`: draws a tool's own tree layer on an empty map and turns the camera. */
import { Map as MapLibreMap } from 'maplibre-gl'

import { bakeClumpAtlas, bakedImpostorAtlas, bakeImpostorAtlas } from '../../../src/pages/dev-forestry/impostorBake'
import {
  canopyRange,
  canopyTileMeters,
  forestBands,
  forestPatches,
  growForestPatch,
  isFarBand,
} from '../../../src/pages/dev-forestry/forestPatches'
import type { TreeInstance } from '../../../src/pages/dev-forestry/forest'
import { createTreeLayer } from '../../../src/pages/dev-forestry/treeLayer'
import { detailedCrownBase } from '../../../src/pages/dev-forestry/treeGeometry'
import { readForest } from '../../../src/pages/dev-ski-hills/forest'
import { treeLayer as skiTreeLayer } from '../../../src/pages/dev-ski-hills/treeLayer'
import skiTreesUrl from '../../../src/pages/dev-ski-hills/data/revelstoke-trees.bin?url'
import { blinkShare, changeShare, meanError, shownBrightness, excessShare } from './measure'

const WIDTH = 480
const HEIGHT = 270
const EYE = { lng: -122.75, lat: 53.9 }

/** The road view beside a stand, the road view across open ground to a hillside, and the ski map. */
export type Scene = 'road' | 'hillside' | 'ski'

/** A valley: level for 250 m round the eye, then a side rising one in four. */
const elevationAt = (lng: number, lat: number) => {
  const east = (lng - EYE.lng) * 111_320 * Math.cos((EYE.lat * Math.PI) / 180)
  const north = (lat - EYE.lat) * 111_320
  return Math.max(0, Math.hypot(east, north) - 250) * 0.25
}

/** Open ground round the eye, so nothing hides the hillside. */
const opening = (meters: number) => {
  const north = meters / 111_320
  const east = north / Math.cos((EYE.lat * Math.PI) / 180)
  const ring = Array.from({ length: 33 }, (_, k) => {
    const angle = (k / 32) * 2 * Math.PI
    return [EYE.lng + east * Math.cos(angle), EYE.lat + north * Math.sin(angle)]
  })
  return { type: 'Polygon', coordinates: [ring] }
}

function roadLayers(scene: Scene) {
  const bands = forestBands(3500)
  const atlas = bakedImpostorAtlas() ?? bakeImpostorAtlas()
  const clumps = bakeClumpAtlas()
  const trees = bands.map((): TreeInstance[] => [])
  const clearings = scene === 'hillside' ? [opening(600)] : []
  const inputs = { stands: [], clearings, thinnings: [], inventory: [] } as never
  for (const patch of forestPatches(EYE, bands, EYE.lat))
    trees[patch.band].push(...growForestPatch(patch, bands[patch.band], inputs, { elevationAt } as never, EYE.lat))
  // As `ForestOverlay` makes them.
  return bands.map((band, index) => {
    const far = isFarBand(band)
    const layer = createTreeLayer(`shimmer-${index}`, {
      style: 'billboard',
      atlas: far ? clumps : atlas,
      clumps: far,
      crownBaseOf: far ? undefined : detailedCrownBase,
      range: canopyRange(bands, index),
      look: 'lit',
      ...(far
        ? {
            canopyTileMeters: canopyTileMeters(band),
            tileFade: [900, 1800] as [number, number],
            skirtMeters: 45,
            hillLight: true,
          }
        : {}),
    })
    layer.setTrees(trees[index])
    layer.setEye({ ...EYE, altitudeMeters: 1.6 })
    return layer
  })
}

async function open(scene: Scene, ratio: number) {
  const box = document.createElement('div')
  box.style.cssText = `position:fixed;left:0;top:0;width:${WIDTH}px;height:${HEIGHT}px`
  document.body.append(box)
  const ski = scene === 'ski'
  const map = new MapLibreMap({
    container: box,
    pixelRatio: ratio,
    maxPitch: 180,
    maxCanvasSize: [8192, 8192],
    fadeDuration: 0,
    interactive: false,
    attributionControl: false,
    canvasContextAttributes: { preserveDrawingBuffer: true },
    style: {
      version: 8,
      sky: { 'sky-color': '#a9c4dc', 'horizon-color': '#dfe8ee', 'fog-color': '#8d9a74' },
      sources: {},
      layers: [{ id: 'ground', type: 'background', paint: { 'background-color': ski ? '#eef3f7' : '#8d9a74' } }],
    },
  })
  await new Promise((done) => map.once('load', done))
  let turn: (bearing: number) => void
  if (ski) {
    const forest = readForest(await (await fetch(skiTreesUrl)).arrayBuffer())
    // The map lies flat here, so every tree stands on it.
    forest.foot.fill(0)
    map.addLayer(skiTreeLayer('trees', forest))
    const [west, south, east, north] = forest.coverBox
    const centre: [number, number] = [(west + east) / 2, (south + north) / 2]
    turn = (bearing) => map.jumpTo({ center: centre, zoom: 14.2, pitch: 60, bearing })
  } else {
    for (const layer of roadLayers(scene)) map.addLayer(layer as never)
    // Looking up at the hillside the map's own centre would be below ground.
    map.setCenterClampedToGround(false)
    turn = (bearing) => map.jumpTo(map.calculateCameraOptionsFromCameraLngLatAltRotation(EYE, 1.6, bearing, 93))
  }
  return { map, turn, close: () => (map.remove(), box.remove()) }
}

/** The frames of one turn, `step` degrees apart, at the size they are shown. */
async function film(scene: Scene, ratio: number, frames: number, step: number) {
  const { map, turn, close } = await open(scene, ratio)
  const canvas = map.getCanvas()
  const gl = canvas.getContext('webgl2')!
  const shown: Uint8Array[] = []
  const pixels = new Uint8Array(canvas.width * canvas.height * 4)
  let picture = ''
  for (let k = 0; k < frames; k += 1) {
    await new Promise<void>((done) => {
      map.once('render', () => {
        gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
        done()
      })
      turn(20 + k * step)
      map.triggerRepaint()
    })
    shown.push(shownBrightness(pixels, canvas.width, canvas.height, ratio))
    if (k === 0) picture = canvas.toDataURL('image/png')
  }
  close()
  return { shown, picture }
}

/** Every ratio's turn against the finest one's. */
export async function shimmer(scene: Scene, ratios: number[], reference: number, frames: number, step: number) {
  const truth = await film(scene, reference, frames, step)
  const describe = (shown: Uint8Array[]) => ({
    changed: 100 * changeShare(shown),
    excess: 100 * excessShare(shown, truth.shown),
    blinked: 100 * blinkShare(shown),
    error: meanError(shown, truth.shown),
  })
  const rows = []
  for (const ratio of ratios) {
    const { shown, picture } = await film(scene, ratio, frames, step)
    rows.push({ ratio, ...describe(shown), picture })
  }
  return [...rows, { ratio: reference, ...describe(truth.shown), picture: truth.picture }]
}
