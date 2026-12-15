import { miniMapSearchText, miniMapMatches } from '@/lib/mapApps/miniMapPresentation'
import type { SavedMiniApp } from './files'

export function matchingMiniMaps(maps: SavedMiniApp[], search: string) {
  if (!search.trim()) return maps
  return maps.filter(({ manifest }) => miniMapMatches(miniMapSearchText(manifest), search))
}
