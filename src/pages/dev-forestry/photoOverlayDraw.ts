/**
 * What visual quality draws over an own photo: its layers (`photoLayers.ts`) for the shared drawing
 * (`src/lib/photoMatching/photoDraw.ts`), the features themselves (the scene's blocks, openings, landform, private land
 * and views of interest, the features check's reads, and any the page adds), and the polygon layers a click on the photo
 * names. See docs/forestry-visual-quality-own-photo-redesign-2026-11-17.md, §2.3.
 *
 * Free of DOM and network access.
 */
import { closestOnPhotoSegment } from '@/lib/fieldNotes/photoSheet'
import type { SheetSymbol } from '@/lib/mapSheet/symbols'
import {
  photoDrawOps as sharedDrawOps,
  type DrawnFeature,
  type PhotoDrawInput as SharedDrawInput,
} from '@/lib/photoMatching/photoDraw'

import type { PhotoFeature, PhotoFeaturePaths } from './photoOverlay'
import { PHOTO_FEATURE_SOURCES, type Box, type PhotoFeatureReads } from './photoFeatures'
import { isPhotoLayerId, photoLayer, photoLayerSymbol, type PhotoLayerId } from './photoLayers'
import { preparePickLayer, type PhotoPickLayer } from './photoPick'
import type { ForestryScene } from './scene'
import type { PolygonGeometry } from './visibility'

export { partsFromPathData, photoDrawScale, simplifyPart } from '@/lib/photoMatching/photoDraw'
export type { DrawnFeature, PhotoDraw } from '@/lib/photoMatching/photoDraw'

/** A tap next to a visible line can identify it without changing the ground reading under the tap. */
export function photoLineAt(drawn: readonly DrawnFeature[], x: number, y: number, radius: number) {
  let best = radius * radius
  let found: PhotoFeaturePaths | null = null
  for (const { paths } of drawn) {
    if (!isPhotoLayerId(paths.layer)) continue
    const layer = photoLayer(paths.layer)
    if (!layer.pickable || layer.candidate || layer.geometry !== 'line') continue
    for (const part of paths.visibleParts) {
      for (let i = 1; i < part.length; i++) {
        const { distance2 } = closestOnPhotoSegment(x, y, part[i - 1], part[i])
        if (distance2 <= best) {
          best = distance2
          found = paths
        }
      }
    }
  }
  return found
}

/** Layers whose features are named on the photo, and whether as the leading label. */
const LABELLED: Partial<Record<PhotoLayerId, 'primary' | 'secondary'>> = {
  proposedBlocks: 'primary',
  landform: 'secondary',
  viewsOfInterest: 'secondary',
  sensitivityUnits: 'secondary',
}

export type PhotoDrawInput = Omit<SharedDrawInput, 'symbolOf' | 'labelOf'> & {
  /** The symbols of added layers, by key (`customLayerKey`); a built-in layer's comes from `photoLayerSymbol`. */
  symbols?: Readonly<Record<string, SheetSymbol>>
  /** The figure style the scene's roles take; the default style's when absent. */
  styleId?: string | null
}

/** The shared drawing with visual quality's layers. */
export const photoDrawOps = ({ symbols, styleId, ...input }: PhotoDrawInput) =>
  sharedDrawOps({
    ...input,
    symbolOf: (layer, properties = {}) =>
      symbols?.[layer] ?? (isPhotoLayerId(layer) ? photoLayerSymbol(layer, properties, styleId) : null),
    labelOf: (layer) => LABELLED[layer as PhotoLayerId],
  })

// ---------------------------------------------------------------- the features

const polygonal = (geometry: GeoJSON.Geometry): geometry is PolygonGeometry =>
  geometry.type === 'Polygon' || geometry.type === 'MultiPolygon'

/** Features the page adds for layers the photo cannot read itself (inventory, candidates, viewpoints). */
export type PhotoExtraFeatures = Partial<Record<PhotoLayerId, readonly PhotoFeature[]>>

/** Which features each layer holds: from the scene, from the features check's reads, and from the page. */
export function photoOverlayFeatures(
  scene: Pick<ForestryScene, 'targets' | 'masks' | 'viewsOfInterest'> | null | undefined,
  reads: Partial<PhotoFeatureReads> | null | undefined,
  extras: PhotoExtraFeatures = {},
): PhotoFeature[] {
  const features: PhotoFeature[] = []
  for (const target of scene?.targets ?? []) {
    const layer: PhotoLayerId =
      target.role === 'block' ? 'proposedBlocks' : target.role === 'harvested' ? 'openings' : 'landform'
    features.push({ layer, id: target.id, label: target.name, geometry: target.geometry })
  }
  for (const mask of scene?.masks ?? [])
    if (mask.kind === 'private')
      features.push({ layer: 'privateLand', id: mask.id, label: mask.name, geometry: mask.geometry })
  for (const view of scene?.viewsOfInterest ?? [])
    features.push({
      layer: 'viewsOfInterest',
      id: view.id,
      label: view.name,
      geometry: { type: 'Point', coordinates: [view.lng, view.lat] },
    })
  for (const source of PHOTO_FEATURE_SOURCES) {
    const read = reads?.[source.id]
    if (read?.status !== 'ready') continue
    for (const feature of read.collection.features) {
      if (!feature.geometry) continue
      const properties: Record<string, unknown> = {
        ...(feature.properties ?? {}),
        ...(source.id === 'wetlands' ? { kind: 'wetland' } : source.id === 'lakes' ? { kind: 'lake' } : {}),
      }
      const name = properties.GNIS_NAME_1 ?? properties.GNIS_NAME ?? properties.ROAD_SECTION_NAME
      features.push({
        layer: source.photoLayer,
        ...(feature.id !== undefined ? { id: feature.id } : {}),
        ...(typeof name === 'string' && name ? { label: name } : {}),
        properties,
        geometry: feature.geometry,
      })
    }
  }
  for (const [layer, list] of Object.entries(extras) as Array<[PhotoLayerId, readonly PhotoFeature[]]>)
    for (const feature of list) features.push({ ...feature, layer })
  return features
}

/**
 * The polygon layers a click on the photo names, prepared once (`preparePolygons`, never a point test in a loop):
 * only layers that are pickable and drawn as areas, and only parts inside the ground the camera sees.
 */
export function photoPickLayers(features: readonly PhotoFeature[], within?: Box | null): PhotoPickLayer[] {
  const byLayer = new Map<string, Array<{ id?: string | number; label?: string; geometry: PolygonGeometry }>>()
  for (const feature of features) {
    // An added layer is drawn, never read under a click.
    if (!isPhotoLayerId(feature.layer)) continue
    const layer = photoLayer(feature.layer)
    if (!layer.pickable || layer.geometry !== 'area' || !polygonal(feature.geometry)) continue
    const list = byLayer.get(layer.id) ?? []
    list.push({
      ...(feature.id !== undefined ? { id: feature.id } : {}),
      ...(feature.label !== undefined ? { label: feature.label } : {}),
      geometry: feature.geometry,
    })
    byLayer.set(layer.id, list)
  }
  return [...byLayer].map(([id, list]) => preparePickLayer(id, list, within ?? undefined))
}
