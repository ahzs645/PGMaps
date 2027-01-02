import { basemapSettings } from '../basemap/settings'
import type { Cloud } from '../cloud'
import { sourceLayerCode } from '../columns/sourceSettings'
import { EXTRA_KEYS, type ExtraKey } from './sceneExtra'

const params = (hash: string) => new URLSearchParams(hash.replace(/^#/, '').slice(0, 2000))

/** Views that had a page of their own before they became layers. Their links open the same layers. */
const OLD_PANELS: Record<string, readonly ExtraKey[]> = {
  counts: ['source'],
  structure: ['branches'],
  acquisition: ['scanner', 'occlusion'],
}

/** Layers a plot can have. A layer that is not listed stays out of the Layers panel and of links. */
export function supportsExtra(cloud: Cloud, key: ExtraKey) {
  if (key === 'source') return !!cloud.voxels && !cloud.detailTile
  return true
}

export function linkedExtras(cloud: Cloud, hash: string): ExtraKey[] {
  const p = params(hash)
  const named = [...(p.get('with')?.split(',') ?? []), ...(OLD_PANELS[p.get('panel') ?? ''] ?? [])]
  return EXTRA_KEYS.filter((key) => named.includes(key) && supportsExtra(cloud, key))
}

/** Each layer's own settings, read from a link and written back with anything unknown left out. */
type Normalize = (cloud: Cloud, hash: string) => string
export const EXTRA_SETTINGS: Partial<Record<ExtraKey, Normalize>> = {
  basemap: basemapSettings,
  source: sourceLayerCode,
}

export const extraList = (keys: readonly ExtraKey[]) => (keys.length ? '&with=' + keys.join(',') : '')

/** The part of a pasted view code that belongs to these layers. */
export function extraCode(cloud: Cloud, hash: string) {
  const named = params(hash).get('with')?.split(',') ?? []
  const keys = EXTRA_KEYS.filter((key) => named.includes(key) && supportsExtra(cloud, key))
  return extraList(keys) + keys.map((key) => EXTRA_SETTINGS[key]?.(cloud, hash) ?? '').join('')
}
