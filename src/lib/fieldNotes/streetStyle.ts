export const ONLINE_STYLE_CREDIT = 'OpenFreeMap © OpenMapTiles, data © OpenStreetMap contributors'
/**
 * The font the app's own labels (station ticks, checks) are set in on the online map. A symbol layer
 * that names none asks the style's glyph server for MapLibre's default stack (Open Sans, Arial
 * Unicode MS), which OpenFreeMap does not hold: the request answers 404 and no label draws. Liberty's
 * own layers use Noto Sans.
 */
export const ONLINE_LABEL_FONT = ['Noto Sans Regular']
// The OpenFreeMap glyph server supplies Noto for bold numbers and trail names.
export const ONLINE_BOLD_LABEL_FONT = ['Noto Sans Bold']
/** OpenMapTiles layers only. No external style, remote fonts, sprite sheets or online fallback. */
export function localStyle(uri: string | undefined, folder: string, dark: boolean) {
  const background = {
    id: 'background',
    type: 'background',
    paint: { 'background-color': dark ? '#20282e' : '#f2efe7' },
  }
  if (!uri) return { version: 8, sources: {}, layers: [background] }
  const layer = (id: string, type: string, paint: object, options: object = {}) => ({
    id: 'area-' + id,
    source: 'area',
    'source-layer': id,
    type,
    paint,
    ...options,
  })
  const label = {
    'text-color': dark ? '#ffffff' : '#324252',
    'text-halo-color': dark ? '#182231' : '#ffffff',
    'text-halo-width': 1.4,
  }
  const text = { 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']], 'text-font': ONLINE_LABEL_FONT }
  return {
    version: 8,
    glyphs: folder.replace(/\/$/, '') + '/{range}.pbf',
    sources: { area: { type: 'vector', url: 'pmtiles://' + uri, attribution: ONLINE_STYLE_CREDIT } },
    layers: [
      background,
      layer('landcover', 'fill', { 'fill-color': dark ? '#243e35' : '#dcead2' }),
      layer('park', 'fill', { 'fill-color': dark ? '#244c3c' : '#c4e4b8' }),
      layer('water', 'fill', { 'fill-color': dark ? '#143956' : '#a0d3ef' }),
      layer('waterway', 'line', { 'line-color': dark ? '#275a7b' : '#80bfdc', 'line-width': 1.5 }),
      layer('building', 'fill', { 'fill-color': dark ? '#465158' : '#d9d1c7' }),
      layer(
        'transportation',
        'line',
        {
          'line-color': [
            'match',
            ['get', 'class'],
            ['motorway', 'trunk', 'primary'],
            dark ? '#dba45b' : '#edae57',
            ['path', 'track', 'rail'],
            dark ? '#627b79' : '#a1ad9d',
            dark ? '#778590' : '#ffffff',
          ],
          'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.6, 12, 1.7, 16, 6, 19, 16],
        },
        { layout: { 'line-cap': 'round', 'line-join': 'round' } },
      ),
      layer('transportation_name', 'symbol', label, {
        minzoom: 12,
        layout: { ...text, 'text-size': 11, 'symbol-placement': 'line' },
      }),
      layer('place', 'symbol', label, { layout: { ...text, 'text-size': 14 } }),
    ],
  }
}
