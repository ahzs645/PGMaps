/**
 * The explorer's 50 m plots on the stand map: their outlines, and the way back from the 3D scene to the map they were
 * opened from. The outlines are the inventory's `support` polygons (`plots.test.ts` checks them against it), kept here
 * because that file is 3.4 MB.
 */
import type { Feature, FeatureCollection, Polygon } from 'geojson'
import { CAMERA_PARAM, formatCamera } from '../mapCamera'
import { resolveLidarRoute, toolPath } from '../workspaceTools'
import { isStandView } from './views'

type Corner = readonly [number, number]
export interface StandPlot {
  id: string
  /** LiDAR returns inside the plot. */
  returns: number
  /** South-west, south-east, north-east, north-west. */
  corners: readonly [Corner, Corner, Corner, Corner]
}
// prettier-ignore
export const STAND_PLOTS: readonly StandPlot[] = [
  { id: '0-28', returns: 660, corners: [[-122.8257574, 53.899918], [-122.8249965, 53.8999169], [-122.8249946, 53.9003663], [-122.8257555, 53.9003674]] },
  { id: '1-19', returns: 157614, corners: [[-122.8250134, 53.8958723], [-122.8242525, 53.8958712], [-122.8242506, 53.8963206], [-122.8250115, 53.8963217]] },
  { id: '4-12', returns: 135145, corners: [[-122.822744, 53.8927231], [-122.8219832, 53.892722], [-122.8219813, 53.8931714], [-122.8227421, 53.8931725]] },
  { id: '7-25', returns: 113727, corners: [[-122.8204365, 53.898562], [-122.8196756, 53.8985608], [-122.8196737, 53.8990102], [-122.8204346, 53.8990114]] },
  { id: '11-11', returns: 53955, corners: [[-122.8174202, 53.8922658], [-122.8166594, 53.8922646], [-122.8166575, 53.892714], [-122.8174183, 53.8927152]] },
  { id: '13-21', returns: 90324, corners: [[-122.8158788, 53.8967575], [-122.815118, 53.8967563], [-122.815116, 53.8972057], [-122.8158769, 53.8972069]] },
  { id: '14-6', returns: 56064, corners: [[-122.8151477, 53.8900153], [-122.8143869, 53.8900141], [-122.8143849, 53.8904635], [-122.8151457, 53.8904647]] },
]
export const standPlot = (id: string | null | undefined) => STAND_PLOTS.find((plot) => plot.id === id)

export function plotCentre({ corners: [southWest, , northEast] }: StandPlot): [number, number] {
  return [(southWest[0] + northEast[0]) / 2, (southWest[1] + northEast[1]) / 2]
}

export function plotOutlines(): FeatureCollection<Polygon> {
  return {
    type: 'FeatureCollection',
    features: STAND_PLOTS.map(
      (plot): Feature<Polygon> => ({
        type: 'Feature',
        properties: { id: plot.id },
        geometry: { type: 'Polygon', coordinates: [[...plot.corners, plot.corners[0]].map((corner) => [...corner])] },
      }),
    ),
  }
}

/** The explorer at one plot. */
export const plotPath = (id: string) => `${toolPath('explorer')}#plot=${encodeURIComponent(id)}`

/** What opening a plot leaves in the history entry, so the explorer can go back to the same view of the map. */
export interface StandReturn {
  standMap: string
}

/** The address a plot was opened from, or null when it is not one of the stand map's. */
function cameFrom(state: unknown) {
  const address = (state as Partial<StandReturn> | null)?.standMap
  if (typeof address !== 'string' || !address.startsWith('/')) return null
  const query = address.indexOf('?')
  const pathname = query < 0 ? address : address.slice(0, query)
  const route = resolveLidarRoute(pathname, query < 0 ? '' : address.slice(query))
  return route.valid && isStandView(route.tool?.id) ? route.canonical : null
}

/** Back to the view a plot was opened from, otherwise to the plot the explorer shows, otherwise to the whole tile. */
export function standReturnPath(state: unknown, plotId?: string | null) {
  const from = cameFrom(state)
  if (from) return from
  const plot = standPlot(plotId)
  if (!plot) return toolPath('stand')
  const at = formatCamera({ center: plotCentre(plot), zoom: 17.5, bearing: 0, pitch: 0 })
  return `${toolPath('stand')}?${CAMERA_PARAM}=${encodeURIComponent(at)}`
}
