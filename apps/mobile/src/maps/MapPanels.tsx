import { PROJECT_COLLECTIONS } from '@/lib/projectCollections'
import { FeatureInspector, Matches } from '../features/map/FeatureInspector'
import { LabEditor } from '../tools/LabEditor'
import { ExtraControls } from './ExtraControls'
import { DatasetLayers } from '../features/map/MapCommands'
import { useResultTable } from '../features/map/ResultTable'
import { record } from '../features/diagnostics/log'
import { exampleLayer } from './projects'
import { BoundaryControls } from './BoundaryControls'
import { Legend, LegendDisplay, Swatch } from './Legend'
import { filterTitle } from '@/lib/mapApps/insights'
import { FieldGroup, ListItem, Picker, Text } from '@expo/ui'
import { resultSubtitle } from '@/lib/mapApps/featureDetails'
import { openingOrder, orderedRows, resultOrders } from '@/lib/mapApps/resultOrder'
import type { RecordTarget } from '../components/RecordSheet'
import { Component, useEffectEvent, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Alert, Share } from 'react-native'
import { ProjectCatalogue } from '../projects/ProjectCatalogue'
import { useLiveAction } from '../components/useLiveAction'
import { useMapEntries } from '../features/map/MapCatalogue'
import { MapBrowser } from '../features/map/MapBrowser'
import type { MapLibrary } from '../miniapps/useMapLibrary'
import { FavouriteDetails, SavedPage } from '../features/map/SavedPage'
import type { SavedSearch } from '../search/SavedResults'
import { MapPage, MapPageTransition, type Destination } from '../navigation/MapPage'
import { searchable } from '@/lib/mapApps/catalogue'
import type { Place } from '@/lib/mapApps/places'
import { ROW_ICONS, RowIcon } from '../components/native/RowIcon'
import { Sheet, supportsPeek, useSheetSearch } from '../components/native/Sheet'
import { Supporting } from '../components/native/Supporting'
import { areaDownloadLabel, canDownloadArea, mapDownloads, supportsAreaData } from '../offline/area'
import { useDownloadPages } from '../offline/DownloadManager'
import { DownloadAction, useDownloadForm } from '../offline/DownloadPanels'
import type { Workspace } from './useMapWorkspace'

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
        testID="full-online-map"
        onPress={() => w.openOnline({ title: w.app.title, uri: w.href(place) })}
        leading={<RowIcon name={ROW_ICONS.online} />}
      >
        {w.lab?.linkDetails.joined
          ? 'Open starting model in Field'
          : place?.project
            ? 'Open full project in Field'
            : 'Full online map in Field'}
      </ListItem>
      <ListItem
        onPress={() => void Share.share({ message: w.href(place) }).catch(onError)}
        leading={<RowIcon name={ROW_ICONS.share} />}
        supportingText={w.lab ? <Supporting>{w.lab.linkDetails.detail}</Supporting> : undefined}
      >
        {w.lab?.linkDetails.label ?? 'Share web link'}
      </ListItem>
    </FieldGroup.Section>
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
          supportingText={
            <Supporting>
              {t.id === 'inspections' && place?.facts?.inspections
                ? place.facts.inspections.length === 1
                  ? '1 recorded visit'
                  : place.facts.inspections.length + ' recorded visits'
                : t.summary}
            </Supporting>
          }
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
  const near = gps || w.ordering === 'center'
  const origin = !near ? undefined : gps && fix ? fix : center
  const domain = w.toolInputs.places
  const sorted = useMemo(
    () => orderedRows(w.results, w.ordering, origin, domain),
    [w.results, w.ordering, origin, domain],
  )
  const ordered = sorted.slice(0, limit)
  // An order someone chose puts the list straight under the choice. The one a map opens on keeps its place below.
  const chosen = w.ordering !== openingOrder(w.app.id)
  const located = w.features.points.features.length + w.features.shapes.features.length > 0 && !w.pending && !w.previous
  const orders = resultOrders(w.app.id, located)
  const sortable = located && orders.some(({ value }) => value === w.ordering)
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
                <Swatch color={w.colours.keys[i].color} symbol={w.colours.keys[i].symbol} />
              ) : undefined
            }
            onPress={() => w.selectResult(item)}
            supportingText={
              <Supporting>
                {item.layer === exampleLayer
                  ? item.detail[0]
                  : resultSubtitle(
                      w.app.id,
                      item,
                      km,
                      w.colourChoice?.kind === 'assessment' && w.colours
                        ? w.colours.period + ' · ' + w.colours.describe(item)
                        : undefined,
                    )}
              </Supporting>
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
      {searching ? rows : null}
      {w.browseExamples && !searching ? (
        <FieldGroup.Section>
          <ListItem
            testID="browse-examples"
            leading={<RowIcon name={ROW_ICONS.chart} />}
            onPress={w.browseExamples}
            supportingText={<Supporting>Choose a study area and adjust its weights</Supporting>}
          >
            Browse examples
          </ListItem>
        </FieldGroup.Section>
      ) : null}
      {!projects && !searching ? <Tools w={w} /> : null}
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
            {orders.map(({ value, label }) => (
              <Picker.Item key={value} label={label} value={value} />
            ))}
          </Picker>
          <ListItem onPress={() => w.fitResults(w.results)}>Fit results on map</ListItem>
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
        <FieldGroup.Section title="Browse projects">
          <Picker
            accessibilityLabel="Project folder"
            selectedValue={w.projectFolder}
            onValueChange={(folder: string) => {
              w.setProjectFolder(folder)
              setLimit(20)
            }}
          >
            <Picker.Item label="All folders" value="" />
            {PROJECT_COLLECTIONS.map((folder) => (
              <Picker.Item key={folder.slug} label={folder.title} value={folder.slug} />
            ))}
          </Picker>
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
      {!searching && (chosen || projects) ? rows : null}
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
      {!searching && w.lab ? <LabEditor w={w} key={w.lab.input.kind + w.lab.input.level} /> : null}
      {!projects && w.layers.length > 1 ? <DatasetLayers w={w} /> : null}
      {!projects || w.offline ? <Links w={w} /> : null}
      {!projects && !searching && !chosen ? rows : null}
      {!projects && searching ? <Tools w={w} /> : null}
    </>
  )
}

type PanelProps = {
  workspace: Workspace
  pages: ReturnType<typeof useMapPages>
  onRecord: (target: RecordTarget) => void
}

// Keep a table rendering failure local to the panel. The map, current filters
// and unsaved field state stay mounted. Other errors use the app boundary.
export class MapPanels extends Component<PanelProps> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: Error) {
    if (this.props.workspace.panel !== 'table') throw error
    record('table')
  }
  render() {
    const w = this.props.workspace
    if (!this.state.failed) return <PanelContent {...this.props} />
    const leave = (panel: 'results' | null) => {
      w.setPanel(panel)
      this.setState({ failed: false })
    }
    return (
      <Sheet visible title="Table unavailable" onClose={() => leave(null)}>
        <FieldGroup.Section>
          <Text>PGMaps couldn’t display this table. You can still browse the results or return to the map.</Text>
          <ListItem onPress={() => leave('results')}>Browse results</ListItem>
        </FieldGroup.Section>
      </Sheet>
    )
  }
}

function PanelContent({ workspace: w, pages: { resultsSearch, overlay, placesPage }, onRecord }: PanelProps) {
  const [legendExpanded, setLegendExpanded] = useState(false)
  useEffect(() => {
    if (w.panel !== 'legend') setLegendExpanded(false)
  }, [w.panel])
  const queued = useRef<RecordTarget | null>(null)
  function edit(target: RecordTarget) {
    w.pinMode()
    if (w.presentation.sideWidth) return onRecord(target)
    queued.current = target
    w.setPanel(null)
  }
  function afterDismiss() {
    const target = queued.current
    queued.current = null
    if (target) onRecord(target)
  }
  const tableSearch = useSheetSearch('')
  const [tableQuery, filterTable] = useState('')
  useEffect(() => {
    if (!w.presentation.reading) {
      tableSearch.set('')
      filterTable('')
    }
  }, [w.presentation.reading, tableSearch])
  const table = useResultTable(w, tableQuery)
  const download = useDownloadForm(w)
  const detail = w.selected
  const reader = w.presentation.reader
  const article = supportsPeek && !!reader && !!w.selected?.facts?.story
  const chart = w.panel === 'legend' ? w.tools?.find((t) => t.preview === 'chart') : undefined
  const title =
    w.panel === 'results' && w.offline && !w.offline.records
      ? 'Offline basemap'
      : w.panel === 'download'
        ? w.catalogueRequest
          ? w.catalogueRequest.basemapOnly
            ? 'Download basemap'
            : 'Download data'
          : w.selection?.toolName
            ? 'Save offline'
            : 'Download area'
        : w.app.title
  const close = () => {
    if (w.downloads.progress) w.downloads.pause()
    w.back()
  }
  const storyLinkRef = useRef<(() => string | undefined) | null>(null)
  const share = () => {
    if (w.selected)
      void Share.share({ message: storyLinkRef.current?.() ?? w.href(w.selected) }).catch((e) =>
        Alert.alert('Could not share project', String(e)),
      )
  }
  const toolPanel =
    w.panel === 'tool' && w.tool ? (
      <w.tool.Panel
        key={w.selected?.readingRequest}
        {...w.toolInputs}
        storyLinkRef={storyLinkRef}
        storyTools={article ? <BoundaryControls w={w} /> : undefined}
        storyActions={reader?.stage ? { close, share } : undefined}
      />
    ) : null
  const sheet = reader?.stage ? (
    toolPanel
  ) : (
    <Sheet
      visible={w.panel !== null}
      sideWidth={w.presentation.sideWidth}
      peek={reader?.peek}
      reader={reader ? (w.selected?.facts?.story ? 'story' : 'project') : undefined}
      expanded={
        reader ? reader.mode === 'full' : w.panel === 'legend' ? legendExpanded : !!table && w.presentation.expanded
      }
      onExpand={
        reader?.peek
          ? (full) => reader.choose(full ? 'full' : 'half')
          : table
            ? w.presentation.setExpanded
            : w.panel === 'legend'
              ? setLegendExpanded
              : undefined
      }
      onRest={w.previewSheet ? w.presentation.measure : undefined}
      onDismiss={afterDismiss}
      search={
        w.panel === 'search'
          ? placesPage.search
          : w.panel === 'table'
            ? { value: tableSearch, prompt: 'Search table', hasText: !!tableQuery, onChange: filterTable }
            : w.panel === 'results' && (!w.offline || w.offline.records > 0) && searchable(w.app)
              ? {
                  value: resultsSearch,
                  prompt: 'Search names and details',
                  onChange: w.setQuery,
                }
              : reader && w.panel === 'tool' && !reader.minimized
                ? w.projectFrame?.search
                : undefined
      }
      menu={table?.menu}
      titleContent={table?.titleContent}
      searchAccessory={table?.searchAccessory}
      ownsScroll={!!table}
      full={!w.previewSheet}
      title={
        table?.title ??
        (w.panel === 'search'
          ? placesPage.title
          : w.panel === 'legend'
            ? 'Map legend'
            : w.panel === 'tool' && w.tool
              ? reader && w.selected?.title
                ? w.selected.title
                : w.tool.title
              : title)
      }
      onShare={reader && w.selected ? share : undefined}
      locked={!!w.downloads.progress || !!reader?.peek}
      onClose={close}
      action={
        reader
          ? undefined
          : w.returnLabel
            ? { label: w.returnLabel, onPress: w.back }
            : w.presentation.returning || (w.panel === 'results' && w.canOpenTable)
              ? { label: 'Table', onPress: () => w.setPanel('table') }
              : chart
                ? { label: 'Chart', onPress: () => w.openTool(chart) }
                : w.panel === 'legend' || w.panel === 'detail' || w.panel === 'tool'
                  ? { label: 'Results', onPress: () => w.setPanel('results') }
                  : download?.action
      }
    >
      {w.panel === 'search' ? (
        placesPage.children
      ) : w.panel === 'tool' && w.tool ? (
        <>
          {toolPanel}
          {reader && !article && (!reader.peek || reader.mode === 'full') ? <BoundaryControls w={w} /> : null}
        </>
      ) : w.panel === 'legend' ? (
        <>
          <LegendDisplay w={w} />
          <BoundaryControls w={w} onBrowse={() => setLegendExpanded(true)} />
          <Legend w={w} />
          <ExtraControls w={w} />
        </>
      ) : download ? (
        download.content
      ) : table ? (
        table.content
      ) : w.panel === 'results' ? (
        <Results key={w.app.id} w={w} />
      ) : w.panel === 'matches' ? (
        <Matches w={w} />
      ) : w.panel === 'detail' && detail ? (
        <FeatureInspector
          w={w}
          edit={edit}
          tools={<Tools w={w} place={detail} />}
          links={<Links w={w} place={detail} />}
        />
      ) : null}
    </Sheet>
  )
  return (
    <>
      {!w.history && !w.drawingArea && !download?.frame ? sheet : null}
      {download?.frame ?? <MapPageTransition overMap={w.history?.root === 'map'} browser={overlay} saved={null} />}
    </>
  )
}

// Build the library pages independently of the live map. iOS gives each one
// a stable native tab, while Android transitions between them above the map.
export function useMapPages(
  w: Workspace,
  tabHeight: number,
  settings: { list: boolean; page: ReactNode },
  library: MapLibrary,
  openCloudburst: () => void,
  savedSearch: SavedSearch,
) {
  const mapList = settings.list
  const showMiniMaps = () => library.show({})
  const [showSearch, setShowSearch] = useState(false)
  const [query, setQuery] = useState('')
  const mapSearch = useSheetSearch('')
  const root = w.history?.root
  const browser = root === 'maps'
  const { maps, search: searching, favourite } = w.pageContext
  const placeLayer = useState<string | undefined>(undefined)
  const resetPlaces = placeLayer[1]
  const downloads = useDownloadPages(w)
  const placesSearch = useSheetSearch('')
  const [placesQuery, setPlacesQuery] = useState('')
  useEffect(() => {
    if (!searching) {
      placesSearch.set('')
      resetPlaces(undefined)
      setPlacesQuery('')
    }
  }, [placesSearch, searching, resetPlaces])
  const resultsSearch = useSheetSearch('')
  useEffect(() => {
    if (!maps) {
      setShowSearch(false)
      setQuery('')
      mapSearch.set('')
    }
  }, [maps, mapSearch])
  // Restore a remembered query on entry only. Writing each keystroke back across
  // the native bridge can overwrite letters already typed by the user.
  const restoreSearch = useEffectEvent(() => resultsSearch.set(w.query))
  useEffect(() => {
    if (w.panel === 'results') restoreSearch()
  }, [w.panel, w.app.id, w.offline?.id])
  useEffect(() => {
    if (!w.query) resultsSearch.set('')
  }, [w.query, resultsSearch])
  const mode = w.app.id
  const projects = mode === 'projects' && !w.offline
  const copies = useMemo(
    () => (projects ? mapDownloads(w.downloads.areas, 'projects') : []),
    [projects, w.downloads.areas],
  )
  const [showCopies, setShowCopies] = useState(false)
  const downloadedProjects = w.panel === 'results' && !!copies.length && showCopies
  useEffect(() => {
    if (!projects || w.panel !== 'results') setShowCopies(false)
  }, [projects, w.panel])
  // The warm tabs outlive map changes. Pass just what their rows use, so
  // reopening Maps or Saved never compares two entire map geometries.
  const entries = useMapEntries(w, library)
  const browse = {
    entries,
    app: w.app,
    recentMaps: w.recentMaps,
    layers: w.layers,
    hidden: w.hidden,
    setHidden: w.setHidden,
    selectResult: useLiveAction(w.selectResult),
    pending: w.pending,
  }
  const saved = {
    app: w.app,
    inField: w.inField,
    saved: w.saved,
    favourite,
    popPage: useLiveAction(w.popPage),
    onPageScroll: w.onPageScroll,
    showFavourite: w.showFavourite,
    returnOnline: useLiveAction(w.returnOnline),
    prepare: useLiveAction(w.prepare),
    prepareMap: entries.actions.prepareMap,
    offline: w.offline,
    downloads: { areas: entries.actions.areas },
    skiCopies: entries.actions.skiCopies,
    openSki: entries.actions.openSki,
    setPanel: entries.actions.setPanel,
    useArea: entries.actions.useArea,
  }
  const placesPage = {
    title: 'Search ' + w.app.title,
    search: {
      value: placesSearch,
      hasText: !!placesQuery,
      prompt: 'Search places and layers',
      onChange: setPlacesQuery,
    },
    children: (
      <MapBrowser
        w={{ ...browse, results: placesQuery.trim() || placeLayer[0] ? w.results : [] }}
        layer={placeLayer}
        query={placesQuery}
        list={mapList}
        clear={() => {
          placesSearch.set('')
          setPlacesQuery('')
        }}
      />
    ),
  }
  const destinations: Destination[] =
    w.history?.path.map((name, depth) => {
      const page = {
        name,
        onClose: () => w.popPage(depth),
        onPageScroll: w.tabPage ? w.onPageScroll : undefined,
        tabHeight: w.tabPage ? tabHeight : undefined,
      }
      switch (name) {
        case 'settings':
          return { ...page, title: 'Settings', children: settings.page }
        case 'downloads':
          return { ...page, title: 'Downloads', children: downloads?.list }
        case 'downloadInfo':
          return { ...page, title: 'Download details', children: downloads?.detail }
        case 'favourite':
          return {
            ...page,
            title: 'Favourite',
            children: favourite ? <FavouriteDetails w={w} item={favourite} /> : null,
          }
        case 'results':
          return {
            ...page,
            title:
              !downloadedProjects &&
              w.layers.includes(exampleLayer) &&
              !w.hidden.includes(exampleLayer) &&
              w.hidden.length === w.layers.length - 1
                ? 'Index Lab'
                : w.app.title,
            search: {
              value: resultsSearch,
              hasText: !!w.query,
              prompt: downloadedProjects ? 'Search downloaded projects' : 'Search names and details',
              onChange: w.setQuery,
            },
            children: (
              <ProjectCatalogue w={w} copies={copies} downloaded={downloadedProjects} onChange={setShowCopies}>
                <Results key={w.app.id} w={w} />
              </ProjectCatalogue>
            ),
          }
      }
    }) ?? []
  const overlay =
    root === 'map' ? (
      <MapPage overMap title="Map" tabHeight={tabHeight} destinations={destinations} onClose={w.back}>
        {null}
      </MapPage>
    ) : null
  const browserPage = (
    <MapPage
      title="Maps"
      destinations={browser ? destinations : []}
      onPageScroll={w.onPageScroll}
      tabHeight={tabHeight}
      onClose={() => w.setPanel(null)}
      onSearch={() => {
        if (showSearch) {
          mapSearch.set('')
          setQuery('')
        }
        setShowSearch(!showSearch)
      }}
      search={
        browser && showSearch
          ? { value: mapSearch, hasText: !!query, prompt: 'Find a map', onChange: setQuery }
          : undefined
      }
      addAction={{ label: 'Add mini map', onPress: showMiniMaps }}
      menu={{
        label: 'Map options',
        items: [
          ...(!w.inField && canDownloadArea(mode) && supportsAreaData(mode)
            ? [{ label: areaDownloadLabel(mode), onPress: () => w.prepareMap(mode) }]
            : []),
          { label: 'Download basemap', onPress: () => w.prepareMap('explorer', true) },
          { label: 'Manage downloads', onPress: () => w.setPanel('downloads') },
          { label: 'Mini maps', onPress: showMiniMaps },
          { label: 'Settings', onPress: () => w.setPanel('settings') },
        ],
      }}
    >
      <MapBrowser openCloudburst={openCloudburst} w={{ ...browse, results: [] }} query={query} list={mapList} />
    </MapPage>
  )
  return {
    resultsSearch,
    placesPage,
    overlay,
    maps: browserPage,
    saved: (
      <SavedPage
        w={saved}
        search={savedSearch}
        tabHeight={tabHeight}
        destinations={root === 'saved' ? destinations : []}
      />
    ),
  }
}
