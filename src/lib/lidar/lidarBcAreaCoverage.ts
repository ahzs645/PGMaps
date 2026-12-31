/**
 * How much of an area each LidarBC product covers, measured in BC Albers, and how much of a raster's
 * listed footprint can hold elevations. A DEM or DSM is made from its survey's point cloud, so where the
 * survey published no point-cloud tile the raster holds no elevations: on three NDMP Floodplains 2019
 * sheets read in full (093i003, 093b020, 093g055; `docs/research/bc-lidar-portal.md`, **Listed is not
 * covered**) no 1:2,500 square without a point-cloud tile had a single elevation. The converse is not
 * exact (a point-cloud tile can hold a sliver of points), so the share is an upper bound, worded "at
 * most". A survey with no point-cloud tiles anywhere in the index (the oldest sheets) cannot be checked
 * this way and says so.
 *
 * No DOM and no network.
 */
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import { area, intersection, manyUnion, toAlbers } from '@/lib/geo/albersOverlay'
import { LIDAR_BC_PRODUCTS, type LidarBcProductId } from './bcLidarIndex'
import { surveyKey, surveyParts, type AreaIndex, type AreaShape, type TileOutline } from './lidarBcArea'

/**
 * Below this share of its part of the area, a raster tile is likely empty there: its survey's
 * point-cloud tiles meet it only along an edge. Sheet 093i003 under one 1:2,500 square (1/64, 1.6%)
 * is partial, not empty: its file has elevations there.
 */
export const LIKELY_EMPTY_BELOW = 0.001
/** From this share, a raster tile's part of the area is all under its survey's point-cloud tiles. */
export const COVERED_FROM = 0.98

/**
 * `listed`: a point-cloud tile, which holds its survey's returns. For a raster, `covered`, `partial` or
 * `likely-empty` by its survey's point-cloud tiles, or `unknown` where the survey has none in the index.
 */
export type TileVerdict = 'listed' | 'covered' | 'partial' | 'likely-empty' | 'unknown'

export interface TileCoverage {
  /** `<product>:<OBJECTID>`, unique across products. */
  id: string
  productId: LidarBcProductId
  tile: TileOutline
  survey: string
  /** Area of the tile inside the area, m². */
  inAreaM2: number
  /** Share of the area the tile covers. */
  shareOfArea: number
  /**
   * Share of the tile's part of the area under its survey's point-cloud tiles: at most this much of it
   * can hold elevations. `null` for point clouds, and for rasters whose survey has no point clouds listed.
   */
  withPointClouds: number | null
  verdict: TileVerdict
  /**
   * The part of the area that can hold this tile's data, in BC Albers: the tile's part of the area,
   * less what its survey's point-cloud tiles leave out. `null` when there is none.
   */
  canHold: Geometry | null
}

export interface ProductCoverage {
  productId: LidarBcProductId
  tiles: number
  /** Share of the area inside a listed tile. */
  listedShare: number
  /**
   * Share of the area that can hold this product's data: listed tiles under their survey's point
   * clouds, plus listed tiles that cannot be checked. Equal to `listedShare` for point clouds.
   */
  possibleShare: number
  /** Part of `possibleShare` from tiles the index cannot check. */
  uncheckedShare: number
  truncated: boolean
}

export interface SurveyCoverage {
  key: string
  year: number
  project: string
  /** Share of the area under this survey's point-cloud tiles. */
  pointCloudShare: number
  /** False when the survey has no point-cloud tiles anywhere in the index. */
  checkable: boolean
  products: { productId: LidarBcProductId; tiles: number; listedShare: number; possibleShare: number }[]
}

export interface AreaCoverage {
  areaM2: number
  products: ProductCoverage[]
  /** Newest first. */
  surveys: SurveyCoverage[]
  /** Tiles with ground inside the area (a tile only touching its edge is left out). */
  tiles: TileCoverage[]
}

export const tileId = (productId: LidarBcProductId, tile: Pick<TileOutline['properties'], 'OBJECTID'>) =>
  `${productId}:${tile.OBJECTID}`

const share = (part: number, whole: number) => (whole > 0 ? Math.min(1, Math.max(0, part / whole)) : 0)
const unionArea = (list: (Geometry | null)[]) => area(manyUnion(list.filter((g): g is Geometry => g != null)))

export function verdictFor(withPointClouds: number | null, pointCloud: boolean): TileVerdict {
  if (pointCloud) return 'listed'
  if (withPointClouds == null) return 'unknown'
  if (withPointClouds < LIKELY_EMPTY_BELOW) return 'likely-empty'
  return withPointClouds >= COVERED_FROM ? 'covered' : 'partial'
}

/** Measures `index` (from `readAreaIndex`) over `shape`. */
export function areaCoverage(shape: AreaShape, index: AreaIndex): AreaCoverage {
  const block = toAlbers(shape)
  const areaM2 = area(block)
  if (!(areaM2 > 0)) throw Error('The area has no extent.')

  interface Part {
    productId: LidarBcProductId
    tile: TileOutline
    survey: string
    g: Geometry
  }
  const parts: Part[] = []
  for (const { productId, tiles } of index.products)
    for (const tile of tiles) {
      const g = intersection(toAlbers(tile.geometry), block)
      if (g) parts.push({ productId, tile, survey: surveyKey(tile.properties), g })
    }

  const pointCloudParts = new Map<string, Geometry[]>()
  for (const part of parts)
    if (part.productId === 'pointcloud')
      pointCloudParts.set(part.survey, [...(pointCloudParts.get(part.survey) ?? []), part.g])
  const pointCloudUnion = new Map([...pointCloudParts].map(([key, list]) => [key, manyUnion(list)]))
  // Surveys with point-cloud tiles anywhere in the index read, under this shape or not: an index read
  // for several blocks is measured over each block too, and a survey flown under one is known.
  const listedPointClouds = new Set(
    index.products
      .filter((p) => p.productId === 'pointcloud')
      .flatMap((p) => p.tiles.map((t) => surveyKey(t.properties))),
  )
  /** Whether the index can say where a survey's rasters hold elevations. */
  const checkable = (survey: string) =>
    pointCloudUnion.has(survey) || listedPointClouds.has(survey) || index.pointCloudsElsewhere[survey] === true

  const tiles: TileCoverage[] = []
  for (const part of parts) {
    const id = tileId(part.productId, part.tile.properties)
    const inAreaM2 = area(part.g)
    const pointCloud = part.productId === 'pointcloud'
    let withPointClouds: number | null = null
    let canHold: Geometry | null = part.g
    if (!pointCloud && checkable(part.survey)) {
      const under = pointCloudUnion.get(part.survey)
      canHold = under ? intersection(part.g, under) : null
      withPointClouds = share(area(canHold), inAreaM2)
    }
    tiles.push({
      id,
      productId: part.productId,
      tile: part.tile,
      survey: part.survey,
      inAreaM2,
      shareOfArea: share(inAreaM2, areaM2),
      withPointClouds,
      verdict: verdictFor(withPointClouds, pointCloud),
      canHold,
    })
  }

  const products: ProductCoverage[] = index.products.map(({ productId, truncated }) => {
    const own = tiles.filter((t) => t.productId === productId)
    const ownParts = parts.filter((p) => p.productId === productId)
    return {
      productId,
      tiles: own.length,
      listedShare: share(unionArea(ownParts.map((p) => p.g)), areaM2),
      possibleShare: share(unionArea(own.map((t) => t.canHold)), areaM2),
      uncheckedShare: share(unionArea(own.filter((t) => t.verdict === 'unknown').map((t) => t.canHold)), areaM2),
      truncated,
    }
  })

  const surveys = [...new Set(tiles.map((t) => t.survey))].map((key): SurveyCoverage => {
    const own = tiles.filter((t) => t.survey === key)
    const { year, project } = surveyParts(key)
    return {
      key,
      year,
      project,
      pointCloudShare: share(area(pointCloudUnion.get(key) ?? null), areaM2),
      checkable: checkable(key),
      products: LIDAR_BC_PRODUCTS.flatMap(({ id }) => {
        const list = own.filter((t) => t.productId === id)
        if (!list.length) return []
        return [
          {
            productId: id,
            tiles: list.length,
            listedShare: share(
              unionArea(parts.filter((p) => p.survey === key && p.productId === id).map((p) => p.g)),
              areaM2,
            ),
            possibleShare: share(unionArea(list.map((t) => t.canHold)), areaM2),
          },
        ]
      }),
    }
  })
  surveys.sort((a, b) => b.year - a.year || a.project.localeCompare(b.project))
  return { areaM2, products, surveys, tiles }
}
