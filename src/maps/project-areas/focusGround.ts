/**
 * A focused area cut into pieces that share the same flights (LidarBC's acquisition footprints) and the
 * same listed point clouds (its tiles, by year and stated density). The map's views, the legend's shares
 * and the hover card all read these pieces, so they cannot disagree. Measured in BC Albers, as the
 * published figures are (`build-bcts-lidar-coverage.py`). JSTS is large, so the layer imports this file
 * when an area is focused. No DOM and no network.
 */
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js'

import {
  area,
  factory,
  intersection,
  intersects,
  manyUnion,
  polygonal,
  robust,
  toAlbers,
  toLngLat,
} from '@/lib/geo/albersOverlay'
import type { AreaShape } from '@/lib/lidar/lidarBcArea'
import type { YearFootprint } from '@/lib/lidar/lidarBcFootprints'

import { describeGround, type FocusGround, type GroundPiece, type ListedCloud } from './focusShapes'

/** Polygons smaller than this are where a tile's edge and its footprint's do not quite meet. */
const SLIVER_M2 = 1000

function less(a: Geometry, b: Geometry): Geometry | null {
  if (!intersects(a, b)) return a
  const left = robust((x, y) => OverlayOp.difference(x, y) as Geometry, a, b)
  return area(left) > 0 ? left : null
}

/** The geometry without its slivers, or `null` when it was nothing else. */
function solid(g: Geometry | null): Geometry | null {
  if (!g) return null
  const whole = polygonal(g)
  const parts: Geometry[] = []
  for (let i = 0; i < whole.getNumGeometries(); i++) {
    const part = whole.getGeometryN(i) as Geometry
    if (area(part) >= SLIVER_M2) parts.push(part)
  }
  if (!parts.length) return null
  return parts.length === 1 ? parts[0] : (factory.createMultiPolygon(parts as never) as unknown as Geometry)
}

export interface ListedTile extends ListedCloud {
  shape: AreaShape
}

export function focusGround(
  shape: AreaShape,
  tiles: readonly ListedTile[],
  footprints: readonly YearFootprint[],
): FocusGround {
  interface Cut {
    g: Geometry
    flights: number[]
    listed: ListedCloud[]
  }
  const whole = toAlbers(shape)
  const wholeM2 = area(whole)
  let cuts: Cut[] = [{ g: whole, flights: [], listed: [] }]
  const cutBy = (by: Geometry | null, mark: (cut: Cut) => Partial<Cut>) => {
    if (!by) return
    cuts = cuts.flatMap((cut) => {
      const inside = solid(intersection(cut.g, by))
      if (!inside) return [cut]
      const outside = solid(less(cut.g, by))
      return [{ ...cut, ...mark(cut), g: inside }, ...(outside ? [{ ...cut, g: outside }] : [])]
    })
  }
  for (const { year, shape: flown } of [...footprints].sort((a, b) => a.year - b.year))
    cutBy(toAlbers(flown), (cut) => ({ flights: [...cut.flights, year] }))

  // Joined before they meet the area: clipping Alberni's 127 tiles to its outline one by one took 5.6 s.
  const groups = new Map<string, { cloud: ListedCloud; shapes: Geometry[] }>()
  for (const { shape: outline, year, density } of tiles) {
    const key = `${year}|${density}`
    const group = groups.get(key) ?? { cloud: { year, density }, shapes: [] }
    group.shapes.push(toAlbers(outline))
    groups.set(key, group)
  }
  for (const { cloud, shapes } of [...groups.values()].sort((a, b) => a.cloud.year - b.cloud.year))
    cutBy(manyUnion(shapes), (cut) => ({ listed: [...cut.listed, cloud] }))

  const pieces = cuts.map(
    ({ g, flights, listed }): GroundPiece => ({
      shape: toLngLat(g),
      pct: (100 * area(g)) / wholeM2,
      flights,
      listed,
    }),
  )
  return describeGround(pieces)
}
