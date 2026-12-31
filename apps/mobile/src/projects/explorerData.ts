import type { ProjectMapExplorerWorkspaceDef, ProjectPortalMapDef } from '@/lib/projectTypes'
import { buildPortalWmsTileUrl } from '@/lib/mapApps/projectMaps'
import type { SceneLayer } from '@/lib/mapApps/projectScene'
import { normalizeGeoJsonPoints } from '@/maps/project-explorer/adapters/normalizeGeoJsonPoints'
import { normalizeHubs, matchHubMarket } from '@/maps/project-explorer/adapters/ieaHubs'
import { summarizeResearchDecades } from '@/maps/project-explorer/adapters/filterResearchRecords'
import {
  selectResearch,
  activeResearchDecade,
  toggleResearchId,
  storyThemes,
  locationResources,
  researchLegend,
} from '@/maps/project-explorer/adapters/researchMap'
import { researchLocationDisplayName } from '@/maps/project-explorer/adapters/researchLocationNames'
import type { ResearchRecord, ResearchRecordsLocation } from '@/maps/project-explorer/adapters/researchRecordsTypes'
import type { Reader } from '../maps/source'
import type { Choice, Filters } from './linkedViews'
import type { PaintedLayer } from './sources'

export function select(
  filters: Filters,
  key: string,
  title: string,
  all: string,
  values: string[],
  labels = values,
): Choice {
  return {
    key,
    title,
    values: ['', ...values],
    labels: [all, ...labels],
    selected: values.includes(filters[key]) ? filters[key] : '',
  }
}
// Persist selections as strings like the rest of the project controls. Accept
// single values from older sessions, including category IDs containing commas.
function selectedIds(value?: string) {
  if (!value) return new Set<string>()
  if (value.startsWith('[')) {
    try {
      const ids = JSON.parse(value)
      if (Array.isArray(ids) && ids.every((x) => typeof x === 'string')) return new Set<string>(ids)
    } catch {
      /* plain ID */
    }
  }
  return new Set([value])
}
function encode(ids: Set<string>) {
  return ids.size ? JSON.stringify([...ids]) : ''
}
export function recordAction(
  filters: Filters,
  action: 'category' | 'exclude' | 'focus' | 'list' | 'preview',
  id: string,
): Filters {
  if (action === 'preview') return { preview: filters.preview === id ? '' : id }
  const ids = selectedIds(action === 'category' ? filters.category : filters.exclude)
  if (action === 'focus' || action === 'list') {
    // Selecting a site from Browse results should also filter the summary,
    // timeline and map, just like tapping a pin. Only a pin toggles focus.
    const list = action === 'list' ? id : filters.location === id ? '' : 'at:' + id
    const location = list.startsWith('at:') ? list.slice(3) : ''
    if (location) ids.delete(location)
    return { location, exclude: encode(ids), list, preview: '' }
  }
  const next = encode(toggleResearchId(ids, id))
  if (action === 'category') return { category: next }
  return {
    exclude: next,
    ...(filters.location === id ? { location: '', list: '' } : {}),
    ...(filters.preview === id ? { preview: '' } : {}),
  }
}

export async function loadRecords(r: Reader, w: ProjectMapExplorerWorkspaceDef) {
  const d = w.data
  let records: ResearchRecord[], locations: ResearchRecordsLocation[]
  if (d.adapter === 'geojson-points-v1') {
    const normalized = normalizeGeoJsonPoints(await r.json(d.url), d.categories)
    records = normalized[1]
    locations = normalized[2]
  } else if (d.adapter === 'iea-hubs-v1') {
    const path = d.baseUrl + d.files.records
    if (path !== '/data/projects/iea-data-centres/hubs.json.gz') throw Error('Unknown IEA source.')
    const input = await r.json(path).catch((error) => {
      if (r.signal.aborted) throw error
      throw Error('Open the IEA project in PGMaps on the web and select your local snapshot.')
    })
    const normalized = normalizeHubs(
      input,
      d.categories.map((c) => c.id),
    )
    records = normalized[1]
    locations = normalized[2]
  } else {
    const paths = [d.files.records, d.files.locations].map((file) => d.baseUrl + file)
    if (!paths.every((path) => /^https:\/\/projects\.ahmadjalil\.com\/nwsviz\/data\/[a-z0-9.-]+\.json$/i.test(path)))
      throw Error('Unknown publication source.')
    const [items, sites] = await Promise.all([
      r.json<ResearchRecord[]>(paths[0]),
      r.json<ResearchRecordsLocation[]>(paths[1]),
    ])
    records = items
    locations = sites.map((l) => ({ ...l, name: researchLocationDisplayName(l) }))
  }
  const features = w.features
  const search = features.find((f) => f.type === 'search')
  const timeline = features.find((f) => f.type === 'timeline')
  const category = features.find((f) => f.type === 'category-filter')
  const ranking = features.find((f) => f.type === 'ranked-list')
  const aggregate = features.find((f) => f.type === 'aggregate-records')
  const boundary = features.find((f) => f.type === 'aggregate-boundary')
  const popup = features.find((f) => f.type === 'location-popup')
  const regions = new Set(d.aggregateLocationIds)
  const decades = summarizeResearchDecades(records, [])
  const years = records.flatMap((row) => (row.publicationYear === null ? [] : [row.publicationYear]))
  const sources = new Map(locations.map((l) => [l.id, l.source]))
  const names = new Map(locations.map((l) => [l.id, l.name]))
  return (style: SceneLayer, filters: Filters): PaintedLayer => {
    const controls: Choice[] = []
    const playing = !!timeline && filters.timeline === 'on'
    const activeDecade = activeResearchDecade(
      decades,
      playing,
      filters.decade ? Number(filters.decade) : null,
      filters.timelineDecade ? Number(filters.timelineDecade) : null,
    )
    const selectedTypes = selectedIds(filters.category)
    const excludedLocationIds = selectedIds(filters.exclude)
    const {
      filteredSubmissions: matched,
      filteredLocations,
      regionalOnlySubmissions,
      locationGeoJSON,
      filteredDecades,
      filteredStats,
      allResourceTypes,
      availableLocations,
    } = selectResearch({
      submissions:
        d.adapter === 'iea-hubs-v1' && search?.fields.includes('tags')
          ? matchHubMarket(records, filters.query ?? '')
          : records,
      locations,
      regionalLocationIds: regions,
      categories: d.categories,
      decades,
      searchFields: search?.fields ?? [],
      searchQuery: filters.query ?? '',
      selectedTypes,
      effectiveDecade: activeDecade,
      locationFilterId: filters.location || null,
      excludedLocationIds,
    })
    const types = new Map(allResourceTypes)
    // Use the web ranking. Keep a selected category reachable if another
    // filter takes its count down to zero.
    for (const id of selectedTypes) if (!types.has(id)) types.set(id, 0)
    const byCategory = new Map(d.categories.map((c) => [c.id, c]))
    const byLocation = new Map(filteredLocations.map((l) => [l.id, l]))
    const preview = filters.preview && byLocation.has(filters.preview) ? filters.preview : undefined
    const facets = {
      title: category?.title,
      preview,
      region: aggregate && {
        title: aggregate.modalTitle,
        count: regionalOnlySubmissions.length,
        description: boundary?.description,
      },
      ranking,
      filtered: !!(
        filters.query ||
        selectedTypes.size ||
        filters.location ||
        excludedLocationIds.size ||
        playing ||
        filters.decade ||
        filters.list
      ),
      types: category
        ? Array.from(types, ([id, count]) => ({
            id,
            count,
            label: byCategory.get(id)?.label ?? id,
            color: byCategory.get(id)?.color ?? byCategory.get('other')?.color ?? '#94a3b8',
            selected: selectedTypes.has(id),
          }))
        : [],
      locations: ranking
        ? availableLocations.map((l) => ({
            id: l.id,
            name: l.name,
            count: l.filteredCount,
            selected: l.id === (preview ?? filters.location),
            excluded: excludedLocationIds.has(l.id),
          }))
        : [],
      timeline: playing,
      decades: timeline
        ? filteredDecades.map(({ decade, total }) => ({ decade, total, selected: decade === activeDecade }))
        : [],
    }
    if (timeline && !playing)
      controls.push(
        select(
          filters,
          'decade',
          timeline.title,
          'All decades',
          filteredDecades.map((b) => String(b.decade)),
          filteredDecades.map((b) => b.decade + 's · ' + b.total),
        ),
      )
    // The map omits records assigned to a region without a point. Keep them
    // reachable in the filtered list, without inventing a location for them.
    let list: PaintedLayer['records']
    if (d.adapter === 'research-records-v1') {
      const choice = select(
        filters,
        'list',
        'Browse results',
        'Locations',
        ['all', ...(aggregate ? ['regional'] : []), ...availableLocations.map((l) => 'at:' + l.id)],
        [
          'All ' + w.labels.recordPlural,
          ...(aggregate ? [aggregate.modalTitle] : []),
          ...availableLocations.map((l) => l.name + ' (' + l.filteredCount + ')'),
        ],
      )
      controls.push(choice)
      if (choice.selected) {
        const selected =
          choice.selected === 'regional'
            ? regionalOnlySubmissions
            : choice.selected === 'all'
              ? matched
              : matched.filter((record) => record.locationIds.includes(choice.selected.slice(3)))
        list = {
          label: selected.length === 1 ? w.labels.recordSingular : w.labels.recordPlural,
          rows: selected.map((record) => {
            const layer = byCategory.get(record.resourceTypeMain)?.label ?? record.resourceType
            return {
              recordId: record.id,
              tags: record.tags ?? [],
              sites: record.locationIds.flatMap((id) =>
                regions.has(id) || !names.has(id) ? [] : [{ id, name: names.get(id)! }],
              ),
              title: record.title || 'Untitled ' + w.labels.recordSingular,
              layer,
              detail: [record.author, record.publicationYear, layer].filter(Boolean).map(String),
            }
          }),
        }
      }
    }
    const count = filteredStats.activeLocations
    const summary =
      features
        .find((f) => f.type === 'summary-stats')
        ?.items.flatMap(({ metric, label }) => {
          if (metric === 'year-range' && !years.length) return []
          const value =
            metric === 'records'
              ? matched.length
              : metric === 'locations'
                ? count
                : metric === 'groups'
                  ? filteredStats.activeGroups
                  : Math.min(...years) + '–' + Math.max(...years)
          if (metric === 'year-range') return [String(value)]
          const singular =
            metric === 'records' ? w.labels.recordSingular : metric === 'groups' ? 'market' : w.labels.locationSingular
          return [value.toLocaleString('en-CA') + ' ' + (value === 1 ? singular : label).toLowerCase()]
        }) ?? []
    if (regionalOnlySubmissions.length) summary.push(regionalOnlySubmissions.length + ' regional only')
    return {
      style,
      controls,
      search: search?.placeholder,
      records: list,
      facets,
      recordColors: d.categories.map((c) => c.color),
      proportional: d.adapter === 'research-records-v1',
      summary: summary.join(' · '),
      legend: researchLegend(d.categories, filteredStats.typeBreakdown),
      source: {
        type: 'FeatureCollection',
        features: locationGeoJSON.features.map((f) => {
          const { id, name, dominantType, count } = f.properties
          const src = sources.get(id)
          const categoryLabel = byCategory.get(dominantType)?.label
          const measurement = byLocation.get(id)?.measurement
          return {
            ...f,
            properties: {
              id,
              name,
              ...Object.fromEntries(f.properties.bandCounts.map((n, i) => ['record' + i, n])),
              radius: f.properties.radius,
              count,
              dominant: dominantType,
              categoryLabel,
              url: src?.url,
              detail: measurement
                ? [
                    measurement.group,
                    categoryLabel,
                    measurement.value == null
                      ? 'Capacity unreported'
                      : measurement.value.toLocaleString('en-CA') + ' ' + measurement.unit,
                  ].join(' · ')
                : d.adapter === 'geojson-points-v1'
                  ? [[categoryLabel, src?.month].filter(Boolean).join(' · '), src && storyThemes(src.tags)]
                      .filter(Boolean)
                      .join('\n')
                  : [
                      count + ' ' + (count === 1 ? w.labels.recordSingular : w.labels.recordPlural).toLowerCase(),
                      ...locationResources(
                        byLocation.get(id)?.filteredResourceTypes ?? {},
                        popup?.maxCategories ?? d.categories.length,
                      ).map(([type, total]) => (byCategory.get(type)?.label ?? type) + ' · ' + total),
                    ].join('\n'),
            },
          }
        }),
      },
    }
  }
}

export function portalTiles(portal: ProjectPortalMapDef, style: SceneLayer): PaintedLayer[] {
  if (portal.endpoint !== 'https://nechakowatershed-portal.ca/cgi-bin/qgis_mapserv.fcgi/')
    throw Error('Unknown portal tile source.')
  const layers = [...portal.contextLayers, ...portal.rasterLayers].filter((l) => l.id === style.layer.id)
  return layers.map((l) => ({
    style: { ...style, label: 'legendLabel' in l ? l.legendLabel : l.layerName },
    raster: {
      tiles: [buildPortalWmsTileUrl(portal, l.layerName, l.mapPath)],
      minzoom: 3,
      maxzoom: 12,
      tileSize: 256,
      opacity: 'opacity' in l ? l.opacity : 0.85,
    },
    legend: 'legendColor' in l ? [{ label: l.legendLabel, color: l.legendColor }] : [],
    credit: 'Nechako Watershed Portal',
  }))
}
