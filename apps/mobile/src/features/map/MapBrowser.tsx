import { FieldGroup, ListItem, Text } from '@expo/ui'
import { useDeferredValue, useMemo, useState } from 'react'
import { findMaps } from '@/lib/mapApps/catalogue'
import { resultSubtitle } from '@/lib/mapApps/featureDetails'
import { filteredPlaces } from '@/lib/mapApps/places'
import { RowIcon, ROW_ICONS } from '../../components/native/RowIcon'
import { Supporting } from '../../components/native/Supporting'
import type { Workspace } from '../../maps/useMapWorkspace'
import { DownloadResults, matchingDownloads } from './DownloadResults'
import { BareRow } from '../../components/native/BareRow'
import { MapCatalogue, MapDestination, type useMapEntries } from './MapCatalogue'

/** Search the active results, including offscreen geometry. Browsing never writes the map or table search. */
export function MapBrowser({
  w,
  query,
  list,
  clear,
  searchingPlaces = false,
  layer,
}: {
  layer: [string | undefined, (next: string | undefined) => void]
  searchingPlaces?: boolean
  w: Pick<
    Workspace,
    'app' | 'layers' | 'hidden' | 'setHidden' | 'selectResult' | 'recentMaps' | 'pending' | 'results'
  > & {
    entries: ReturnType<typeof useMapEntries>
  }
  query: string
  list: boolean
  clear(): void
}) {
  const search = useDeferredValue(query.trim())
  const [within, setWithin] = layer
  const [limit, show] = useState(12)
  const term = search.toLowerCase()
  const browse = !search && !within && !searchingPlaces
  const { entries } = w
  const active = !!entries.active
  const matches = useMemo(() => {
    if (!active || (!search && !within)) return []
    const places = within ? w.results.filter((place) => place.layer === within) : w.results
    return search ? filteredPlaces(places, search, []) : places
  }, [w.results, search, within, active])
  const layers = active && !within ? w.layers.filter((name) => name.toLowerCase().includes(term)) : []
  const saved = search && !within ? matchingDownloads(entries.actions.areas, term) : []
  const maps = !within && (browse || (!!search && findMaps(search).length > 0))
  const catalogue = maps ? <MapCatalogue w={entries} recentMaps={w.recentMaps} search={search} list={list} /> : null
  return (
    <>
      {active && !search && !within ? (
        <FieldGroup.Section title="Current map">
          <BareRow>
            <MapDestination w={entries} app={w.app} current />
          </BareRow>
        </FieldGroup.Section>
      ) : null}
      {!searchingPlaces ? catalogue : null}
      {!browse ? (
        <>
          {within ? (
            <FieldGroup.Section>
              <ListItem
                testID="clear-search-layer"
                onPress={() => setWithin(undefined)}
                trailing={<RowIcon name={{ ios: 'xmark.circle', android: 'cancel' }} />}
              >
                {within}
              </ListItem>
            </FieldGroup.Section>
          ) : null}
          {matches.length ? (
            <FieldGroup.Section
              title={
                w.app.title + ' · ' + matches.length.toLocaleString() + (matches.length === 1 ? ' match' : ' matches')
              }
            >
              {matches.slice(0, limit).map((place, index) => (
                <ListItem
                  key={index}
                  testID={'match-place-' + index}
                  leading={<RowIcon name={place.project ? ROW_ICONS.story : ROW_ICONS.place} />}
                  supportingText={<Supporting>{resultSubtitle(w.app.id, place)}</Supporting>}
                  onPress={() => w.selectResult(place)}
                >
                  {place.title}
                </ListItem>
              ))}
              {matches.length > limit ? <ListItem onPress={() => show(limit + 20)}>More results</ListItem> : null}
            </FieldGroup.Section>
          ) : null}
          {layers.length ? (
            <FieldGroup.Section title={'Layers in ' + w.app.title}>
              {layers.map((layer) => (
                <ListItem
                  key={layer}
                  testID={'search-layer-' + layer}
                  leading={<RowIcon name={{ ios: 'square.3.layers.3d', android: 'layers' }} />}
                  supportingText={w.hidden.includes(layer) ? <Supporting>Hidden · Tap to show</Supporting> : undefined}
                  onPress={() => {
                    if (w.hidden.includes(layer)) w.setHidden((prev) => prev.filter((s) => s !== layer))
                    clear()
                    setWithin(layer)
                  }}
                >
                  {layer}
                </ListItem>
              ))}
            </FieldGroup.Section>
          ) : null}
          <DownloadResults areas={saved} w={entries.actions} />
          {!matches.length && !layers.length && !saved.length && !maps ? (
            <FieldGroup.Section>
              <Text>
                {w.pending
                  ? 'Loading map…'
                  : search
                    ? 'No matches. Try another name or check the active map filters.'
                    : 'Search map names, tools and downloads.'}
              </Text>
            </FieldGroup.Section>
          ) : null}
        </>
      ) : null}
      {searchingPlaces ? catalogue : null}
    </>
  )
}
