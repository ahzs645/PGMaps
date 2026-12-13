import { DatasetLayers } from '../features/map/MapCommands'
import { useResultTable } from '../features/map/ResultTable'
import { Legend, Swatch } from './Legend'
import { filterTitle } from '@/lib/mapApps/insights'
import { FieldGroup, ListItem, Picker, Text } from '@expo/ui'
import { nearbyRows, distanceLabel, distanceKmToGeometry } from '@/lib/mapApps/proximity'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Alert, Linking, Share } from 'react-native'
import { findMaps, searchable, MAP_TOPICS, mapApp } from '@/lib/mapApps/catalogue'
import type { Place } from '@/lib/mapApps/places'
import { ROW_ICONS, RowIcon } from '../components/native/RowIcon'
import { Sheet, useSheetSearch } from '../components/native/Sheet'
import { Supporting } from '../components/native/Supporting'
import { DownloadManager, DownloadsLink } from '../offline/DownloadManager'
import { DownloadAction, useDownloadForm } from '../offline/DownloadPanels'
import type { Workspace } from './useMapWorkspace'

function Catalogue({ w, search }: { w: Workspace; search: string }) {
  const apps = findMaps(search)
  return (
    <>
      {!apps.length ? (
        <FieldGroup.Section>
          <Text>No matching maps</Text>
        </FieldGroup.Section>
      ) : null}
      {MAP_TOPICS.map((topic) => {
        const rows = apps.filter((d) => d.topic === topic)
        return rows.length ? (
          <FieldGroup.Section key={topic} title={topic}>
            {rows.map((d) => (
              <ListItem
                key={d.id}
                testID={'mode-' + d.id}
                onPress={() => w.open(d.id)}
                trailing={w.app.id === d.id && !w.inField ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
                supportingText={<Supporting>{d.summary}</Supporting>}
              >
                {d.title}
              </ListItem>
            ))}
          </FieldGroup.Section>
        ) : null
      })}
    </>
  )
}

function Links({ w, place }: { w: Workspace; place?: Place }) {
  const onError = (e: unknown) => Alert.alert('Could not open link', String(e))
  return (
    <FieldGroup.Section>
      {place?.geometry ? (
        <ListItem onPress={() => w.locate(place)} leading={<RowIcon name={ROW_ICONS.place} />}>
          Show on map
        </ListItem>
      ) : null}
      <ListItem testID="save-map" onPress={() => w.save(place)} leading={<RowIcon name={ROW_ICONS.add} />}>
        {place ? 'Save to favourites' : 'Save this view'}
      </ListItem>
      {!place ? <DownloadAction w={w} /> : null}
      <ListItem
        onPress={() => void Linking.openURL(w.href(place)).catch(onError)}
        leading={<RowIcon name={ROW_ICONS.online} />}
      >
        {place?.project ? 'Open project' : 'Full map on the web'}
      </ListItem>
      <ListItem
        onPress={() => void Share.share({ message: w.href(place) }).catch(onError)}
        leading={<RowIcon name={ROW_ICONS.share} />}
      >
        Share web link
      </ListItem>
    </FieldGroup.Section>
  )
}

function Saved({ w }: { w: Workspace }) {
  return (
    <>
      <DownloadsLink w={w} />
      <FieldGroup.Section title="Favourites">
        {!w.saved.length ? <Text>Choose a map and save a view or a place to return to it here.</Text> : null}
        {w.saved.map((item, i) => (
          <ListItem
            key={i}
            onPress={() =>
              Alert.alert(item.title, mapApp(item.mode).title, [
                { text: 'Open', onPress: () => w.visit(item) },
                { text: 'Remove', style: 'destructive', onPress: () => w.remove(item) },
                { text: 'Cancel', style: 'cancel' },
              ])
            }
            leading={<RowIcon name={ROW_ICONS.place} />}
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
          <Text>Favourites open the online map. Use Downloads to keep data on this phone.</Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
    </>
  )
}

function Tools({ w, place }: { w: Workspace; place?: Place }) {
  const tools = w.tools?.filter((t) => !place || t.accepts?.(place))
  if (!tools?.length) return null
  return (
    <FieldGroup.Section>
      {tools.map((t) => (
        <ListItem
          key={t.id}
          testID={'open-' + t.id}
          leading={<RowIcon name={ROW_ICONS[t.icon]} />}
          onPress={() => w.openTool(t, place)}
          supportingText={<Supporting>{t.summary}</Supporting>}
        >
          {t.title}
        </ListItem>
      ))}
    </FieldGroup.Section>
  )
}

function Results({ w }: { w: Workspace }) {
  const [limit, setLimit] = useState(20)
  const searching = !!w.query.trim()
  const projects = w.app.id === 'projects'
  const [center] = useState(w.resultCenter)
  const [fix, setFix] = useState(w.toolInputs.position)
  const gps = w.ordering === 'gps'
  // Accept the first foreground fix, then avoid moving rows under a user's finger as they walk.
  const position = w.toolInputs.position
  useEffect(() => {
    if (gps && !fix && position) setFix(position)
  }, [gps, fix, position])
  const origin = w.ordering === 'original' ? undefined : gps && fix ? fix : center
  const sorted = useMemo(() => (origin ? nearbyRows(w.results, origin) : undefined), [w.results, origin])
  const ordered = sorted?.slice(0, limit) ?? nearbyRows(w.results.slice(0, limit))
  const sortable =
    w.features.points.features.length + w.features.shapes.features.length > 0 && !w.pending && !w.previous
  const rows =
    (!w.offline || w.offline.records > 0) && searchable(w.app) && !w.pending ? (
      <FieldGroup.Section title={w.results.length.toLocaleString() + (w.results.length === 1 ? ' result' : ' results')}>
        {!w.results.length ? <Text>No matches. Check the search and active layers.</Text> : null}
        {ordered.map(({ place: item, row: i, km }, rank) => (
          <ListItem
            key={i}
            testID={'result-' + rank}
            leading={
              projects ? (
                <RowIcon
                  name={
                    item.facts?.guide?.kind === 'index-preset'
                      ? ROW_ICONS.chart
                      : item.facts?.story
                        ? ROW_ICONS.story
                        : ROW_ICONS.search
                  }
                />
              ) : w.colours?.keys[i] ? (
                <Swatch color={w.colours.keys[i].color} />
              ) : undefined
            }
            onPress={() => {
              const guide = item.project && w.tools?.find((t) => t.accepts?.(item))
              if (guide) w.openTool(guide, item)
              else w.inspect(item)
            }}
            supportingText={
              <Supporting>{[distanceLabel(km), item.layer, item.detail[0]].filter(Boolean).join(' · ')}</Supporting>
            }
          >
            {item.title}
          </ListItem>
        ))}
        {limit < w.results.length ? <ListItem onPress={() => setLimit((n) => n + 20)}>Show more</ListItem> : null}
      </FieldGroup.Section>
    ) : null
  return (
    <>
      {projects ? null : <Tools w={w} />}
      {w.filter ? (
        <FieldGroup.Section title="Active filter">
          <ListItem
            onPress={() => w.setFilter(undefined)}
            supportingText={<Supporting>{filterTitle(w.filter)}</Supporting>}
          >
            Clear tool filters
          </ListItem>
        </FieldGroup.Section>
      ) : null}
      {sortable ? (
        <FieldGroup.Section title="Sort results">
          <Picker
            testID="sort-results"
            accessibilityLabel="Sort results"
            selectedValue={w.ordering}
            onValueChange={(order: typeof w.ordering) => {
              setLimit(20)
              setFix(w.toolInputs.position)
              w.setOrdering(order)
            }}
          >
            <Picker.Item label="Original order" value="original" />
            <Picker.Item label="Near me" value="gps" />
            <Picker.Item label="Nearest to map centre" value="center" />
          </Picker>
          {gps && w.toolInputs.position ? (
            <ListItem onPress={() => setFix(w.toolInputs.position)}>Update my position</ListItem>
          ) : null}
          {origin ? (
            <FieldGroup.SectionFooter>
              <Text>
                {gps && fix
                  ? 'Straight-line distance from your last position.'
                  : (gps ? 'Location unavailable. ' : '') + 'Straight-line distance from the map centre.'}
              </Text>
            </FieldGroup.SectionFooter>
          ) : null}
        </FieldGroup.Section>
      ) : null}
      {projects && w.layers.length > 1 ? (
        <FieldGroup.Section title="Project type">
          <Picker
            accessibilityLabel="Project type"
            selectedValue={
              w.layers.find((label) => !w.hidden.includes(label) && w.hidden.length === w.layers.length - 1) ?? ''
            }
            onValueChange={(type: string) => {
              w.setHidden(type ? w.layers.filter((l) => l !== type) : [])
              setLimit(20)
            }}
          >
            <Picker.Item label="All projects" value="" />
            {w.layers.map((label) => (
              <Picker.Item key={label} value={label} label={label} />
            ))}
          </Picker>
        </FieldGroup.Section>
      ) : null}
      {searching || origin || projects ? rows : null}
      {w.note || w.error || w.pending ? (
        <FieldGroup.Section>
          <Text>{w.error || (w.pending ? 'Loading…' : w.note)}</Text>
          {w.error || w.note?.startsWith('Unavailable') ? <ListItem onPress={w.retry}>Retry</ListItem> : null}
        </FieldGroup.Section>
      ) : null}
      {w.choices && w.choices.length > 1 ? (
        <FieldGroup.Section title="Measure">
          <Picker selectedValue={w.choice} onValueChange={w.setChoice}>
            {w.choices.map((name, index) => (
              <Picker.Item key={name} value={index} label={name} />
            ))}
          </Picker>
        </FieldGroup.Section>
      ) : null}
      {!projects && w.layers.length > 1 ? <DatasetLayers w={w} /> : null}
      <Links w={w} />
      {!projects && !searching && !origin ? rows : null}
    </>
  )
}

export function MapPanels({ workspace: w, mapAppearance }: { workspace: Workspace; mapAppearance: ReactNode }) {
  const [search, setSearch] = useState('')
  const mapSearch = useSheetSearch('')
  const resultsSearch = useSheetSearch('')
  const tableSearch = useSheetSearch('')
  const [tableQuery, filterTable] = useState('')
  useEffect(() => {
    if (w.panel !== 'table') {
      tableSearch.set('')
      filterTable('')
    }
  }, [w.panel, tableSearch])
  useEffect(() => {
    if (w.panel !== 'maps') {
      mapSearch.set('')
      setSearch('')
    }
  }, [w.panel, mapSearch])
  useEffect(() => {
    resultsSearch.set('')
  }, [w.app.id, w.offline?.id, resultsSearch])
  useEffect(() => {
    if (!w.query) resultsSearch.set('')
  }, [w.query, resultsSearch])
  const table = useResultTable(w, tableQuery)
  const download = useDownloadForm(w)
  const detail = w.selected
  const km =
    detail?.geometry && w.toolInputs.position ? distanceKmToGeometry(w.toolInputs.position, detail.geometry) : undefined
  const chart = w.panel === 'legend' ? w.tools?.find((t) => t.preview === 'chart') : undefined
  const title =
    w.panel === 'results' && w.offline && !w.offline.records
      ? 'Offline basemap'
      : w.panel === 'download'
        ? w.selection?.toolName
          ? 'Save offline'
          : 'Download area'
        : w.panel === 'downloads'
          ? 'Downloads'
          : w.panel === 'maps'
            ? 'Maps'
            : w.panel === 'saved'
              ? 'Saved'
              : w.app.title
  return (
    <Sheet
      visible={w.panel !== null}
      search={
        w.panel === 'table'
          ? { value: tableSearch, prompt: 'Search table', onChange: filterTable }
          : w.panel === 'maps'
            ? { value: mapSearch, prompt: 'Find a map', onChange: setSearch }
            : w.panel === 'results' && (!w.offline || w.offline.records > 0) && searchable(w.app)
              ? { value: resultsSearch, prompt: 'Search names and details', onChange: w.setQuery }
              : undefined
      }
      menu={table?.menu}
      fullScreen={!!table}
      full={!w.previewSheet}
      title={w.panel === 'legend' ? 'Map legend' : w.panel === 'tool' && w.tool ? w.tool.title : title}
      locked={!!w.downloads.progress}
      onClose={() => {
        if (w.downloads.progress) w.downloads.cancel()
        w.setPanel(null)
      }}
      action={
        w.panel === 'results' && w.results.length
          ? { label: 'Table', onPress: () => w.setPanel('table') }
          : w.panel === 'downloads'
            ? { label: 'Saved', onPress: () => w.setPanel('saved') }
            : chart
              ? { label: 'Chart', onPress: () => w.openTool(chart) }
              : w.panel === 'legend' || w.panel === 'detail' || w.panel === 'tool'
                ? { label: 'Results', onPress: () => w.setPanel('results') }
                : download?.action
      }
    >
      {w.panel === 'tool' && w.tool ? (
        <w.tool.Panel {...w.toolInputs} />
      ) : w.panel === 'legend' ? (
        <Legend w={w} />
      ) : download ? (
        download.content
      ) : w.panel === 'maps' ? (
        <>
          {search.trim() ? null : mapAppearance}
          <Catalogue w={w} search={search} />
        </>
      ) : w.panel === 'downloads' ? (
        <DownloadManager w={w} />
      ) : w.panel === 'saved' ? (
        <Saved w={w} />
      ) : table ? (
        table.content
      ) : w.panel === 'results' ? (
        <Results key={w.app.id} w={w} />
      ) : w.panel === 'detail' && detail ? (
        <>
          <FieldGroup.Section title={detail.layer}>
            <Text textStyle={{ fontWeight: '600' }}>{detail.title}</Text>
            {km !== undefined ? <Text>{distanceLabel(km) + ' from your position · straight line'}</Text> : null}
            {w.colours && w.colourChoice && w.results.includes(detail) ? (
              <Text>{[w.colours.title, w.colours.period, w.colours.describe(detail)].filter(Boolean).join(' · ')}</Text>
            ) : null}
            {detail.detail.slice(0, 2).map((line, i) => (
              <Text key={i}>{line}</Text>
            ))}
          </FieldGroup.Section>
          <Tools w={w} place={detail} />
          <Links w={w} place={detail} />
          {detail.detail.length > 2 ? (
            <FieldGroup.Section title="Details">
              {detail.detail.slice(2).map((line, i) => (
                <Text key={i}>{line}</Text>
              ))}
            </FieldGroup.Section>
          ) : null}
        </>
      ) : null}
    </Sheet>
  )
}
