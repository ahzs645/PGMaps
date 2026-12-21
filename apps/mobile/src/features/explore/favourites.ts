import { Alert } from 'react-native'
import type { RefObject } from 'react'
import { webPath, type MapCamera } from '@/lib/mapApps/links'
import { cameraFor, type Place, type SavedPlace } from '@/lib/mapApps/places'
import type { MapApp } from '@/lib/mapApps/catalogue'
import type { AppState } from '../../storage/state'
import { editFavourites, samePlace } from '../../state/favourites'
import { site } from '../../maps/source'

export function savedHref(item: SavedPlace) {
  return site + webPath({ id: item.mode, project: item.project, camera: item.project ? undefined : item.camera })
}

export function favourites(
  app: MapApp,
  camera: RefObject<MapCamera>,
  saved: SavedPlace[],
  update: (edit: (s: AppState) => AppState) => Promise<void>,
  showSaved: () => void,
) {
  function target(place?: Place): SavedPlace {
    const view = place?.geometry && cameraFor(place.geometry)
    return {
      mode: app.id,
      title: (place?.title || app.title).slice(0, 300),
      camera: view || camera.current,
      ...(place?.project ? { project: place.project } : {}),
    }
  }
  function href(place?: Place) {
    return savedHref(target(place))
  }

  function isSaved(place: Place) {
    const item = target(place)
    return saved.some((p) => samePlace(item, p))
  }
  function save(place?: Place) {
    const item = target(place)
    void update((s) => ({ ...s, saved: editFavourites(s.saved, item, 'save') }))
      .then(showSaved)
      .catch((e) => Alert.alert('Could not save', String(e)))
  }
  function remove(item: SavedPlace) {
    void update((s) => ({ ...s, saved: editFavourites(s.saved, item, 'remove') })).catch((e) =>
      Alert.alert('Could not remove', String(e)),
    )
  }
  return { href, isSaved, save, remove }
}
