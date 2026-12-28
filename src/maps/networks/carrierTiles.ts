import { networkSourceLevels, type NetworkTileProvider } from '../pgdata/networkSourceLevels'

export type RgbColor = [number, number, number, number]

export type NetworkLayerDefinition = {
  id: string
  label: string
  color: RgbColor
}

export const TELUS_LAYERS: NetworkLayerDefinition[] = [
  { id: 'telus-lte', label: 'TELUS LTE', color: [30, 116, 255, 145] },
  { id: 'telus-lte-advanced', label: 'TELUS LTE Advanced', color: [15, 118, 110, 145] },
  { id: 'telus-5g', label: 'TELUS 5G', color: [139, 92, 246, 145] },
  { id: 'telus-5g-3500', label: 'TELUS 5G+ / 3500 MHz', color: [217, 70, 239, 150] },
  { id: 'telus-hspa', label: 'TELUS HSPA+', color: [100, 116, 139, 130] },
  { id: 'telus-lte-m', label: 'TELUS LTE-M', color: [249, 115, 22, 135] },
]

export const BELL_LAYERS: NetworkLayerDefinition[] = [
  { id: 'lte', label: 'Bell LTE', color: [0, 155, 135, 120] },
  { id: 'lte-advanced', label: 'Bell LTE Advanced', color: [0, 122, 255, 120] },
  { id: '5g', label: 'Bell 5G', color: [126, 87, 194, 125] },
  { id: '5g-plus', label: 'Bell 5G+', color: [196, 54, 151, 130] },
  { id: '5g-plus-advanced', label: 'Bell 5G+ Advanced', color: [236, 72, 153, 150] },
  { id: 'hspa', label: 'Bell HSPA+', color: [71, 85, 105, 115] },
  { id: 'lte-m', label: 'Bell LTE-M', color: [245, 158, 11, 120] },
]

export const ROGERS_LAYERS: NetworkLayerDefinition[] = [
  { id: '4g5g-only', label: 'Rogers 5G/5G+ only', color: [218, 41, 28, 145] },
  { id: '4g5g', label: 'Rogers combined LTE / 5G / 5G+', color: [218, 41, 28, 145] },
  { id: '5g-only', label: 'Rogers 5G only (derived)', color: [218, 41, 28, 145] },
  { id: '5g-plus-only', label: 'Rogers 5G+ only (derived)', color: [102, 21, 16, 145] },
  { id: '4g', label: 'Rogers 4G LTE', color: [252, 128, 118, 130] },
  { id: '3g', label: 'Rogers HSPA+', color: [252, 128, 118, 105] },
  { id: 'ltem', label: 'Rogers LTE-M', color: [0, 160, 183, 140] },
  { id: 'nbiot', label: 'Rogers NB-IoT', color: [34, 34, 34, 150] },
  { id: 'comp_sat', label: 'Rogers All + Satellite', color: [161, 37, 27, 145] },
]

export const DEFAULT_TELUS_VISIBLE = new Set(['telus-lte', 'telus-5g'])
export const DEFAULT_BELL_VISIBLE = new Set(['lte'])
export const DEFAULT_ROGERS_VISIBLE = new Set(['4g5g-only'])
export const { min: BELL_RASTER_MIN_ZOOM, max: BELL_RASTER_MAX_ZOOM } = networkSourceLevels('bell', 'lte')!
export const { min: ROGERS_RASTER_MIN_ZOOM, max: ROGERS_RASTER_MAX_ZOOM } = networkSourceLevels('rogers', '4g5g-only')!

export type CarrierProvider = NetworkTileProvider
export const carrierProviders = ['telus', 'bell', 'rogers'] as const
export const carrierGroups = {
  telus: { name: 'TELUS', layers: TELUS_LAYERS, defaults: DEFAULT_TELUS_VISIBLE },
  bell: { name: 'Bell', layers: BELL_LAYERS, defaults: DEFAULT_BELL_VISIBLE },
  rogers: { name: 'Rogers', layers: ROGERS_LAYERS, defaults: DEFAULT_ROGERS_VISIBLE },
} as const

export function carrierTileUrl(
  base: string,
  provider: CarrierProvider,
  layer: string,
  index?: { z: number; x: number; y: number },
) {
  const xyz = index ? [index.z, index.x, index.y].join('/') : '{z}/{x}/{y}'
  return (
    base.replace(/\/+$/, '') +
    '/' +
    provider +
    '/output/tiles/' +
    layer +
    '/' +
    xyz +
    (provider === 'telus' ? '.mvt' : '.png')
  )
}

export function availableCarriers(value: unknown) {
  if (!Array.isArray(value)) throw Error('Missing carrier tile inventory.')
  return carrierProviders.filter((p) => value.includes(p))
}

export const carrierLayerId = (provider: CarrierProvider, id: string) => provider + '-' + id

/** Leave streets readable under overlapping snapshots, including an opaque Rogers PNG. */
export function carrierOpacity(provider: CarrierProvider, color: RgbColor, visible: number) {
  const alpha = provider === 'rogers' ? 0.82 : (color[3] / 255) * (provider === 'telus' ? 0.72 : 1)
  return Math.min(alpha, 1 - Math.pow(0.5, 1 / Math.max(visible, 1)))
}

export function carrierStyles(base: string, providers: readonly CarrierProvider[]) {
  return providers.flatMap((provider) =>
    carrierGroups[provider].layers.map(({ id, label, color }) => {
      const { min, max } = networkSourceLevels(provider, id)!
      return {
        id: carrierLayerId(provider, id),
        layerId: id,
        rgba: color,
        provider,
        label,
        vector: provider === 'telus',
        color: 'rgb(' + color.slice(0, 3).join(',') + ')',
        opacity: carrierOpacity(provider, color, 1),
        standard: carrierGroups[provider].defaults.has(id),
        source: { tiles: [carrierTileUrl(base, provider, id)], minzoom: min, maxzoom: max },
      }
    }),
  )
}

/** Both clients offer only published providers. The level picker on web
 * is the union of their saved zooms, including partial levels. */
export function carrierControls(layers: ReturnType<typeof carrierStyles>, visible: Record<CarrierProvider, string[]>) {
  const levels = new Set<number>()
  const groups = carrierProviders.flatMap((id) => {
    const offered = layers.filter((layer) => layer.provider === id)
    if (!offered.length) return []
    for (const { source } of offered) for (let zoom = source.minzoom; zoom <= source.maxzoom; zoom++) levels.add(zoom)
    const name = carrierGroups[id].name
    const count = visible[id].length
    const min = Math.min(...offered.map((layer) => layer.source.minzoom))
    const max = Math.min(...offered.map((layer) => layer.source.maxzoom))
    const extra = offered
      .filter((layer) => layer.source.maxzoom > max)
      .map((layer) => layer.label + ' also has partial coverage at ' + layer.source.maxzoom)
    const levelsLabel = [name + ' ' + min + '–' + max, ...extra].join(' · ')
    return [{ id, name, count, levelsLabel, action: (count ? 'Hide ' : 'Show ') + name }]
  })
  return {
    groups,
    levels: [...levels].sort((a, b) => a - b),
    raster: layers.some((layer) => !layer.vector),
    action: groups.some((group) => group.count) ? 'Hide carrier coverage' : 'Show default coverage',
  }
}
