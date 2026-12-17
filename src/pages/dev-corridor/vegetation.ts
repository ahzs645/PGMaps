import { SimpleMeshLayer } from '@deck.gl/mesh-layers'
import { coniferMesh } from '@pgmaps/geo-toolkit/calculations/canopy'
import type { MapRef } from '@/components/ui/map'
import type { Vertex } from './transmission'
import { fetchJson } from '@/lib/fetchJson'
import canopyUrl from './canopy.json?url'

const scan = await fetchJson<{ crowns: number[][] }>(canopyUrl)

// One instance represents an upper-canopy sample. Radius, species and shade
// are illustrative. The measured height and horizontal position stay fixed.
const mesh = coniferMesh(7, 3)
const coarse = coniferMesh(5, 2)
const crowns = scan.crowns.map(([lon, lat, height, count]) => {
  const seed = (count * 31 + Math.round(lat * 1e7)) % 101
  const radius = Math.min(3.8, height * 0.24) * (0.76 + seed * 0.003)
  return { lon, lat, height, radius, seed }
})
type Tree = (typeof crowns)[number] & { base: number }

export function canopyRenderer(map: MapRef) {
  // Retain instance buffers during small pans. Refresh terrain when tiles settle.
  let previous: Tree[] = []
  let layer: SimpleMeshLayer<Tree> | null = null
  let cell = ''
  return (settled: boolean, moving: boolean) => {
    const center = map.getCenter()
    const low = moving || map.getZoom() < 15.5
    const key = [
      low,
      Math.floor(center.lng * 400),
      Math.floor(center.lat * 800),
      Math.floor(map.getZoom() * 2),
      Math.round(map.getBearing() / 20),
    ].join('/')
    if ((moving || !settled) && cell === key) return layer
    cell = key
    const bounds = map.getBounds()
    const west = bounds.getWest() - 0.004,
      east = bounds.getEast() + 0.004
    const south = bounds.getSouth() - 0.002,
      north = bounds.getNorth() + 0.002
    const data: Tree[] = []
    for (const tree of crowns) {
      if (low && tree.seed % 3 !== 0) continue
      const { lon, lat } = tree
      if (lon < west || lon > east || lat < south || lat > north) continue
      const base = map.queryTerrainElevation([lon, lat])
      if (base != null && Number.isFinite(base)) data.push({ ...tree, base })
    }
    if (
      previous.length === data.length &&
      data.every((t, i) => t.lon === previous[i].lon && t.lat === previous[i].lat && t.base === previous[i].base)
    )
      return layer
    previous = data
    layer = data.length
      ? new SimpleMeshLayer<Tree>({
          id: 'lidar-canopy',
          mesh: low ? coarse : mesh,
          data,
          getPosition: ({ lon, lat, base }): Vertex => [lon, lat, base],
          getScale: ({ radius, height }): Vertex => [radius, radius, height],
          getOrientation: ({ seed }): Vertex => [0, seed * 3.6, 0],
          getColor: ({ seed }) => [65 + seed * 0.52, 106 + seed * 0.46, 78 + seed * 0.16, 255],
          material: { ambient: 0.8, diffuse: 0.65, shininess: 4, specularColor: [5, 7, 6] },
        })
      : null
    return layer
  }
}
