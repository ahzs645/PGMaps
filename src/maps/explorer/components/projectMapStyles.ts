import { useLayoutEffect, useMemo } from 'react'
import * as maplibregl from 'maplibre-gl'
import { useAtomValue } from '@effect/atom-react'
import { projectAtom } from '../state/fieldNotes'
import { localStyle, ONLINE_STYLE_CREDIT } from '@/lib/fieldNotes/streetStyle'
import { tileId, readPmtilesHeader } from '@/lib/fieldNotes/streetTiles'
import { fontRanges } from '@/lib/fieldNotes/streetTransfer'
import { sheetStyle } from '@/lib/fieldNotes/sheetTiles'
import { streetIndex, type ProjectMap } from '@/lib/fieldNotes/projectMaps'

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
function prepare(m: ProjectMap) {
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
  const style = (dark: boolean): maplibregl.StyleSpecification =>
    ({
      ...localStyle('local', root, dark),
      glyphs: root + '/fonts/{fontstack}/{range}.pbf',
      sources: {
        area: {
          type: 'vector',
          minzoom: minZoom,
          maxzoom: maxZoom,
          bounds,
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
        : tiles.get(tileId(Number(z), Number(x), Number(y))),
  }
}
export function useProjectStyles(field: boolean) {
  const p = useAtomValue(projectAtom)
  const selected = field ? p.maps?.[p.activeMap ?? -1] : undefined
  const source = useMemo(() => selected && prepare(selected), [selected])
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
