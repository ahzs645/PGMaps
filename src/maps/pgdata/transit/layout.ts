import { alignStreets } from '../lib/transitAlignments'
import { STREET_ZOOM, type MapMode, type RouteInput } from '../lib/transitiveBundling'
import { LOCAL_ZOOM, stationDiagram } from './diagram'
import { GUIDE, type Exchange } from './network'
import { streetNetwork } from './streetNetwork'

// Both renderers use the same junctions and lane order. Rebuild the graph
// only when the feed changes and realign only when a route is hidden.
export function transitLayout(shapes: RouteInput[], exchanges: Exchange[]) {
  const city = stationDiagram(shapes, exchanges, 'city')
  const local = stationDiagram(shapes, exchanges)
  return (hidden: Set<string>) => {
    const overview = alignStreets(local, hidden)
    const compact = alignStreets(city, hidden, overview)
    const streets = streetNetwork(shapes, hidden)
    return (zoom: number, mode: MapMode = 'auto', showStops = false) => {
      if (mode === 'streets' || (mode === 'auto' && zoom >= STREET_ZOOM)) return streets(zoom)
      return zoom < LOCAL_ZOOM && !showStops ? compact : overview
    }
  }
}

// The 15 runs straight through both turning pairs at Tabor and 15th.
const layers = new Map(GUIDE.map(({ id }, i) => [id, id === '15' ? -1 : i]))
export const routeLayer = (id: string, focus?: string | null) => (id === focus ? -2 : (layers.get(id) ?? GUIDE.length))
