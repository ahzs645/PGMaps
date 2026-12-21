import { gunzipSync, strFromU8 } from 'fflate'
import { toByteArray } from 'base64-js'
import { WALKABILITY_MI_BANDS } from '@/maps/pgdata/walkabilityMiBands'
import type { LayerDefinition } from '@/lib/mapApps/projectScene'
import grids from './surfaces.generated'
import packedMasks from './masks.generated'
import { activeModel, combineMasks, type MaskGrid } from '@/maps/pgdata/walkabilityMaskModel'
import {
  resolveWalkabilitySurfaceModel,
  walkabilitySurfaceTuningFor,
  parseWalkabilitySurfaceTuning,
  type ResolvedWalkabilitySurfaceModel,
} from '@/maps/scorebuilder/lib/walkabilitySurface'
import type { Edits, Model } from './model'

export const mobilityLayer: LayerDefinition = {
  id: 'mobility-grid',
  data: '/data/walkability/heatmap/factor_masks.json',
  idProperty: 'band',
  labelProperty: 'label',
  fillColor: WALKABILITY_MI_BANDS[0].color,
  fillOpacity: 0.85,
  lineOpacity: 0,
  lineColor: '#ffffff',
  lineWidth: 0,
  category: {
    property: 'band',
    colors: Object.fromEntries(WALKABILITY_MI_BANDS.map((b) => [String(b.id), b.color])),
    fallback: '#94a3b8',
  },
  attribution: 'City of Prince George · Pedestrian Network Study',
}
export function hasMobilityGrid(slug: string) {
  return Object.hasOwn(grids.bySlug, slug)
}

// One polygon per horizontal band run preserves the web grid's cell edges without sending half a million polygons to MapLibre.
export function mobilityGrid(slug: string): GeoJSON.FeatureCollection {
  const packed = grids.grids[grids.bySlug[slug]]
  return gridFeatures(JSON.parse(strFromU8(gunzipSync(toByteArray(packed)))))
}

export function tuningFor(model: Model, edits: Edits) {
  if (edits.surface !== undefined) return parseWalkabilitySurfaceTuning(edits.surface)
  return walkabilitySurfaceTuningFor(model.recipe?.walkabilitySurface)
}
export function gridRecipe(model: Model, edits: Edits) {
  const weights = { ...model.weights }
  for (const { key } of model.factors) weights[key] = edits.weights[key] ?? weights[key]
  return resolveWalkabilitySurfaceModel(tuningFor(model, edits), weights)
}

// Expand only the masks in use. Release them when the project closes.
export function gridInputs() {
  const expand = (value: string) => ({ bytes: gunzipSync(toByteArray(value)) })
  const { rows, cols, imageCoordinates, cellSizeM, inside } = packedMasks
  const masks: Record<string, { bytes: Uint8Array }> = {}
  for (const [key, value] of Object.entries(packedMasks.masks)) {
    Object.defineProperty(masks, key, {
      configurable: true,
      get() {
        const mask = expand(value)
        Object.defineProperty(masks, key, { value: mask })
        return mask
      },
    })
  }
  return { rows, cols, imageCoordinates, cellSizeM, insideMask: expand(inside), masks }
}
export async function liveGrid(
  inputs: ReturnType<typeof gridInputs>,
  recipe: ResolvedWalkabilitySurfaceModel,
  signal: AbortSignal,
) {
  const { activeFactors, areaBufferM } = activeModel({ ...recipe.options, factorWeights: recipe.factorWeights })
  let last = Date.now()
  const grid = await combineMasks('field', activeFactors, areaBufferM, inputs, undefined, async () => {
    if (Date.now() - last >= 12) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      last = Date.now()
    }
    if (signal.aborted) throw Error('Cancelled')
  })
  if (signal.aborted) throw Error('Cancelled')
  return grid
}
export function gridFeatures(
  grid: Pick<MaskGrid, 'rows' | 'cols' | 'imageCoordinates'> & { rle: [number, number][] },
): GeoJSON.FeatureCollection {
  const {
    rows,
    cols,
    imageCoordinates: [tl, tr, br, bl],
    rle,
  } = grid
  const corner = (x: number, y: number) =>
    [0, 1].map((i) => {
      const top = tl[i] + ((tr[i] - tl[i]) * x) / cols
      const bottom = bl[i] + ((br[i] - bl[i]) * x) / cols
      return top + ((bottom - top) * y) / rows
    })
  let pixel = 0
  const features: GeoJSON.Feature<GeoJSON.Polygon>[] = []
  for (const [value, count] of rle) {
    const band = WALKABILITY_MI_BANDS.find((b) => b.id === value)
    const end = pixel + count
    while (pixel < end) {
      const x = pixel % cols,
        y = Math.floor(pixel / cols)
      const right = Math.min(cols, x + end - pixel)
      pixel += right - x
      if (!band) continue
      const first = corner(x, y)
      features.push({
        type: 'Feature',
        properties: { band: String(value), color: band.color, label: 'Mobility Index · ' + band.label },
        geometry: {
          type: 'Polygon',
          coordinates: [[first, corner(right, y), corner(right, y + 1), corner(x, y + 1), first]],
        },
      })
    }
  }
  if (pixel !== cols * rows) throw Error('Incomplete Mobility Index grid.')
  return { type: 'FeatureCollection', features }
}
