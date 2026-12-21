import { FieldGroup, ListItem, Text } from '@expo/ui'
import { useDeferredValue, useMemo, useState } from 'react'
import { findMaps } from '@/lib/mapApps/catalogue'
import { matchingMiniMaps } from '../../miniapps/catalogue'
import { resultSubtitle } from '@/lib/mapApps/featureDetails'
import { filteredPlaces } from '@/lib/mapApps/places'
import { RowIcon, ROW_ICONS } from '../../components/native/RowIcon'
import { Supporting } from '../../components/native/Supporting'
import type { Workspace } from '../../maps/useMapWorkspace'
import { DownloadResults, matchingDownloads } from './DownloadResults'
import { BareRow } from '../../components/native/BareRow'
import { MapCatalogue, MapDestination, type useMapEntries } from './MapCatalogue'
import { matchingHills, skiEntry } from '../../ski/catalogue'
import { matchesCampus } from '../../indoor/model'
import { indoorEntry } from '../../indoor/catalogue'

/** Search the active results, including offscreen geometry. Browsing never writes the map or table search. */
export function MapBrowser({
  w,
  query,
  list,
  clear,
  layer,
  openCloudburst,
}: {
  openCloudburst?(): void
  layer?: [string | undefined, (next: string | undefined) => void]
  w: Pick<
    Workspace,
    'app' | 'layers' | 'hidden' | 'setHidden' | 'selectResult' | 'recentMaps' | 'pending' | 'results'
  > & {
    entries: ReturnType<typeof useMapEntries>
  }
  query: string
  list: boolean
  clear?(): void
}) {
  const search = useDeferredValue(query.trim())
  const searchingPlaces = !!layer
  const within = layer?.[0]
  const setWithin = layer?.[1]
  const [limit, show] = useState(12)
  const term = search.toLowerCase()
  const browse = !search && !within && !searchingPlaces
  const { entries } = w
  const active = !!entries.active && searchingPlaces
  const matches = useMemo(() => {
    if (!active || (!search && !within)) return []
    const places = within ? w.results.filter((place) => place.layer === within) : w.results
    return search ? filteredPlaces(places, search, []) : places
  }, [w.results, search, within, active])
  const layers = active && !within ? w.layers.filter((name) => name.toLowerCase().includes(term)) : []
  const saved = search && !searchingPlaces ? matchingDownloads(entries.actions.areas, term) : []
  const miniMaps = useMemo(
    () => matchingMiniMaps(entries.actions.library.maps, search),
    [entries.actions.library.maps, search],
  )
  const cloudburst = !searchingPlaces && openCloudburst && 'cloudburst rain terrain runoff water 3d'.includes(term)
  const maps =
    !searchingPlaces &&
    (browse ||
      miniMaps.length > 0 ||
      (!!search && (findMaps(search).length > 0 || matchesCampus(search) || matchingHills(search).length > 0)))
  const catalogue = maps ? (
    <MapCatalogue w={entries} miniMaps={miniMaps} recentMaps={w.recentMaps} search={search} list={list} />
  ) : null
  return (
    <>
      {(entries.active || entries.actions.library.current) && browse ? (
        <FieldGroup.Section title="Current map">
          <BareRow>
            <MapDestination
              w={entries}
              app={
                entries.actions.library.current ??
                (entries.active === indoorEntry.id ? indoorEntry : entries.active === skiEntry.id ? skiEntry : w.app)
              }
              current
            />
          </BareRow>
        </FieldGroup.Section>
      ) : null}
      {catalogue}
      {cloudburst ? (
        <FieldGroup.Section title="Experiments">
          <ListItem
            testID="open-cloudburst"
            leading={<RowIcon name={{ ios: 'cloud.rain.fill', android: 'water_drop' }} />}
            supportingText={<Supporting>Rain on 3D terrain · Online</Supporting>}
            onPress={openCloudburst}
          >
            Cloudburst
          </ListItem>
        </FieldGroup.Section>
      ) : null}
      {!browse ? (
        <>
          {within ? (
            <FieldGroup.Section>
              <ListItem
                testID="clear-search-layer"
                onPress={() => setWithin?.(undefined)}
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
                  leading={
                    <RowIcon
                      name={
                        place.facts?.story
                          ? ROW_ICONS.story
                          : place.facts?.guide?.kind === 'index-preset'
                            ? ROW_ICONS.chart
                            : ROW_ICONS.place
                      }
                    />
                  }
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
                    clear?.()
                    setWithin?.(layer)
                  }}
                >
                  {layer}
                </ListItem>
              ))}
            </FieldGroup.Section>
          ) : null}
          <DownloadResults areas={saved} w={entries.actions} />
          {!matches.length && !layers.length && !saved.length && !maps && !cloudburst ? (
            <FieldGroup.Section>
              <Text>
                {w.pending
                  ? 'Loading map…'
                  : search
                    ? 'No matches. Try another name or check the active map filters.'
                    : 'Search for places in this map.'}
              </Text>
            </FieldGroup.Section>
          ) : null}
        </>
      ) : null}
    </>
  )
}
