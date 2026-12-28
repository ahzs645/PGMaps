/** MapLibre styles for a map held in memory (streets, a sheet or an image): no network, for Explorer's projects and trips. */
import { useLayoutEffect, useMemo } from 'react'
import * as maplibregl from 'maplibre-gl'
import { localStyle, ONLINE_STYLE_CREDIT } from '@/lib/fieldNotes/streetStyle'
import { tileId, readPmtilesHeader } from '@/lib/fieldNotes/streetTiles'
import { fontRanges } from '@/lib/fieldNotes/streetTransfer'
import { sheetStyle } from '@/lib/fieldNotes/sheetTiles'
import { streetIndex, type ProjectMap, type StreetMap } from '@/lib/fieldNotes/projectMaps'

const handlers = new Map<string, (path: string[]) => Uint8Array | undefined>()
let registered = false
let nextSource = 0
function register() {
  if (registered) return
  maplibregl.addProtocol('pgfield', async ({ url }) => {
    const [id, ...path] = url.slice('pgfield://'.length).split('/')
    const data = handlers.get(id)?.(path)
    return { data: data ? data.slice().buffer : new ArrayBuffer(0) }
  })
  registered = true
}
function prepare(m: ProjectMap, overview?: StreetMap) {
  const id = String(++nextSource)
  const root = 'pgfield://' + id
  if (m.kind !== 'streets') {
    const style: maplibregl.StyleSpecification = sheetStyle(
      root + '/frame.jpg',
      m.registration.corners,
      m.quadrants?.map((_, i) => root + '/' + i),
    )
    return {
      id,
      styles: { light: style, dark: style },
      load: ([path]: string[]) => (path === 'frame.jpg' ? m.image : m.quadrants?.[Number(path)]),
    }
  }
  const tiles = streetIndex(m)
  const { maxZoom, minZoom, bounds } = readPmtilesHeader(m.tiles)
  // The overview covers more ground, so it draws every level it holds.
  const wide = overview && { tiles: streetIndex(overview), ...readPmtilesHeader(overview.tiles) }
  const style = (dark: boolean): maplibregl.StyleSpecification =>
    ({
      ...localStyle('local', root, dark),
      glyphs: root + '/fonts/{fontstack}/{range}.pbf',
      sources: {
        area: {
          type: 'vector',
          minzoom: wide?.minZoom ?? minZoom,
          maxzoom: maxZoom,
          bounds: wide?.bounds ?? bounds,
          tiles: [root + '/tiles/{z}/{x}/{y}'],
          attribution: ONLINE_STYLE_CREDIT,
        },
      },
    }) as maplibregl.StyleSpecification
  return {
    id,
    styles: { light: style(false), dark: style(true) },
    load: ([kind, z, x, y]: string[]) =>
      kind === 'fonts'
        ? m.fonts[fontRanges.indexOf(x.replace('.pbf', ''))]
        : (wide && Number(z) <= wide.maxZoom ? wide.tiles : tiles).get(tileId(Number(z), Number(x), Number(y))),
  }
}
/**
 * The map's light and dark styles while mounted. Pass the same objects for as long as they are shown.
 * `overview`: streets of a wider area at low zooms, drawn as the same map.
 */
export function useSavedMapStyles(map: ProjectMap | undefined, overview?: StreetMap) {
  const source = useMemo(() => map && prepare(map, overview), [map, overview])
  useLayoutEffect(() => {
    if (!source) return
    register()
    handlers.set(source.id, source.load)
    return () => {
      handlers.delete(source.id)
    }
  }, [source])
  return source?.styles
}
