import { createContext, type ReactNode } from 'react'
import { geometryBounds } from '@pgmaps/geo-toolkit/calculations/geo'
import type { MapProps, MapRef } from '@pgmaps/geo-toolkit/map/map'

/** What a map says about itself when several tools take turns on one (`Map`'s `shared`). */
export interface SharedMapOptions {
  /** Opens on its own `bounds`, and gives the last view back when it leaves. */
  ownView?: boolean
  /** The tool draws the whole plan itself, so the carrier leaves its outlines out. */
  drawsPlan?: boolean
}
export type CarriedMapProps = MapProps & { shared: SharedMapOptions }

/**
 * Draws the one map a workspace carries from tool to tool, in place of a `shared` map. Null, the usual
 * case, leaves every map its own. Types only, so providing it loads no map code.
 */
export const MapCarrier = createContext<((props: CarriedMapProps) => ReactNode) | null>(null)

type ViewedMap = Pick<MapRef, 'getBounds'>
const carried = new WeakSet<object>()
export function markCarried(map: object) {
  carried.add(map)
}

/** Below this share of the view a shape is in sight but too small to work on. */
const LEAST_SHARE = 0.05

/**
 * Whether a tool should leave the view as it opens: the map came from another tool and already shows
 * this. Only for a tool framing by itself. A press on a Fit button always frames.
 */
export function keepsView(map: ViewedMap, shapes: readonly GeoJSON.Geometry[]) {
  return carried.has(map) && shows(map, shapes)
}
export function shows(map: ViewedMap, shapes: readonly GeoJSON.Geometry[]) {
  const box = geometryBounds({ type: 'GeometryCollection', geometries: [...shapes] })
  if (!box) return false
  const [west, south, east, north] = box
  const view = map.getBounds()
  const width = view.getEast() - view.getWest()
  const height = view.getNorth() - view.getSouth()
  return (
    west >= view.getWest() &&
    east <= view.getEast() &&
    south >= view.getSouth() &&
    north <= view.getNorth() &&
    Math.max((east - west) / width, (north - south) / height) >= LEAST_SHARE
  )
}
