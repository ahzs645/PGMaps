import { formatCompactCurrency } from '@/lib/format'
import { FALLOUT_URL, falloutChoices, filterFallout, LINE_COLOR, type FalloutCollection } from '@/lib/mapApps/fallout'
import {
  MSP_FACILITIES_URL,
  filterMsp,
  mspFiscalYears,
  mspPeriodLabel,
  MSP_TYPES,
  periodAmount,
  type MspFacilityCollection,
} from '@/lib/mapApps/msp'
import type { SceneLayer } from '@/lib/mapApps/projectScene'
import type { Reader } from '../maps/source'
import type { Filters } from './linkedViews'
import type { PaintedLayer } from './sources'
import { select } from './explorerData'
import {
  WAIT_DATA_URL,
  PROVINCE_NAMES,
  SOURCE_FILTERS,
  WAIT_STATUSES,
  mappedHospitals,
  filterHospitals,
  sourceLabel,
  type ErstatHospital,
} from '@/maps/project-workspace/wait-times/data'
import {
  SPECIALIST_WAIT_DATA_URL,
  BAND_COLORS,
  BAND_OPTIONS,
  ROLLUP_COLOR,
  buildProcedureOptions,
  facilityMatchesFilter,
  facilityWaitMetrics,
  formatWeeks,
  searchFacility,
  waitBand,
  type SpecialistMapData,
  type SpecialistFilter,
} from '@/maps/project-workspace/wait-times/specialistData'
import {
  CVI_INPUTS,
  bandsOf,
  formatValue,
  joinCvi,
  quantileScale,
  type CviData,
  type PostalRegion,
} from '@/pages/climate-vulnerability/data'
import { HELD_BACK_FILL, NO_DATA_FILL, singleScoreView } from '@/pages/climate-vulnerability/scoreMap'
import {
  SCORE_MEASURES,
  MIN_RESPONDENT_OPTIONS,
  resolveMeasure,
  resolveMinRespondents,
  measureName,
  formatScore,
  statusText,
} from '@/pages/climate-vulnerability/scores'

export type ResearchLayer = (style: SceneLayer, filters: Filters) => PaintedLayer

/** Load only the selected view. Keep its records for later choices and searches in this project. */
export async function loadResearchLayer(r: Reader, path: string): Promise<ResearchLayer> {
  switch (path) {
    case FALLOUT_URL: {
      const source = await r.json<FalloutCollection>(path)
      return (style, filters) => falloutLayer(style, source, filters)
    }
    case MSP_FACILITIES_URL: {
      const source = await r.json<MspFacilityCollection>(path)
      return (style, filters) => mspLayer(style, source, filters)
    }
    case WAIT_DATA_URL:
      return emergencyDepartments(await r.json<ErstatHospital[]>(path))
    case SPECIALIST_WAIT_DATA_URL:
      return surgeryFacilities(await r.json<SpecialistMapData>(path))
    case CVI_INPUTS: {
      const [data, polygons] = await Promise.all([
        r.json<CviData>(path),
        r.json<GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon>>(
          '/data/boundaries/StatCan/bc_fsa_2021.geojson.gz',
        ),
      ])
      return climateVulnerability(
        data,
        polygons.features.map((feature) => ({
          code: String(feature.properties?.boundaryCode),
          name: String(feature.properties?.boundaryName),
          feature,
        })),
      )
    }
    default:
      throw Error('Unknown research map source.')
  }
}
// Both layers share the same cached file. Keep the filter choices independent of which layer is visible.
function falloutLayer(style: SceneLayer, source: FalloutCollection, filters: Filters): PaintedLayer {
  const province = select(
    filters,
    'province',
    'Province or region',
    'All provinces',
    falloutChoices(source.features, 'province'),
  )
  const type = select(
    filters,
    'featureType',
    'Feature type',
    'All types',
    falloutChoices(source.features, 'featureType'),
  )
  const lines = style.layer.geometry === 'line'
  const features = filterFallout(
    source.features,
    province.selected || 'All',
    type.selected || 'All',
    filters.query ?? '',
  )
    .filter((feature) => feature.geometry.type === (lines ? 'LineString' : 'Point'))
    .map(({ geometry, properties: p }) => ({
      type: 'Feature' as const,
      geometry,
      properties: {
        id: p.id,
        name: p.name,
        sourceColor: p.sourceColor ?? LINE_COLOR,
        detail: [p.province, p.featureType, p.description].filter(Boolean).join('\n'),
      },
    }))
  return {
    style: lines ? { ...style, lineColor: ['get', 'sourceColor'] } : style,
    source: { type: 'FeatureCollection', features },
    controls: [province, type],
    search: 'Name, notes, province',
  }
}

function mspLayer(style: SceneLayer, source: MspFacilityCollection, filters: Filters): PaintedLayer {
  const years = mspFiscalYears(source)
  const year = select(
    filters,
    'year',
    'Fiscal year',
    'All fiscal years',
    years.map(String),
    years.map((y) => `${y}/${y + 1}`),
  )
  const types = Object.values(MSP_TYPES)
  const type = select(
    filters,
    'payeeType',
    'Facility type',
    'All facilities',
    Object.keys(MSP_TYPES),
    types.map((t) => t.label),
  )
  const selected = new Set(year.selected ? [Number(year.selected)] : years)
  const period = mspPeriodLabel(Number(year.selected || years.at(-1)), !!year.selected)
  let total = 0
  const features = filterMsp(source.features, type.selected || 'all', filters.query ?? '').flatMap((facility) => {
    const amount = periodAmount(facility, selected)
    if (!(amount > 0)) return []
    total += amount
    const p = facility.properties
    return [
      {
        type: 'Feature' as const,
        geometry: facility.geometry,
        properties: {
          id: p.id,
          payeeName: p.payeeName,
          payeeType: p.payeeType,
          categoryLabel: MSP_TYPES[p.payeeType].label,
          detail: [
            formatCompactCurrency(amount) + ' · ' + period,
            p.matchedName,
            p.matchedAddress,
            p.matchedHealthAuthority,
          ]
            .filter(Boolean)
            .join('\n'),
        },
      },
    ]
  })
  return {
    style,
    source: { type: 'FeatureCollection', features },
    controls: [year, type],
    legend: types,
    search: 'Facility, city, address',
    summary: formatCompactCurrency(total) + ' · ' + period,
  }
}

function waitPoint(
  id: string,
  name: string,
  lng: number,
  lat: number,
  color: string,
  details: (string | null)[],
): GeoJSON.Feature<GeoJSON.Point> {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lng, lat] },
    properties: { id, name, color, detail: details.filter(Boolean).join('\n') },
  }
}
function emergencyDepartments(records: ErstatHospital[]): ResearchLayer {
  const hospitals = mappedHospitals(records)
  const codes = [...new Set(hospitals.flatMap((h) => (h.province ? [h.province] : [])))].sort()
  const sources = SOURCE_FILTERS.slice(1)
  return (style, filters) => {
    const province = select(
      filters,
      'province',
      'Province',
      'Canada',
      codes,
      codes.map((code) => PROVINCE_NAMES[code] ?? code),
    )
    const source = select(
      filters,
      'source',
      'Wait source',
      'All sources',
      sources.map((x) => x.value),
      sources.map((x) => x.label),
    )
    const features = filterHospitals(
      hospitals,
      province.selected || 'all',
      source.selected || 'all',
      filters.query ?? '',
    ).map((h) => {
      const status = h.status !== 'closed' && h.source === 'predicted' ? 'unknown' : h.status
      return waitPoint(h.id, h.name, h.lng, h.lat, WAIT_STATUSES[status].color, [
        h.waitLabel + ' · ' + sourceLabel(h.source),
        [h.city, h.province].filter(Boolean).join(', '),
        h.data_updated_at ?? h.official_updated_at ?? h.predicted_at,
      ])
    })
    return {
      style: { ...style, fillColor: ['get', 'color'] },
      source: { type: 'FeatureCollection', features },
      controls: [province, source],
      search: 'Hospital or city',
      summary: 'ERStat snapshot · June 2026',
      legend: Object.values(WAIT_STATUSES).map((s) =>
        s === WAIT_STATUSES.unknown ? { ...s, label: 'Predicted or no data' } : s,
      ),
    }
  }
}

function surgeryFacilities(data: SpecialistMapData): ResearchLayer {
  const facilities = data.facilities.filter((f) => Number.isFinite(f.latitude) && Number.isFinite(f.longitude))
  const authorities = [...new Set(facilities.map((f) => f.health_authority))].sort()
  const procedures = buildProcedureOptions(facilities).map((p) => p.name)
  const bands = BAND_OPTIONS.slice(1)
  return (style, filters) => {
    const authority = select(filters, 'authority', 'Health authority', 'All authorities', authorities)
    const procedure = select(filters, 'procedure', 'Procedure', 'All procedures', procedures)
    const patient = select(
      filters,
      'patient',
      'Patient type',
      'All ages',
      ['adult', 'pediatric'],
      ['Adult', 'Pediatric'],
    )
    const band = select(
      filters,
      'band',
      'Median P90 wait',
      'All waits',
      bands.map((b) => b.value),
      bands.map((b) => b.label),
    )
    const filter: SpecialistFilter = {
      procedureName: procedure.selected,
      patientType: patient.selected === 'adult' || patient.selected === 'pediatric' ? patient.selected : 'all',
    }
    const features = facilities.flatMap((f) => {
      if (
        (authority.selected && f.health_authority !== authority.selected) ||
        !facilityMatchesFilter(f, filter) ||
        !searchFacility(f, filters.query ?? '')
      )
        return []
      const metrics = facilityWaitMetrics(f, filter)
      const key = waitBand(metrics.p90MedianWeeks)
      if (band.selected && key !== band.selected) return []
      return [
        waitPoint(f.id, f.facility_name, f.longitude, f.latitude, f.is_rollup_child ? ROLLUP_COLOR : BAND_COLORS[key], [
          'Median P90 ' + formatWeeks(metrics.p90MedianWeeks) + ' · Median P50 ' + formatWeeks(metrics.p50MedianWeeks),
          f.health_authority,
          f.locality,
          f.is_rollup_child ? 'Shared reporting group' : null,
        ]),
      ]
    })
    return {
      style: { ...style, fillColor: ['get', 'color'] },
      source: { type: 'FeatureCollection', features },
      controls: [authority, procedure, patient, band],
      search: 'Facility, specialist or procedure',
      summary: 'B.C. surgery wait snapshot · Median P90',
      legend: [...bands, { label: 'Shared reporting group', color: ROLLUP_COLOR }],
    }
  }
}

function climateVulnerability(data: CviData, regions: PostalRegion[]): ResearchLayer {
  if (!data.scores) throw Error('This release is missing the published climate vulnerability scores.')
  const variables = data.variables.filter((v) => v.available && v.field)
  const keys = SCORE_MEASURES.map((m) => m.key)
  return (style, filters) => {
    const score = select(
      filters,
      'score',
      'Measure',
      'Observed CVI',
      keys.slice(1),
      SCORE_MEASURES.slice(1).map(measureName),
    )
    const measure = resolveMeasure(score.selected)
    const input = select(
      filters,
      'input',
      'Input variable',
      'Show score',
      variables.map((v) => v.field!),
      variables.map((v) => v.label),
    )
    const minimum = select(filters, 'minimum', 'Minimum respondents', 'Default (5)', MIN_RESPONDENT_OPTIONS.map(String))
    const threshold = resolveMinRespondents(minimum.selected)
    const single = input.selected ? undefined : singleScoreView(regions, data.rows, measure, threshold)
    const geometry = single?.geometry ?? joinCvi(regions, data.rows, input.selected)
    const scale =
      single?.scale ??
      quantileScale(
        geometry.features.flatMap((f) => (typeof f.properties?.value === 'number' ? [f.properties.value] : [])),
      )
    const format = single ? formatScore : formatValue
    const title = single ? measureName(measure) : variables.find((v) => v.field === input.selected)!.label
    const legend = bandsOf(scale, format)
    if (single && measure.survey)
      legend.push(
        { label: 'Below respondent minimum', color: HELD_BACK_FILL },
        { label: 'No survey responses', color: NO_DATA_FILL },
      )
    if (!single && geometry.features.some((f) => f.properties?.value == null))
      legend.push({ label: 'Unavailable', color: NO_DATA_FILL })
    const query = filters.query?.trim().toLowerCase()
    // Classify the full map before filtering so searching never moves the breaks.
    const features = geometry.features.filter(
      ({ properties: p }) => !query || [p?.fsa, p?.name].some((v) => v?.toLowerCase().includes(query)),
    )
    for (const { properties: p } of features) {
      if (!p) continue
      const measured = single?.measured.get(p.fsa)
      const value = measured && measured.status !== 'shown' ? statusText(measured, threshold) : format(p.value)
      p.id = p.fsa
      p.name = p.fsa + ' · ' + p.name
      p.detail = title + ' · ' + value
      if (!single)
        p.color = p.value == null ? NO_DATA_FILL : scale.colors[scale.cuts.filter((c) => p.value >= c).length]
    }
    return {
      style: { ...style, fillColor: ['get', 'color'] },
      source: { type: 'FeatureCollection', features },
      controls: !single ? [input] : measure.survey ? [score, minimum, input] : [score, input],
      summary: single && measure.precision === 'position' ? title + ' · Approximate map position' : title,
      legend,
      search: 'Postal area or name',
    }
  }
}
