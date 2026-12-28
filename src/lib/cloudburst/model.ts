export type View = { lat: number; lon: number; zoom: number }
export type Tool = 'burst' | 'pour' | 'soak'
export const tools = [
  { value: 'burst', label: 'Burst', hint: 'Drag to pan. Hold to grow a cloud, release for rain.' },
  { value: 'pour', label: 'Pour', hint: 'Drag to pan. Hold, then drag to pour rain.' },
  { value: 'soak', label: 'Soak', hint: 'Drag to pan. Hold, then slide up or down to adjust rain.' },
] as const
export const layers = [
  ['places', 'Place labels'],
  ['peaks', 'Peak labels'],
  ['water', 'Water labels'],
  ['streets', 'Streets'],
  ['land', 'Land use'],
  ['motion', 'Animate water'],
] as const
export type Options = Record<(typeof layers)[number][0], boolean> & { tool: Tool; unit: 'm' | 'ft' }
export const defaults: Options = {
  tool: 'burst',
  places: true,
  peaks: true,
  water: true,
  streets: true,
  land: false,
  motion: true,
  unit: 'm',
}
export type Command = 'drain' | 'north' | 'in' | 'out' | 'retry' | View
export const home = { lat: 53.915039, lon: -122.7905, zoom: 12.4 }
export const neighbourhood = { lat: 53.915039, lon: -122.800525, zoom: 16.09 }
export const gallery = [
  { name: 'Prince George', region: 'British Columbia, Canada', ...home },
  { name: 'Bednesti Park', region: 'Prince George, British Columbia', ...neighbourhood },
  { name: 'Mānoa Valley', region: 'Oʻahu, Hawaiʻi', lat: 21.316, lon: -157.808, zoom: 13.5 },
  { name: 'Hanalei Valley', region: 'Kauaʻi, Hawaiʻi', lat: 22.1638, lon: -159.51425, zoom: 13.55 },
  { name: 'Milford Sound / Piopiotahi', region: 'Fiordland, New Zealand', lat: -44.636, lon: 167.895, zoom: 12.5 },
  { name: 'Niagara Falls', region: 'Ontario and New York', lat: 43.0815, lon: -79.0738, zoom: 14.9 },
  { name: 'San Francisco', region: 'California, USA', lat: 37.792, lon: -122.428, zoom: 13.6 },
  { name: 'La Paz', region: 'Bolivia', lat: -16.506, lon: -68.128, zoom: 13 },
  { name: 'Porto', region: 'Portugal', lat: 41.141, lon: -8.614, zoom: 14 },
  { name: 'Pittsburgh', region: 'Pennsylvania, USA', lat: 40.441, lon: -80.009, zoom: 13.25 },
  { name: 'Chongqing', region: 'China', lat: 29.564, lon: 106.579, zoom: 12.85 },
  { name: 'Kamo River', region: 'Kyoto, Japan', lat: 35.029, lon: 135.773, zoom: 14.15 },
  { name: 'Mount Fuji', region: 'Honshu, Japan', lat: 35.361, lon: 138.727, zoom: 11.8 },
  { name: 'Mount Roraima', region: 'Venezuela', lat: 5.16, lon: -60.765, zoom: 12.25 },
  { name: 'Ngorongoro Crater', region: 'Tanzania', lat: -3.17, lon: 35.587, zoom: 11.4 },
  { name: 'Faroe Islands', region: 'North Atlantic', lat: 62.19, lon: -6.96, zoom: 9.45 },
  { name: 'Grand Canyon', region: 'Arizona, USA', lat: 36.105, lon: -112.12, zoom: 10.9 },
  { name: 'Bromo Tengger', region: 'East Java, Indonesia', lat: -7.945, lon: 112.95, zoom: 12.35 },
  { name: 'Rocky Mountains', region: 'Colorado, USA', lat: 40.25, lon: -105.75, zoom: 9.15 },
  { name: 'Yosemite Valley', region: 'California, USA', lat: 37.741, lon: -119.605, zoom: 11.65 },
  { name: 'Himalayas', region: 'South Asia', lat: 30, lon: 83.5, zoom: 4.55 },
]
export function nameFor(view: View) {
  return gallery.find((p) => Math.abs(p.lat - view.lat) < 1e-6 && Math.abs(p.lon - view.lon) < 1e-6)?.name
}
export function viewHash({ zoom, lat, lon }: View) {
  return '#' + zoom.toFixed(2) + '/' + lat.toFixed(6) + '/' + lon.toFixed(6)
}
export function parseView(hash: string): View | undefined {
  const parts = hash.replace(/^#\/?/, '').split('/')
  if (parts.length !== 3 || parts.some((p) => !p.trim() || !Number.isFinite(Number(p)))) return
  const [zoom, lat, lon] = parts.map(Number)
  if (zoom < 4 || zoom > 18 || Math.abs(lat) > 85 || Math.abs(lon) > 180) return
  return { zoom, lat, lon }
}

export const ramp = ['#f8e6bc', '#f7dfa9', '#f8d99c', '#f7d490', '#f8d085', '#f6ca7e']
export const landHint = 'Green marks woodland. Amber marks residential, commercial and industrial land.'
export const credits = 'AWS Terrain Tiles · OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors'
export const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v))
export function heightLabel(m: number, unit: Options['unit']) {
  return Math.round(unit === 'ft' ? m / 0.3048 : m).toLocaleString() + ' ' + unit
}
export function volumeLabel(m3: number, unit: Options['unit']) {
  if (unit === 'ft') {
    const acreFeet = m3 / (43560 * 0.3048 ** 3)
    return acreFeet.toLocaleString(undefined, { maximumSignificantDigits: 3 }) + ' ac-ft'
  }
  return m3.toLocaleString(undefined, { maximumFractionDigits: 0 }) + ' m³'
}

export const galleryPrompt = 'Gallery, lat/lon or Cloudburst link'
const simplify = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
export function destinations(query: string) {
  const text = query.trim()
  if (!text) return gallery
  // Parse pasted locations locally. Never visit a URL from the search box.
  const coords = text.match(/^([+-]?\d+(?:\.\d+)?)(?:\s*[,/]\s*|\s+)([+-]?\d+(?:\.\d+)?)$/)
  const view = coords
    ? parseView('13/' + coords[1] + '/' + coords[2])
    : parseView(text.slice(text.lastIndexOf('#') + 1))
  if (view) return [{ ...view, name: nameFor(view) ?? view.lat + ', ' + view.lon, region: 'Zoom ' + view.zoom }]
  const term = simplify(text)
  return gallery.filter((p) => simplify(p.name + ' ' + p.region).includes(term))
}
