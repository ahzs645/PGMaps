/** The browser's half of `run.mjs`: a valley side of one species, as the road view draws it. */
import { Map as MapLibreMap } from 'maplibre-gl'

import type { TreeInstance, TreeSpeciesId } from '../../../src/pages/dev-forestry/forest'
import {
  canopyRange,
  forestBands,
  forestPatches,
  growForestPatch,
  isFarBand,
} from '../../../src/pages/dev-forestry/forestPatches'
import { bakeClumpAtlas, bakedImpostorAtlas, bakeImpostorAtlas } from '../../../src/pages/dev-forestry/impostorBake'
import { detailedCrownBase } from '../../../src/pages/dev-forestry/treeGeometry'
import { createTreeLayer } from '../../../src/pages/dev-forestry/treeLayer'
import { withMeasuredTones } from '../../../src/pages/dev-forestry/treeTones'

const EYE = { lng: -122.75, lat: 53.9 }
/** Not a colour a tree has, so every pixel that is not a tree can be left out. */
const BEHIND = '#ff00ff'

/** Level for 250 m round the eye, then a side rising one in four. */
const elevationAt = (lng: number, lat: number) => {
  const east = (lng - EYE.lng) * 111_320 * Math.cos((EYE.lat * Math.PI) / 180)
  const north = (lat - EYE.lat) * 111_320
  return Math.max(0, Math.hypot(east, north) - 250) * 0.25
}

const opening = (meters: number) => {
  const north = meters / 111_320
  const east = north / Math.cos((EYE.lat * Math.PI) / 180)
  const ring = Array.from({ length: 33 }, (_, k) => {
    const angle = (k / 32) * 2 * Math.PI
    return [EYE.lng + east * Math.cos(angle), EYE.lat + north * Math.sin(angle)]
  })
  return { type: 'Polygon', coordinates: [ring] }
}

const linear = (value: number) => {
  const v = value / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}

/** Mean light (linear, 0 to 1) of the pixels trees cover, for each species. */
export async function treeTones(species: TreeSpeciesId[], matched: boolean) {
  const box = document.createElement('div')
  box.style.cssText = 'position:fixed;left:0;top:0;width:480px;height:270px'
  document.body.append(box)
  const map = new MapLibreMap({
    container: box,
    pixelRatio: 2,
    maxPitch: 180,
    fadeDuration: 0,
    interactive: false,
    attributionControl: false,
    canvasContextAttributes: { preserveDrawingBuffer: true },
    style: {
      version: 8,
      sky: { 'sky-color': BEHIND, 'horizon-color': BEHIND, 'fog-color': BEHIND, 'sky-horizon-blend': 0 },
      sources: {},
      layers: [{ id: 'ground', type: 'background', paint: { 'background-color': BEHIND } }],
    },
  })
  await new Promise((done) => map.once('load', done))
  map.setCenterClampedToGround(false)
  // To 1.5 km: the mid-distance crowns, which carry each species' own colour. Farther stems share one canopy green.
  const bands = forestBands(1500)
  const atlas = bakedImpostorAtlas() ?? bakeImpostorAtlas()
  const clumps = bakeClumpAtlas()
  const trees = bands.map((): TreeInstance[] => [])
  const inputs = { stands: [], clearings: [opening(300)], thinnings: [], inventory: [] } as never
  for (const patch of forestPatches(EYE, bands, EYE.lat))
    trees[patch.band].push(...growForestPatch(patch, bands[patch.band], inputs, { elevationAt } as never, EYE.lat))
  const layers = bands.map((band, index) => {
    const far = isFarBand(band)
    const layer = createTreeLayer(`tone-${index}`, {
      style: 'billboard',
      atlas: far ? clumps : atlas,
      clumps: far,
      crownBaseOf: far ? undefined : detailedCrownBase,
      range: canopyRange(bands, index),
      look: 'lit',
    })
    map.addLayer(layer as never)
    return layer
  })
  const canvas = map.getCanvas()
  const gl = canvas.getContext('webgl2')!
  const { width, height } = canvas
  const pixels = new Uint8Array(width * height * 4)
  const rows = []
  for (const id of species) {
    layers.forEach((layer, index) => {
      const own = trees[index].map((tree) => ({ ...tree, species: id, inventoryModel: undefined }))
      layer.setTrees(matched ? withMeasuredTones(own) : own)
      layer.setEye({ ...EYE, altitudeMeters: 1.6 })
    })
    const sum = [0, 0, 0]
    let count = 0
    let picture = ''
    // Four ways round, so the sun is behind, before and beside the eye.
    for (const bearing of [20, 110, 200, 290]) {
      await new Promise<void>((done) => {
        map.once('render', () => {
          gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
          done()
        })
        map.jumpTo(map.calculateCameraOptionsFromCameraLngLatAltRotation(EYE, 1.6, bearing, 98))
        map.triggerRepaint()
      })
      for (let k = 0; k < pixels.length; k += 4) {
        // Nothing is drawn below the ground's edge; those pixels are clear, not dark trees.
        if (pixels[k + 3] < 255) continue
        if (pixels[k] > pixels[k + 1] + 40 && pixels[k + 2] > pixels[k + 1] + 40) continue
        for (let c = 0; c < 3; c += 1) sum[c] += linear(pixels[k + c])
        count += 1
      }
      if (!picture) picture = canvas.toDataURL('image/png')
    }
    rows.push({ species: id, share: count / (4 * width * height), rgb: sum.map((value) => value / count), picture })
  }
  map.remove()
  box.remove()
  return rows
}
