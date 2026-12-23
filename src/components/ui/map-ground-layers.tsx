/**
 * What the ground worker's tiles (`src/lib/groundElevation/`) are drawn as: contours, each source's
 * own, and the redraw every ground layer shares when better heights arrive.
 */
import { useEffect, useEffectEvent } from 'react'
import type { Map as MaplibreMap } from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import { TERRAIN_ATTRIBUTION } from '@/lib/forestry/terrain/terrain'
import { groundTileUrl, onRedraw, registerGroundTiles, type Tiles } from '@/lib/groundElevation/groundTiles'
import { GROUND_MAX_ZOOM } from '@/lib/groundElevation/groundTile'

export const NRCAN_CREDIT = 'NRCan HRDEM 1 m'
const MIN_ZOOM = 9
const SOURCES = ['general', 'lidar'] as const
const LINES = ['minor', 'major'] as const
const name = (source: string, part: string) => `ground-contours-${source}-${part}`
export const GROUND_CONTOUR_LINES = SOURCES.flatMap((source) => LINES.map((line) => name(source, line)))
const GROUND_CONTOUR_HEIGHTS = SOURCES.flatMap((source) => LINES.map((line) => name(source, `${line}-heights`)))

const PAINT = {
  light: { color: '#57534e', minor: 0.4, major: 0.7, halo: '#fafaf9' },
  dark: { color: '#d6d3d1', minor: 0.35, major: 0.6, halo: '#1c1917' },
  imagery: { color: '#f5f5f4', minor: 0.5, major: 0.85, halo: '#1c1917' },
} as const

const around = (tiles: Tiles): Tiles => {
  const out = new Map<string, Tiles[number]>()
  for (const [z, x, y] of tiles)
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) out.set(`${z}/${x + dx}/${y + dy}`, [z, x + dx, y + dy])
  return [...out.values()]
}

/**
 * Asks for a layer's tiles again when the ground behind them changes. Those on show stay until the
 * new ones come. `edges` for tiles that read the ones beside them too.
 */
export function useGroundRedraw(sourceOf: (map: MaplibreMap) => string | undefined, edges = false) {
  const { map, isLoaded } = useMap()
  const refresh = useEffectEvent((tiles?: Tiles) => {
    if (!map?.getStyle()) return
    const source = sourceOf(map)
    if (!source || !map.getSource(source)) return
    const wanted = tiles && edges ? around(tiles) : tiles
    map.refreshTiles(
      source,
      wanted?.map(([z, x, y]) => ({ z, x, y })),
    )
  })
  useEffect(() => {
    if (!map || !isLoaded) return
    registerGroundTiles()
    return onRedraw((tiles) => refresh(tiles))
  }, [map, isLoaded])
}
type ShadedTile = {
  tileID: { key: string; canonical: { z: number; x: number; y: number } }
  dem?: { backfillBorder: (from: unknown, dx: number, dy: number) => void }
  needsHillshadePrepare?: boolean
}
/**
 * Shaded tiles borrow a row of cells from those beside them. MapLibre does not lend them again when a
 * tile is replaced, which leaves a dark line at its edge, so this does as each one loads.
 */
export function useJoinedShade(sourceOf: (map: MaplibreMap) => string | undefined) {
  const { map, isLoaded } = useMap()
  const shades = useEffectEvent((source?: string) => !!map && !!source && sourceOf(map) === source)
  useEffect(() => {
    if (!map || !isLoaded) return
    const tiles = new Map<string, ShadedTile>()
    const at = (z: number, x: number, y: number) => `${z}/${x}/${y}`
    const join = (event: { sourceId?: string; tile?: ShadedTile }) => {
      const { tile } = event
      if (!tile?.dem || !shades(event.sourceId)) return
      const { z, x, y } = tile.tileID.canonical
      tiles.delete(at(z, x, y))
      tiles.set(at(z, x, y), tile)
      if (tiles.size > 150) tiles.delete(tiles.keys().next().value!)
      for (const dx of [-1, 0, 1])
        for (const dy of [-1, 0, 1]) {
          const beside = dx || dy ? tiles.get(at(z, x + dx, y + dy)) : undefined
          if (!beside?.dem) continue
          tile.dem.backfillBorder(beside.dem, dx, dy)
          beside.dem.backfillBorder(tile.dem, -dx, -dy)
          beside.needsHillshadePrepare = true
        }
      tile.needsHillshadePrepare = true
      map.triggerRepaint()
    }
    const listener = join as unknown as (event: object) => void
    map.on('data', listener)
    return () => {
      map.off('data', listener)
    }
  }, [map, isLoaded])
}
/** The source a layer reads, for layers whose source is named by the component that adds them. */
export const sourceOfLayer = (layer: string) => (map: MaplibreMap) => map.getLayer(layer)?.source

function ContourRedraw({ source }: { source: string }) {
  useGroundRedraw(() => source, true)
  return null
}

/** Contours under the basemap's labels, with their heights up close. */
export function GroundContours({ dark, imagery }: { dark: boolean; imagery: boolean }) {
  const { map, isLoaded } = useMap()
  const paint = PAINT[imagery ? 'imagery' : dark ? 'dark' : 'light']
  const painted = useEffectEvent(() => paint)
  useEffect(() => {
    if (!map || !isLoaded) return
    registerGroundTiles()
    const now = painted()
    const labels = map.getStyle().layers?.find((layer) => layer.type === 'symbol')?.id
    for (const source of SOURCES) {
      const id = `ground-contours-${source}`
      if (!map.getSource(id))
        map.addSource(id, {
          type: 'vector',
          tiles: [groundTileUrl(source)],
          minzoom: MIN_ZOOM,
          maxzoom: GROUND_MAX_ZOOM,
          attribution: source === 'lidar' ? NRCAN_CREDIT : TERRAIN_ATTRIBUTION,
        })
      LINES.forEach((line, major) => {
        const shared = { source: id, 'source-layer': 'contours' }
        const filter = [major ? '>' : '==', ['get', 'level'], 0] as ['>' | '==', ['get', string], number]
        if (!map.getLayer(name(source, line)))
          map.addLayer(
            {
              id: name(source, line),
              type: 'line',
              ...shared,
              minzoom: MIN_ZOOM,
              filter,
              layout: { 'line-join': 'round' },
              // Up close few lines cross the map, so they are drawn thick enough to follow.
              paint: {
                'line-width': ['interpolate', ['linear'], ['zoom'], 12, major ? 0.9 : 0.5, 15, major ? 1.8 : 1.1],
                'line-color': now.color,
                'line-opacity': major ? now.major : now.minor,
              },
            },
            labels,
          )
        if (!map.getLayer(name(source, `${line}-heights`)))
          map.addLayer({
            id: name(source, `${line}-heights`),
            type: 'symbol',
            ...shared,
            minzoom: major ? 12 : 15,
            filter,
            layout: {
              'symbol-placement': 'line',
              'symbol-spacing': 300,
              'text-field': ['concat', ['to-string', ['get', 'ele']], ' m'],
              'text-font': ['Montserrat Medium', 'Open Sans Regular', 'Noto Sans Regular', 'Noto Sans CJK JP Regular'],
              'text-size': ['interpolate', ['linear'], ['zoom'], 12, 10, 15, 12],
            },
            paint: { 'text-color': now.color, 'text-halo-color': now.halo, 'text-halo-width': 1.2 },
          })
      })
    }
    return () => {
      if (!map.getStyle()) return
      for (const id of [...GROUND_CONTOUR_LINES, ...GROUND_CONTOUR_HEIGHTS]) if (map.getLayer(id)) map.removeLayer(id)
      for (const source of SOURCES)
        if (map.getSource(`ground-contours-${source}`)) map.removeSource(`ground-contours-${source}`)
    }
  }, [map, isLoaded])

  useEffect(() => {
    if (!map || !isLoaded) return
    for (const id of GROUND_CONTOUR_LINES) {
      if (!map.getLayer(id)) continue
      map.setPaintProperty(id, 'line-color', paint.color)
      map.setPaintProperty(id, 'line-opacity', id.endsWith('major') ? paint.major : paint.minor)
    }
    for (const id of GROUND_CONTOUR_HEIGHTS) {
      if (!map.getLayer(id)) continue
      map.setPaintProperty(id, 'text-color', paint.color)
      map.setPaintProperty(id, 'text-halo-color', paint.halo)
    }
  }, [map, isLoaded, paint])

  return SOURCES.map((source) => <ContourRedraw key={source} source={`ground-contours-${source}`} />)
}
