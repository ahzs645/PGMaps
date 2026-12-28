import { FieldGroup, ListItem, Text } from '@expo/ui'
import { useContext, useDeferredValue, useEffect, useState } from 'react'
import { DangerButton } from '../../components/native/DangerButton'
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
import { SavedResults, type SavedSearch } from '../../search/SavedResults'
import { MapIcon } from './MapCatalogue'

export function SavedPage({
  w,
  search,
  tabHeight,
  destinations,
}: {
  search: SavedSearch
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
  const text = useDeferredValue(query.trim())
  const term = text.toLowerCase()
  const favourites = w.saved
  return (
    <MapPage
      title="Saved"
      destinations={destinations}
      tabHeight={tabHeight}
      onPageScroll={w.onPageScroll}
      onClose={() => w.setPanel(null)}
      search={{ value, hasText: !!query, prompt: 'Search everything saved here', onChange: setQuery }}
    >
      {!term ? <DownloadsLink w={w} /> : null}
      {!term ? (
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
          <FieldGroup.SectionFooter>
            <Text>Favourites open online. Download an area to use it offline.</Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
      ) : null}
      {term ? <SkiDownloads w={w} search={term} /> : null}
      {text ? (
        <SavedResults
          text={text}
          favourites={w.saved}
          downloads={w.downloads.areas}
          search={search}
          showFavourite={w.showFavourite}
          useArea={w.useArea}
        />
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
        <DangerButton
          label="Remove favourite…"
          testID="remove-favourite"
          onPress={() =>
            Alert.alert('Remove favourite?', item.title, [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Remove', style: 'destructive', onPress: () => w.remove(item) },
            ])
          }
        />
      </FieldGroup.Section>
    </>
  )
}
