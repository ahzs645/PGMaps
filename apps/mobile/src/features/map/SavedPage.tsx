import { FieldGroup, ListItem, Text } from '@expo/ui'
import { useContext, useDeferredValue, useEffect, useState } from 'react'
import { PageActive } from '../../components/native/FullScreen'
import { Alert, Share } from 'react-native'
import { mapApp } from '@/lib/mapApps/catalogue'
import { useSheetSearch } from '../../components/native/Sheet'
import { Supporting } from '../../components/native/Supporting'
import type { Workspace } from '../../maps/useMapWorkspace'
import type { SavedPlace } from '@/lib/mapApps/places'
import { RowIcon, ROW_ICONS } from '../../components/native/RowIcon'
import { samePlace } from '../../state/favourites'
import { savedHref } from '../explore/favourites'
import { MapPage, type Destination } from '../../navigation/MapPage'
import { DownloadsLink, SkiDownloads, type DownloadsLinkProps } from '../../offline/DownloadManager'
import { DownloadResults, matchingDownloads } from './DownloadResults'
import { MapIcon } from './MapCatalogue'

export function SavedPage({
  w,
  tabHeight,
  destinations,
}: {
  w: DownloadsLinkProps &
    Pick<Workspace, 'saved' | 'popPage' | 'onPageScroll' | 'showFavourite' | 'useArea'> & {
      favourite: Workspace['pageContext']['favourite']
    }
  tabHeight: number
  destinations: Destination[]
}) {
  // Only pop after the write succeeds. Keep the detail available if saving fails.
  useEffect(() => {
    const item = w.favourite
    if (item && !w.saved.some((p) => samePlace(p, item))) w.popPage(0)
  }, [w.favourite, w.saved, w.popPage])
  const value = useSheetSearch('')
  const [query, setQuery] = useState('')
  // The tab stays mounted to preserve its list. A search is local to one visit.
  const active = useContext(PageActive)
  useEffect(() => {
    if (!active && query) {
      value.set('')
      setQuery('')
    }
  }, [active, query, value])
  const term = useDeferredValue(query.trim().toLowerCase())
  const favourites = term
    ? w.saved.filter(
        (item) => item.title.toLowerCase().includes(term) || mapApp(item.mode).title.toLowerCase().includes(term),
      )
    : w.saved
  const downloads = term ? matchingDownloads(w.downloads.areas, term) : []
  return (
    <MapPage
      title="Saved"
      destinations={destinations}
      tabHeight={tabHeight}
      onPageScroll={w.onPageScroll}
      onClose={() => w.setPanel(null)}
      search={{ value, hasText: !!query, prompt: 'Search favourites and downloads', onChange: setQuery }}
    >
      {!term ? <DownloadsLink w={w} /> : null}
      {!term || favourites.length ? (
        <FieldGroup.Section title="Favourites">
          {!favourites.length ? <Text>Save a place or map view to find it here.</Text> : null}
          {favourites.map((item, i) => (
            <ListItem
              key={i}
              testID={'favourite-' + i}
              trailing={<RowIcon name={ROW_ICONS.forward} tone="muted" />}
              onPress={() => w.showFavourite(item)}
              leading={<MapIcon app={mapApp(item.mode)} size={38} />}
              supportingText={
                <Supporting>
                  {item.project
                    ? 'Project guide'
                    : mapApp(item.mode).title + ' · ' + item.camera.lat.toFixed(4) + ', ' + item.camera.lng.toFixed(4)}
                </Supporting>
              }
            >
              {item.title}
            </ListItem>
          ))}
          {!term ? (
            <FieldGroup.SectionFooter>
              <Text>Favourites open online. Download an area to use it offline.</Text>
            </FieldGroup.SectionFooter>
          ) : null}
        </FieldGroup.Section>
      ) : null}
      <DownloadResults areas={downloads} w={w} />
      {term ? <SkiDownloads w={w} search={term} /> : null}
      {term &&
      !downloads.length &&
      !favourites.length &&
      !w.skiCopies.some((h) => ('ski hills ' + h.name).toLowerCase().includes(term)) ? (
        <FieldGroup.Section>
          <Text>No matching favourites or downloads.</Text>
        </FieldGroup.Section>
      ) : null}
    </MapPage>
  )
}

export function FavouriteDetails({ w, item }: { w: Workspace; item: SavedPlace }) {
  const app = mapApp(item.mode)
  return (
    <>
      <FieldGroup.Section title={app.title === item.title ? undefined : app.title}>
        <ListItem
          leading={<MapIcon app={app} size={38} />}
          supportingText={
            <Supporting>
              {item.project ? 'Project guide' : item.camera.lat.toFixed(4) + ', ' + item.camera.lng.toFixed(4)}
            </Supporting>
          }
        >
          {item.title}
        </ListItem>
        <ListItem testID="open-favourite" leading={<RowIcon name={ROW_ICONS.open} />} onPress={() => w.visit(item)}>
          {item.project ? 'Open project' : 'Open on map'}
        </ListItem>
        <ListItem
          leading={<RowIcon name={ROW_ICONS.share} />}
          onPress={() =>
            void Share.share({ message: savedHref(item) }).catch((e) => Alert.alert('Could not share', String(e)))
          }
        >
          Share web link
        </ListItem>
      </FieldGroup.Section>
      <FieldGroup.Section>
        <ListItem
          testID="remove-favourite"
          onPress={() =>
            Alert.alert('Remove favourite?', item.title, [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Remove', style: 'destructive', onPress: () => w.remove(item) },
            ])
          }
        >
          Remove favourite…
        </ListItem>
      </FieldGroup.Section>
    </>
  )
}
