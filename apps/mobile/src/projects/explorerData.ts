import type { ProjectMapExplorerWorkspaceDef, ProjectPortalMapDef } from '@/lib/projectTypes'
import type { AreaExplorerLevelDef } from '@/lib/projectAreaExplorer'
import { buildPortalWmsTileUrl } from '@/lib/mapApps/projectMaps'
import type { SceneLayer } from '@/lib/mapApps/projectScene'
import {
  areaRows,
  filterAreaRows,
  distinctValues,
  formatValue,
  summaryFigure,
  sortAreaRows,
} from '@/maps/project-areas/areaModel'
import { normalizeGeoJsonPoints } from '@/maps/project-explorer/adapters/normalizeGeoJsonPoints'
import { filterResearchRecords, summarizeResearchDecades } from '@/maps/project-explorer/adapters/filterResearchRecords'
import { researchMap } from '@/maps/project-explorer/adapters/researchMap'
import { researchLocationDisplayName } from '@/maps/project-explorer/adapters/researchLocationNames'
import type { ResearchRecord, ResearchRecordsLocation } from '@/maps/project-explorer/adapters/researchRecordsTypes'
import type { Reader } from '../maps/source'
import type { Choice, Filters } from './linkedViews'
import type { PaintedLayer } from './sources'

function select(filters: Filters, key: string, title: string, all: string, values: string[], labels = values): Choice {
  return {
    key,
    title,
    values: ['', ...values],
    labels: [all, ...labels],
    selected: values.includes(filters[key]) ? filters[key] : '',
  }
}
export function areaLayer(
  level: AreaExplorerLevelDef,
  source: GeoJSON.FeatureCollection,
  style: SceneLayer,
  filters: Filters,
): PaintedLayer {
  const colour = level.colourBy.find((c) => c.property === style.category?.property) ?? level.colourBy[0]
  const all = areaRows(source, level)
  const controls = level.filters.map((f) =>
    select(filters, f.property, f.label, f.allLabel, distinctValues(all, f.property)),
  )
  const groups = colour.classes
  const category = select(
    filters,
    'class',
    colour.label,
    'All classes',
    groups.map((c) => c.value),
    groups.map((c) => c.label),
  )
  controls.push(category)
  const selections = Object.fromEntries(
    controls.filter((c) => c.key !== 'class' && c.selected).map((c) => [c.key, c.selected]),
  )
  if (category.selected) selections[colour.property] = category.selected
  const rows = sortAreaRows(
    filterAreaRows(all, level, { colour, filters: selections, query: filters.query ?? '', hidden: new Set() }),
    level.sort,
  )
  const byId = new Map(source.features.map((f) => [String(f.properties?.[level.idProperty]), f]))
  const features = rows.map((row) => {
    const f = byId.get(row.id)!
    const detail = level.fields
      .filter((field) => field.card !== false)
      .map((field) => field.label + ' · ' + formatValue(row.properties[field.property], field.format))
      .join('\n')
    return { ...f, properties: { ...f.properties, areaDetail: detail } }
  })
  return {
    style: { ...style, layer: { ...style.layer, selectionDetailProperty: 'areaDetail' } },
    source: { ...source, features },
    controls,
    search: level.search.placeholder,
    summary: level.summary.map((item) => item.label + ' · ' + summaryFigure(rows, item)).join('\n'),
    legend: groups
      .filter((c) => !category.selected || category.selected === c.value)
      .map(({ label, color }) => ({ label, color })),
  }
}

export async function loadRecords(r: Reader, w: ProjectMapExplorerWorkspaceDef) {
  const d = w.data
  let records: ResearchRecord[], locations: ResearchRecordsLocation[]
  if (d.adapter === 'geojson-points-v1') {
    const normalized = normalizeGeoJsonPoints(await r.json(d.url), d.categories)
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
  const aggregate = features.find((f) => f.type === 'aggregate-records')
  const regions = new Set(d.aggregateLocationIds)
  const periods = summarizeResearchDecades(records, []).map((b) => String(b.decade))
  const sources = new Map(locations.map((l) => [l.id, l.source]))
  return (style: SceneLayer, filters: Filters): PaintedLayer => {
    const controls: Choice[] = []
    if (category)
      controls.push(
        select(
          filters,
          'category',
          category.title,
          'All ' + category.title.toLowerCase(),
          d.categories.map((c) => c.id),
          d.categories.map((c) => c.label),
        ),
      )
    if (timeline)
      controls.push(
        select(
          filters,
          'decade',
          timeline.title,
          'All decades',
          periods,
          periods.map((v) => v + 's'),
        ),
      )
    const matched = filterResearchRecords(
      records,
      filters.query ?? '',
      new Set(filters.category ? [filters.category] : []),
      search?.fields ?? [],
      filters.decade ? Number(filters.decade) : null,
    )
    const { locationGeoJSON, regionalOnlySubmissions, filteredLocations } = researchMap(
      matched,
      locations,
      regions,
      d.categories,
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
        ['all', ...(aggregate ? ['regional'] : []), ...filteredLocations.map((l) => 'at:' + l.id)],
        [
          'All ' + w.labels.recordPlural,
          ...(aggregate ? [aggregate.modalTitle] : []),
          ...filteredLocations.map((l) => l.name + ' (' + l.filteredCount + ')'),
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
            const layer = d.categories.find((c) => c.id === record.resourceTypeMain)?.label ?? record.resourceType
            return {
              title: record.title || 'Untitled ' + w.labels.recordSingular,
              layer,
              detail: [record.author, record.publicationYear, layer].filter(Boolean).map(String),
            }
          }),
        }
      }
    }
    const years = matched.flatMap((row) => (row.publicationYear === null ? [] : [row.publicationYear]))
    const count = locationGeoJSON.features.length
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
                : Math.min(...years) + '–' + Math.max(...years)
          return [value.toLocaleString('en-CA') + ' ' + label.toLowerCase()]
        }) ?? []
    if (regionalOnlySubmissions.length) summary.push(regionalOnlySubmissions.length + ' regional only')
    return {
      style,
      controls,
      search: search?.placeholder,
      records: list,
      summary: summary.join(' · '),
      legend: d.categories
        .filter((c) => !filters.category || c.id === filters.category)
        .map(({ label, color }) => ({ label, color })),
      source: {
        type: 'FeatureCollection',
        features: locationGeoJSON.features.map((f) => {
          const { id, name, dominantType, count } = f.properties
          const src = sources.get(id)
          return {
            ...f,
            properties: {
              id,
              name,
              dominant: dominantType,
              categoryLabel: d.categories.find((c) => c.id === dominantType)?.label ?? dominantType,
              url: src?.url,
              detail:
                d.adapter === 'geojson-points-v1'
                  ? [src?.month, ...(src?.tags ?? [])].filter(Boolean).join(' · ')
                  : count + ' ' + (count === 1 ? w.labels.recordSingular : w.labels.recordPlural).toLowerCase(),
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
