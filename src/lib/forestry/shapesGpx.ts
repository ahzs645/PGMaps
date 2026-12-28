/**
 * Block boundaries and roads as GPX 1.1, for a GPS or a phone's field app. GPX has no areas, so a
 * boundary is a track that comes back to its start, with each ring (a second part, or ground left out
 * of the middle) as a segment of its own. DOM-free.
 */
import { escapeHtml } from '@/lib/escapeHtml'

export interface FieldShape {
  name: string
  note?: string
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon | GeoJSON.LineString | GeoJSON.MultiLineString
}

export const GPX_TYPE = { mime: 'application/gpx+xml', extension: 'gpx', description: 'GPX' } as const

const pathsOf = (g: FieldShape['geometry']) =>
  g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates.flat() : g.coordinates

// The five characters HTML escapes are XML's too. The rest left out here have no way to be written in it.
const text = (value: string) => escapeHtml(value.replace(/[^\t\n\r -\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, ''))

export function shapesGpx(shapes: readonly FieldShape[], name: string) {
  if (!shapes.length) throw Error('There is no boundary or road to save yet.')
  const tracks = shapes.map(
    (s) =>
      `<trk><name>${text(s.name)}</name>${s.note ? `<desc>${text(s.note)}</desc>` : ''}` +
      pathsOf(s.geometry)
        .map(
          (path) =>
            `<trkseg>${path.map(([lng, lat]) => `<trkpt lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}"/>`).join('')}</trkseg>`,
        )
        .join('') +
      '</trk>',
  )
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="PGMaps" xmlns="http://www.topografix.com/GPX/1/1">' +
    `<metadata><name>${text(name)}</name></metadata>${tracks.join('')}</gpx>\n`
  )
}
