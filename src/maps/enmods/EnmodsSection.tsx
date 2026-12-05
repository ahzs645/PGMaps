import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { Map, MapPopup, MapScaleBar, useMap } from '@/components/ui/map'
import { MapPieClusterLayer } from '@/components/ui/map-layers'
import { MapSectionLayout, MAP_SIDEBAR_CLASS } from '@/components/layout/MapSectionLayout'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { MapTableBridge, defineTableSource, useMapTable, type MapTableController } from '@/components/map/useMapTable'
import { Button } from '@/components/ui/button'
import {
  KeyValueRows,
  LegendItem,
  MapLegendPanel,
  MapLegendSection,
  MapOverlay,
  MapSidebarShell,
  SearchInput,
} from '@/components/ui/map-panels'
import { MobileFeatureCard, ResponsiveFeatureDetail } from '@/components/ui/mobile-feature-card'
import { ListHeader, ListState, ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StatGroup } from '@/components/ui/stat-group'
import { ExternalLink } from '@/components/ui/text-button'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { useFlyToSelection } from '@/components/ui/map-fly-to'
import { DATASETS } from '@/lib/dataCatalog'
import { formatDate, formatNumber } from '@/lib/format'
import {
  categoryIndex,
  countByCategory,
  ENMODS_CATALOGUE,
  ENMODS_CATEGORIES,
  ENMODS_PROGRAM,
  ENMODS_VIEWER,
  filterLocations,
  isPlaced,
  loadEnmods,
  RECENCY_OPTIONS,
  recencyCutoff,
  type EnmodsAuthorizations,
  type EnmodsCategoryId,
  type EnmodsData,
  type EnmodsPlacedLocation,
  type Recency,
} from './data'

const BAND_COLORS = ENMODS_CATEGORIES.map((category) => category.color)
const ALL_CATEGORIES = ENMODS_CATEGORIES.map((category) => category.id)

/** A YYYY-MM-DD calendar date, read at local noon so no time zone moves it a day. */
const calendarDate = (value: string | undefined, fallback = 'Not recorded') =>
  value ? formatDate(`${value}T12:00:00`, { fallback }) : fallback

const locationTitle = (location: EnmodsPlacedLocation) => location.properties.NAME || location.properties.ID
const locationRowId = (location: EnmodsPlacedLocation) => location.properties.ID
const permitsText = (location: EnmodsPlacedLocation) => (location.properties.GROUP_NAMES ?? []).join(', ')

function locationColumns(authorizations: EnmodsAuthorizations) {
  return [
    textColumn<EnmodsPlacedLocation>('id', 'Location ID', (l) => l.properties.ID, { width: 110 }),
    textColumn<EnmodsPlacedLocation>('name', 'Name', locationTitle, { width: 260 }),
    textColumn<EnmodsPlacedLocation>('type', 'Type', (l) => l.properties.TYPE, { width: 170 }),
    textColumn<EnmodsPlacedLocation>('permits', 'Authorizations', permitsText, { width: 140 }),
    textColumn<EnmodsPlacedLocation>(
      'holders',
      'Holder',
      (l) =>
        (l.properties.GROUP_NAMES ?? [])
          .map((permit) => authorizations[permit]?.description)
          .filter(Boolean)
          .join('; '),
      { width: 240 },
    ),
    textColumn<EnmodsPlacedLocation>('latest', 'Latest field visit', (l) => l.properties.LATEST_FIELD_VISIT, {
      width: 130,
    }),
    numberColumn<EnmodsPlacedLocation>('observations', 'Observations', (l) => l.properties.OBSERVATION_COUNT),
    numberColumn<EnmodsPlacedLocation>('visits', 'Field visits', (l) => l.properties.FIELD_VISIT_COUNT),
    textColumn<EnmodsPlacedLocation>('watershed', 'Watershed group', (l) => l.properties.WATERSHED_GROUP_NAME, {
      width: 180,
    }),
    textColumn<EnmodsPlacedLocation>('description', 'Description', (l) => l.properties.DESCRIPTION, { width: 320 }),
  ]
}

function LocationDetails({
  location,
  authorizations,
}: {
  location: EnmodsPlacedLocation
  authorizations: EnmodsAuthorizations
}) {
  const p = location.properties
  const category = ENMODS_CATEGORIES[categoryIndex(p.TYPE)]
  const permits = p.GROUP_NAMES ?? []
  return (
    <div className="space-y-2 text-xs">
      <p className="font-semibold">{locationTitle(location)}</p>
      <p className="flex items-center gap-1.5 text-muted-foreground">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: category.color }} />
        {p.TYPE ?? 'Type not stated'} · {category.label}
      </p>
      {p.DESCRIPTION && <p>{p.DESCRIPTION}</p>}
      <KeyValueRows
        rows={[
          { label: 'Location ID', value: p.ID },
          {
            label: permits.length > 1 ? 'Authorizations' : 'Authorization',
            value: permits.length
              ? permits.map((permit) => (
                  <span key={permit} className="block">
                    {permit}
                    {authorizations[permit]?.description ? ` · ${authorizations[permit].description}` : ''}
                  </span>
                ))
              : 'None (government or other programme)',
          },
          { label: 'Established', value: calendarDate(p.ESTABLISHED_DATE) },
          ...(p.CLOSED_DATE ? [{ label: 'Closed', value: calendarDate(p.CLOSED_DATE) }] : []),
          { label: 'Latest field visit', value: calendarDate(p.LATEST_FIELD_VISIT, 'None recorded') },
          { label: 'Field visits', value: formatNumber(p.FIELD_VISIT_COUNT ?? 0) },
          { label: 'Observations', value: formatNumber(p.OBSERVATION_COUNT ?? 0) },
          ...(p.ELEVATION != null
            ? [{ label: 'Elevation', value: `${formatNumber(p.ELEVATION)} ${p.ELEVATION_UNITS ?? ''}`.trim() }]
            : []),
          ...(p.WELL_IDENTIFICATION_TAG_NO ? [{ label: 'Well tag', value: p.WELL_IDENTIFICATION_TAG_NO }] : []),
          ...(p.WATERSHED_GROUP_NAME
            ? [{ label: 'Watershed group', value: `${p.WATERSHED_GROUP_NAME} (${p.WATERSHED_GROUP_CD})` }]
            : []),
          { label: 'Located from', value: p.GEOREFERENCE_SOURCE ?? 'Not stated' },
        ]}
      />
    </div>
  )
}

function LocationMap({
  locations,
  authorizations,
  selected,
  table,
  onSelect,
}: {
  locations: EnmodsPlacedLocation[]
  authorizations: EnmodsAuthorizations
  selected: EnmodsPlacedLocation | null
  table: MapTableController
  onSelect: (location: EnmodsPlacedLocation | null) => void
}) {
  const { map } = useMap()
  useFlyToSelection(
    selected ? { longitude: selected.geometry.coordinates[0], latitude: selected.geometry.coordinates[1] } : null,
    { zoom: 14 },
  )
  const byId = useMemo(() => new globalThis.Map(locations.map((l) => [l.properties.ID, l])), [locations])
  const clusterData = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: 'FeatureCollection',
      features: locations.map((l) => {
        const band = categoryIndex(l.properties.TYPE)
        return {
          type: 'Feature' as const,
          geometry: l.geometry,
          properties: {
            bandIndex: band,
            color: BAND_COLORS[band],
            featureKey: l.properties.ID,
            spiderTitle: locationTitle(l),
            spiderSubtitle: [l.properties.TYPE, l.properties.ID].filter(Boolean).join(' · '),
          },
        }
      }),
    }),
    [locations],
  )
  return (
    <>
      <MapTableBridge table={table} />
      <MapPieClusterLayer
        data={clusterData}
        bandColors={BAND_COLORS}
        expandOverlappingPoints
        onPointClick={(properties) => {
          const next = byId.get(String(properties.featureKey ?? ''))
          if (next) onSelect(next)
        }}
      />
      <MapOverlay position="top-left" className="top-16 flex gap-2 p-2 md:top-3">
        {table.button}
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            onSelect(null)
            map?.fitBounds(
              [
                [-139.1, 48.2],
                [-114, 60.1],
              ],
              { padding: 45, duration: 700 },
            )
          }}
        >
          All BC
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            onSelect(null)
            map?.flyTo({ center: [-122.75, 53.915], zoom: 10 })
          }}
        >
          Prince George
        </Button>
      </MapOverlay>
      <MapScaleBar position="bottom-left" />
      {selected && (
        <ResponsiveFeatureDetail
          card={
            <MobileFeatureCard
              cardKey={selected.properties.ID}
              title={locationTitle(selected)}
              subtitle="EnMoDS sampling location"
              onClose={() => onSelect(null)}
            >
              <LocationDetails location={selected} authorizations={authorizations} />
            </MobileFeatureCard>
          }
          popup={
            <MapPopup
              longitude={selected.geometry.coordinates[0]}
              latitude={selected.geometry.coordinates[1]}
              closeButton
              onClose={() => onSelect(null)}
              className="max-w-xs"
            >
              <LocationDetails location={selected} authorizations={authorizations} />
            </MapPopup>
          }
        />
      )}
    </>
  )
}

export function EnmodsSection() {
  const [data, setData] = useState<EnmodsData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const [categories, setCategories] = useState<ReadonlySet<EnmodsCategoryId>>(() => new Set(ALL_CATEGORIES))
  const [recency, setRecency] = useState<Recency>('all')
  const [selected, setSelected] = useState<EnmodsPlacedLocation | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    loadEnmods(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setData(result)
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return
        setError(
          import.meta.env.DEV
            ? 'Local snapshot unavailable. Run npm run data:sync-from-bcdatamapper, then Retry.'
            : failure instanceof Error
              ? failure.message
              : 'Unable to load the monitoring locations.',
        )
      })
    return () => controller.abort()
  }, [attempt])

  const authorizations = useMemo(() => data?.authorizations ?? {}, [data])
  const visitedSince = useMemo(() => recencyCutoff(recency, new Date()), [recency])
  // Category counts follow the search and the time window, not the category toggles themselves.
  const beforeCategories = useMemo(
    () =>
      data
        ? filterLocations(data.locations, authorizations, {
            search: deferredSearch,
            categories: new Set(ALL_CATEGORIES),
            visitedSince,
          })
        : [],
    [authorizations, data, deferredSearch, visitedSince],
  )
  const categoryCounts = useMemo(() => countByCategory(beforeCategories), [beforeCategories])
  const shown = useMemo(
    () => beforeCategories.filter((l) => categories.has(ENMODS_CATEGORIES[categoryIndex(l.properties.TYPE)].id)),
    [beforeCategories, categories],
  )
  const placed = useMemo(() => shown.filter(isPlaced), [shown])
  const observations = useMemo(() => shown.reduce((sum, l) => sum + (l.properties.OBSERVATION_COUNT ?? 0), 0), [shown])

  const toggleCategory = useCallback((id: EnmodsCategoryId) => {
    setSelected(null)
    setCategories((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const columns = useMemo(() => locationColumns(authorizations), [authorizations])
  const tableSources = useMemo(
    () =>
      data
        ? [
            defineTableSource<EnmodsPlacedLocation>({
              id: 'enmods-locations',
              label: 'Monitoring locations',
              color: '#2563eb',
              shape: 'point',
              rows: placed,
              columns,
              getRowId: locationRowId,
              getRowCenter: (l) => l.geometry.coordinates as [number, number],
            }),
          ]
        : [],
    [columns, data, placed],
  )
  const selectLocation = useCallback((location: EnmodsPlacedLocation) => setSelected(location), [])
  const table = useMapTable({
    sources: tableSources,
    selectedRowId: selected ? locationRowId(selected) : null,
    onSelectRow: selectLocation,
    // LocationMap flies to the selection, which also covers a click on a point.
    flyOnSelect: false,
    inlineButton: true,
  })

  const loading = !data && !error
  const searching = deferredSearch.trim().length > 0
  const unplacedShown = shown.length - placed.length
  const sourceDate = data?.manifest.sources.locations.lastModified ?? data?.manifest.generatedAt

  const sidebar = (
    <MapSidebarShell
      className={MAP_SIDEBAR_CLASS}
      title="Environmental Monitoring Locations"
      subtitle="BC Environmental Monitoring Data System · provincial snapshot"
      dataset={DATASETS.enmods}
    >
      <div className="space-y-4 p-4">
        <p className="text-xs text-muted-foreground">
          Where the province and permit holders take water, air, effluent and soil samples. A location shows where
          monitoring happens, not that anything was found there.
        </p>
        {(loading || error) && (
          <ListState loading={loading} loadingLabel="Loading monitoring locations…" error={error} />
        )}
        {error && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setError(null)
              setAttempt((value) => value + 1)
            }}
          >
            Retry
          </Button>
        )}
        {data && (
          <>
            <StatGroup
              variant="tiles"
              size="sm"
              columns={2}
              items={[
                { label: 'Locations shown', value: formatNumber(placed.length) },
                { label: 'Observations', value: formatNumber(observations) },
              ]}
            />
            <SearchInput
              icon
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setSelected(null)
              }}
              onClear={() => {
                setSearch('')
                setSelected(null)
              }}
              placeholder="Name, location ID, permit or holder"
              aria-label="Find a monitoring location"
            />
            <MapLegendSection title="Latest field visit">
              <SegmentedControl
                label="Latest field visit"
                size="sm"
                value={recency}
                options={RECENCY_OPTIONS.map(({ value, label }) => ({ value, label }))}
                onChange={(value) => {
                  setRecency(value)
                  setSelected(null)
                }}
              />
            </MapLegendSection>
            <MapLegendSection title="Kind of site" value={`${categories.size}/${ENMODS_CATEGORIES.length}`}>
              {ENMODS_CATEGORIES.map((category, index) => (
                <LegendItem
                  key={category.id}
                  color={category.color}
                  label={category.label}
                  value={formatNumber(categoryCounts[index])}
                  active={categories.has(category.id)}
                  title={category.types.join(', ') || 'Any other type, or none recorded'}
                  onClick={() => toggleCategory(category.id)}
                />
              ))}
            </MapLegendSection>
            {selected && (
              <section className="rounded border border-border p-3" aria-label="Selected location">
                <LocationDetails location={selected} authorizations={authorizations} />
                <Button className="mt-3" size="sm" variant="outline" onClick={() => setSelected(null)}>
                  Clear selection
                </Button>
              </section>
            )}
            {searching && (
              <section aria-label="Search results">
                <ListState empty={placed.length === 0} emptyLabel="No locations match this search.">
                  <ListHeader sticky={false} count={placed.length} noun={['match', 'matches']} />
                  <VirtualResultList items={placed} getKey={locationRowId} estimateSize={68} label="Search results">
                    {(location) => (
                      <ResultRow
                        title={locationTitle(location)}
                        subtitle={`${location.properties.ID} · ${location.properties.TYPE ?? 'Type not stated'}`}
                        selected={selected?.properties.ID === location.properties.ID}
                        onClick={() => setSelected(location)}
                      />
                    )}
                  </VirtualResultList>
                </ListState>
              </section>
            )}
            <div className="space-y-2 text-xs text-muted-foreground">
              {unplacedShown > 0 && (
                <p>
                  {formatNumber(unplacedShown)} matching location{unplacedShown === 1 ? ' has' : 's have'} no
                  coordinates in the source and {unplacedShown === 1 ? 'is' : 'are'} not on the map.
                </p>
              )}
              <p>
                Source updated {formatDate(sourceDate)} · {data.manifest.licence}. Ministry of Environment and Parks,
                Environmental Monitoring Data System. Sample results are not included here.
              </p>
              <ExternalLink href={ENMODS_CATALOGUE}>Catalogue record</ExternalLink>{' '}
              <ExternalLink href={ENMODS_VIEWER}>Province's location viewer</ExternalLink>{' '}
              <ExternalLink href={ENMODS_PROGRAM}>About EnMoDS</ExternalLink>
            </div>
          </>
        )}
      </div>
    </MapSidebarShell>
  )

  return (
    <MapSectionLayout
      sidebar={sidebar}
      table={table}
      mobilePeekTitle="Monitoring locations"
      mobilePeekSubtitle={data ? `${formatNumber(placed.length)} locations shown` : 'Provincial snapshot'}
    >
      <Map center={[-124.5, 54.5]} zoom={4.6} loading={loading} deferResize={table.deferResize}>
        <LocationMap
          locations={placed}
          authorizations={authorizations}
          selected={selected}
          table={table}
          onSelect={setSelected}
        />
        <MapLegendPanel title="Kind of site" width="sm" defaultCollapsed="mobile" collapsible>
          <div className="space-y-1 text-xs">
            {ENMODS_CATEGORIES.map((category) => (
              <LegendItem
                key={category.id}
                color={category.color}
                label={category.label}
                active={categories.has(category.id)}
              />
            ))}
            <p className="text-muted-foreground">
              Circles split by kind of site group nearby locations. Click one to zoom, or a point for its details.
            </p>
          </div>
        </MapLegendPanel>
      </Map>
    </MapSectionLayout>
  )
}

export default EnmodsSection
