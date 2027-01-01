/**
 * The coverage page's two inputs and one output: an area taken from a block file or a drawn shape, and
 * the tiles a person picked, written as a link list, a CSV and outlines. LidarBC's files cannot be
 * fetched by the page (no CORS), so a selection leaves as links the reader downloads with a browser
 * or a download manager.
 *
 * No DOM and no network.
 */
import type { CatalogueSearch } from './stacCatalogue'
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import { blockNames } from '@/lib/featureNames'
import { joinShapes } from '@/lib/geo/albersOverlay'
import { productById, storedFile, type LidarBcProductId } from './bcLidarIndex'
import type { AreaShape, TileOutline } from './lidarBcArea'
import { csvPlain } from '@/lib/csv'

export interface AreaChoice {
  label: string
  shape: AreaShape
}

const isPolygon = (f: Feature): f is Feature<Polygon | MultiPolygon> =>
  f.geometry?.type === 'Polygon' || f.geometry?.type === 'MultiPolygon'

function inLonLat(shape: AreaShape) {
  const polygons = shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates
  return polygons.every((p) => p.every((ring) => ring.every(([x, y]) => Math.abs(x) <= 180 && Math.abs(y) <= 90)))
}

/**
 * The polygons of an imported file, each named by its block attribute, as areas to check. A file in a
 * projection that was not reprojected (a shapefile without its `.prj`) is refused with that reason.
 */
export function areaChoices(collection: FeatureCollection): AreaChoice[] {
  const polygons = collection.features.filter(isPolygon)
  if (!polygons.length) throw Error('The file has no polygons. Import a block outline (a polygon).')
  if (!polygons.every((f) => inLonLat(f.geometry)))
    throw Error(
      'The polygons are not in longitude and latitude. Include the shapefile’s .prj in the zip, or export the block as KML or GeoJSON.',
    )
  // Named as the visual quality page names blocks: the block's own id, else a number within its
  // operating area (`src/lib/featureNames.ts`).
  const names = blockNames(
    polygons.map((f) => f.properties ?? {}),
    'Polygon',
  )
  return polygons.map((f, i) => ({ label: names[i], shape: f.geometry }))
}

/** Several polygons as one area (overlaps dissolved). */
export function joinedArea(choices: readonly AreaChoice[]): AreaShape {
  if (choices.length === 1) return choices[0].shape
  return joinShapes(choices.map((c) => c.shape))
}

export interface PickedTile {
  /** `<product>:<OBJECTID>`. */
  id: string
  productId: LidarBcProductId
  tile: TileOutline
}

const linkOf = (picked: PickedTile) => storedFile(productById(picked.productId)!, picked.tile.properties).url

/** One download link a line, in the order picked, for `wget -i` or a download manager. */
export function pickedLinks(picked: readonly PickedTile[]): string {
  return picked.flatMap((p) => (linkOf(p) ? [linkOf(p)!] : [])).join('\n') + '\n'
}

export function pickedCsv(picked: readonly PickedTile[]): string {
  const header = [
    'product',
    'grid',
    'format',
    'map_tile',
    'year',
    'project',
    'density_pts_m2',
    'cell_size',
    'projection',
    'url',
  ]
  const rows = picked.map(({ productId, tile }) => {
    const product = productById(productId)!
    const file = storedFile(product, tile.properties)
    const p = tile.properties
    return [
      product.label,
      product.grid,
      file.format,
      p.maptile,
      p.year,
      p.oper_name,
      p.density,
      p.spacing,
      p.projection,
      file.url,
    ]
  })
  return [header, ...rows].map((row) => row.map(csvPlain).join(',')).join('\n') + '\n'
}

export function pickedGeoJson(picked: readonly PickedTile[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: picked.map(({ productId, tile }) => ({
      type: 'Feature',
      geometry: tile.geometry,
      properties: { product: productId, ...tile.properties, url: linkOf({ id: '', productId, tile }) },
    })),
  }
}

/** Match the actual stored URL. A COPC, another flight or a sibling DSM has its own size. */
export function catalogueSizes(search?: CatalogueSearch | null) {
  const sizes = new Map<string, number>()
  for (const group of search?.acquisitions ?? []) {
    for (const asset of [...group.dem.map((t) => t.dem), ...group.pointclouds.map((t) => t.laz)]) {
      if (asset.bytes != null && Number.isSafeInteger(asset.bytes) && asset.bytes > 0)
        sizes.set(asset.href, asset.bytes)
    }
  }
  return sizes
}

export function pickedBytes(picked: readonly PickedTile[], sizes?: ReadonlyMap<string, number>) {
  let bytes = 0,
    unmeasured = 0,
    estimated = 0
  for (const p of picked) {
    const exact = sizes?.get(linkOf(p) ?? '')
    const median = productById(p.productId)?.medianBytes
    if (exact != null) bytes += exact
    else if (median == null) unmeasured++
    else {
      estimated++
      bytes += median
    }
  }
  return { bytes, unmeasured, estimated }
}
