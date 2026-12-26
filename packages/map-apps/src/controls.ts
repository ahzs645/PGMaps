/** Client-independent choices. Creation is a command, never a fifth destination. */
export const mapActions = [
  { id: 'point', title: 'Point', hint: 'Tap a location and add a note or form' },
  { id: 'photo', title: 'Photo', hint: 'Place a pin, then take or choose a photo' },
  { id: 'line', title: 'Line', hint: 'Mark a route and measure its distance' },
  { id: 'polygon', title: 'Polygon', hint: 'Outline an area and measure its size' },
] as const
export type MapAction = (typeof mapActions)[number]['id']

export const mapAppearances = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
] as const
export type MapAppearance = (typeof mapAppearances)[number]['value']

export const legendModes = [
  { value: 'compact', label: 'Compact' },
  { value: 'expanded', label: 'Expanded' },
] as const
export type LegendMode = (typeof legendModes)[number]['value']

/** How the phone's timeline is scrubbed. The web has the bars. */
export const timelineStyles = [
  { value: 'bars', label: 'Bars' },
  { value: 'dial', label: 'Dial' },
  { value: 'years', label: 'Years' },
] as const
export type TimelineStyle = (typeof timelineStyles)[number]['value']

export const accents = [
  { value: 'blue', label: 'Blue', light: '#1f5fbf', dark: '#8fb4ff' },
  { value: 'pine', label: 'Pine', light: '#006b58', dark: '#76debf' },
  { value: 'violet', label: 'Violet', light: '#7041b5', dark: '#c8acff' },
  { value: 'clay', label: 'Clay', light: '#a03916', dark: '#ffad89' },
] as const
export type Accent = (typeof accents)[number]['value']

export const basemaps = [
  { value: 'streets', label: 'Streets' },
  { value: 'satellite', label: 'Satellite' },
  { value: 'hybrid', label: 'Hybrid' },
  { value: 'terrain', label: 'Terrain' },
] as const
export type Basemap = (typeof basemaps)[number]['value']
export interface MapPreferences {
  legendMode?: LegendMode
  mapAppearance?: MapAppearance
  appAppearance?: MapAppearance
  accent?: Accent
  baseLayer?: Basemap
  timelineStyle?: TimelineStyle
}

export function mapPreferences(raw: unknown): MapPreferences {
  if (!raw || typeof raw !== 'object') return {}
  const values = raw as Record<string, unknown>
  const prefs: MapPreferences = {}
  for (const key of ['mapAppearance', 'appAppearance'] as const) {
    const match = mapAppearances.find((item) => item.value === values[key])
    if (match) prefs[key] = match.value
  }
  // Existing clients stored an icon-only key. Keep its small footprint on upgrade.
  const mode = values.legendMode === 'collapsed' ? 'compact' : values.legendMode
  const legend = legendModes.find((item) => item.value === mode)
  if (legend) prefs.legendMode = legend.value
  const accent = accents.find((item) => item.value === values.accent)
  const layer = basemaps.find((item) => item.value === values.baseLayer)
  if (accent) prefs.accent = accent.value
  if (layer) prefs.baseLayer = layer.value
  const style = timelineStyles.find((item) => item.value === values.timelineStyle)
  if (style) prefs.timelineStyle = style.value
  return prefs
}

export function usesDarkMap(appearance: MapAppearance | undefined, systemDark: boolean): boolean {
  if (appearance === 'light') return false
  if (appearance === 'dark') return true
  return systemDark
}

// Online only. These services never enter PGMaps downloads or project archives.
export const streetStyles = {
  light: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
  dark: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
} as const
export const cityView = { lng: -122.764593, lat: 53.909784, z: 12 } as const

const root = 'https://services.arcgisonline.com/ArcGIS/rest/services/'
const tiles = (service: string) => root + service + '/MapServer/tile/{z}/{y}/{x}'
export const imagery = {
  tiles: tiles('World_Imagery'),
  attribution: 'Imagery © Esri — Esri, Vantor, Earthstar Geographics, and the GIS User Community',
  maxZoom: 18,
}
export const reference = {
  tiles: tiles('Reference/World_Boundaries_and_Places'),
  attribution: 'Places and boundaries © Esri, HERE, Garmin, © OpenStreetMap contributors and the GIS User Community',
  maxZoom: 16,
}
export const topographic = {
  tiles: tiles('World_Topo_Map'),
  attribution:
    'Esri, HERE, Garmin, Intermap, increment P Corp., GEBCO, USGS, FAO, NPS, NRCAN, GeoBase, IGN, Kadaster NL, Ordnance Survey, Esri Japan, METI, Esri China (Hong Kong), © OpenStreetMap contributors and the GIS User Community',
  maxZoom: 16,
}
export function rasterFor(base: Basemap) {
  return base === 'streets' ? null : base === 'terrain' ? topographic : imagery
}
