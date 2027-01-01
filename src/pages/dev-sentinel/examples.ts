import proj4 from 'proj4'
import type { History } from './bcHistory'
import { type Sample } from './analysis'

// Each row aligns with a scene id. Only non-null band ratios carry a scale.
function expand(ids: string[], site: { values: (number | null)[][]; total: number }): Sample[] {
  const decode = (v: number | null) => (v === null ? null : v / 10000)
  return ids.map((id, index) => {
    const date = id.split('_')[2]
    const [clear, ndvi, nbr, nbr2] = site.values[index]
    return {
      id,
      date: date.slice(0, 4) + '-' + date.slice(4, 6) + '-' + date.slice(6),
      clear: clear!,
      total: site.total,
      ndvi: decode(ndvi),
      nbr: decode(nbr),
      nbr2: decode(nbr2),
    }
  })
}

export type Point = [number, number]
type Delta = {
  ids: string[]
  grid: (number | null)[][][]
}

// Rectangles in Sentinel tile 10UDV, one kilometre per side. Each contains 2,500 native 20 m cells.
function square(index: number) {
  const row = Math.floor(index / 5),
    col = index % 5
  const toLonLat = (dx: number, dy: number) =>
    proj4('+proj=utm +zone=10 +datum=WGS84 +units=m +no_defs', 'EPSG:4326', [
      494120 + (col + dx) * 1000,
      5438180 - (row + dy) * 1000,
    ]) as Point
  const nw = toLonLat(0, 0)
  return {
    id: String.fromCharCode(65 + row) + (col + 1),
    point: toLonLat(0.5, 0.5),
    ring: [nw, toLonLat(0, 1), toLonLat(1, 1), toLonLat(1, 0), nw],
    hectares: 100,
  }
}
type Forest = {
  sites: { id: string; point: Point; history: History; annual: number[][] }[]
  outlines: { id: string; geometry: GeoJSON.Polygon }[]
}
export function makeExamples(delta: Delta, pg: Forest) {
  const fields = delta.grid.map((values, i) => ({
    ...square(i),
    samples: expand(delta.ids, { values, total: 2500 }),
  }))
  const forests = pg.sites.map((site) => ({
    id: site.id,
    point: site.point as Point,
    history: site.history,
    annual: site.annual,
    name: site.id === 'fire' ? 'Fire perimeter' : site.id === 'overlap' ? 'Harvest and fire' : 'Harvested area',
  }))
  const outlines: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: pg.outlines.map(({ id, geometry }) => ({
      type: 'Feature',
      properties: { id },
      geometry: geometry as GeoJSON.Polygon,
    })),
  }

  return { fields, forests, outlines, fieldBounds: fields.flatMap((f) => f.ring as Point[]) }
}
export type Examples = ReturnType<typeof makeExamples>
