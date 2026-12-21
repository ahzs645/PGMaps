import type { SavedPlace } from '@/lib/mapApps/places'

export function samePlace(a: SavedPlace, b: SavedPlace) {
  return (
    a.mode === b.mode &&
    a.title === b.title &&
    a.project === b.project &&
    a.camera.lat === b.camera.lat &&
    a.camera.lng === b.camera.lng &&
    a.camera.z === b.camera.z
  )
}
export function editFavourites(saved: SavedPlace[] = [], item: SavedPlace, action: 'save' | 'remove') {
  const others = saved.filter((p) => !samePlace(item, p))
  return action === 'save' ? [item, ...others] : others
}
