import { useAtom, useAtomInitialValues } from '@effect/atom-react'
import { useCallback, useMemo } from 'react'
import { useMapTimeline } from '@/hooks/useMapTimeline'
import { countTimeline, dayOf, inSpan, timelineRange } from '@/lib/mapApps/mapTimelines'
import { DEFAULT_LOCALE } from '@/lib/format'
import { areaLookup } from '@/lib/geo/areaLookup'
import { useJsonManifest } from '../shared'
import type { MapTableSource } from '@/components/map/useMapTable'
import {
  WATER_BOUNDARY_CONFIG,
  WATER_CENSUS_LEVEL_OPTIONS,
  WATER_HEALTH_LEVEL_OPTIONS,
  WATER_HAZARD_DOT_COLORS,
  WATER_NR_ADMIN_LEVEL_OPTIONS,
  WATER_POINT_COLORS,
  WATER_REGIONAL_DISTRICT_LEVEL_OPTIONS,
  WATER_WATERSHED_LEVEL_OPTIONS,
} from './constants'
import {
  findArray,
  getBoundaryMetricValue,
  getFacilitySampleTotal,
  getInspectionRows,
  normalizeFacility,
  orderHazardRatings,
  prepareBoundaries,
  sameFacility,
} from './utils'
import type {
  BoundaryFeatureCollection,
  CombinedWaterNoticesSummary,
  GeocodedLocationsFile,
  WaterBoundaryAggregateProperties,
  WaterBoundarySource,
  WaterFacility,
  WaterFacilityFeatureProperties,
  WaterManifest,
  WaterNoticeRow,
  WaterPointCategory,
  WaterSampleRow,
} from './types'
import { readWaterLink } from '@/lib/mapApps/mapLinks'
import {
  WATER_VIEW_METRIC,
  waterBoundaryLevelAtom,
  waterBoundaryMetricAtom,
  waterBoundarySourceAtom,
  waterFacilityTypesAtom,
  waterHazardRatingsAtom,
  waterLayerModeAtom,
  waterNoticeKindsAtom,
  waterPointCategoriesAtom,
  waterSampleKindAtom,
  waterSampleParameterAtom,
  waterSelectedBoundaryAtom,
  waterSelectedFacilityAtom,
  waterShowBoundariesAtom,
  waterShowHeatmapAtom,
  waterShowPointsAtom,
  waterShowReportAtom,
} from '../state/water'
import { buildWaterTableSources, findRowFacility, WATER_FACILITIES_SOURCE } from './waterTable'
import {
  latestScrapedAt,
  mostSevereNoticeKind,
  noticeKindColor,
  WATER_NOTICE_KINDS,
  type WaterNoticeKind,
} from './noticeKinds'
import {
  INTERIOR_HEALTH,
  INTERIOR_HEALTH_MAP_URL,
  interiorHealthNotices,
  mergeInteriorHealthNotices,
  type InteriorHealthFile,
} from './noticeMerge'

import { DEFAULT_WATER_AREAS, linkedWaterAreas, misplacedFacility } from './areas'
import { NOTICE_WEIGHT } from './density'
import { withFacilityNotices } from './facilityNotices'
import { WATER_ROOT, waterFiles, waterSamples, waterNotices, waterNoticeDates } from './records'

function useWaterJson<T>(active: boolean, filename: string) {
  return useJsonManifest<T>(active ? `${WATER_ROOT}/${filename}` : null)
}

/** Opens the tab on the view its address names. Only the first address counts; after it, the page writes the address. */
export function useWaterLink(params: URLSearchParams) {
  const { heat, areas } = readWaterLink(params)
  const linked = linkedWaterAreas(areas)
  const named = params.get('waterView')
  const view = named === 'notices' || named === 'samples' ? named : 'facilities'
  useAtomInitialValues([
    [waterLayerModeAtom, view],
    [waterBoundaryMetricAtom, WATER_VIEW_METRIC[view]],
    [waterShowHeatmapAtom, heat],
    [waterShowBoundariesAtom, linked ? true : DEFAULT_WATER_AREAS.shown],
    [waterBoundarySourceAtom, linked?.source ?? DEFAULT_WATER_AREAS.source],
    [waterBoundaryLevelAtom, linked?.level ?? DEFAULT_WATER_AREAS.level],
  ])
}

const sampleDay = ({ date }: { date: Date | null }) => date && dayOf(date)

function countHazards(facilities: readonly WaterFacility[]) {
  const counts: Record<string, number> = {}
  for (const facility of facilities) {
    if (facility.noticeOnly) continue
    const rating = facility.hazardRating || 'Unknown'
    counts[rating] = (counts[rating] ?? 0) + 1
  }
  return counts
}

export function useWaterData(active: boolean, opensWith: URLSearchParams | null = null) {
  // The tab's choices are atoms of the page's registry (`state/water.ts`).
  const [boundarySource, setBoundarySource] = useAtom(waterBoundarySourceAtom)
  const [boundaryLevel, setBoundaryLevel] = useAtom(waterBoundaryLevelAtom)
  const [showBoundaries, setShowBoundaries] = useAtom(waterShowBoundariesAtom)
  const [boundaryMetric, setBoundaryMetric] = useAtom(waterBoundaryMetricAtom)
  const [selectedBoundaryId, setSelectedBoundaryId] = useAtom(waterSelectedBoundaryAtom)
  const [layerMode, setLayerMode] = useAtom(waterLayerModeAtom)
  const [selectedHazardRatings, setSelectedHazardRatings] = useAtom(waterHazardRatingsAtom)
  const [selectedFacilityTypes, setSelectedFacilityTypes] = useAtom(waterFacilityTypesAtom)
  const [selectedNoticeKinds, setSelectedNoticeKinds] = useAtom(waterNoticeKindsAtom)
  const [sampleKindFilter, setSampleKindFilter] = useAtom(waterSampleKindAtom)
  const [sampleParameterFilter, setSampleParameterFilter] = useAtom(waterSampleParameterAtom)
  const [showPoints, setShowPoints] = useAtom(waterShowPointsAtom)
  const [visiblePointCategories, setVisiblePointCategories] = useAtom(waterPointCategoriesAtom)
  const [showHeatmap, setShowHeatmap] = useAtom(waterShowHeatmapAtom)
  const [selectedFacilityId, setSelectedFacilityId] = useAtom(waterSelectedFacilityAtom)
  const [showSelectedFacilityReport, setShowSelectedFacilityReport] = useAtom(waterShowReportAtom)

  const manifest = useWaterJson<WaterManifest>(active, 'water_download_manifest.json')
  const facilitiesJson = useWaterJson<unknown>(active, waterFiles.facilities)
  const bacteriologicalJson = useWaterJson<unknown>(active, waterFiles.bacteriological)
  const chemicalJson = useWaterJson<unknown>(active, waterFiles.chemical)
  const noticesJson = useWaterJson<unknown>(active, waterFiles.active)
  const combinedNoticesJson = useWaterJson<unknown>(active, waterFiles.combined)
  const interiorHealthJson = useWaterJson<InteriorHealthFile>(active, waterFiles.interior)
  const combinedNoticesSummary = useWaterJson<CombinedWaterNoticesSummary>(
    active,
    'combined_water_notices_summary.json',
  )
  const referenceJson = useWaterJson<unknown>(active, 'water_reference.json')
  const geocodedLocations = useJsonManifest<GeocodedLocationsFile>(
    active ? '/data/geocoding/geocoded_locations.json' : null,
  )
  const boundaryConfig = WATER_BOUNDARY_CONFIG[boundaryLevel]
  const boundaryJson = useJsonManifest<BoundaryFeatureCollection>(active && showBoundaries ? boundaryConfig.path : null)

  const samples = useMemo(
    () => [
      ...waterSamples(bacteriologicalJson.data, 'bacteriological'),
      ...waterSamples(chemicalJson.data, 'chemical'),
    ],
    [bacteriologicalJson.data, chemicalJson.data],
  )

  const notices = useMemo(() => waterNotices(combinedNoticesJson.data), [combinedNoticesJson.data])
  const fallbackNotices = useMemo(() => waterNotices(noticesJson.data), [noticesJson.data])

  // Interior Health's advisories, joined to the same notices WaterToday lists (noticeMerge.ts).
  const interiorHealthMerge = useMemo(
    () =>
      mergeInteriorHealthNotices(
        notices.length > 0 ? notices : fallbackNotices,
        interiorHealthNotices(interiorHealthJson.data),
      ),
    [fallbackNotices, interiorHealthJson.data, notices],
  )
  const activeNotices = interiorHealthMerge.notices

  const facilities = useMemo(() => {
    const geocodedByIndex = new Map(
      (geocodedLocations.data?.locations ?? [])
        .filter((location) => location.dataset === 'water_drinking')
        .map((location) => [location.source_index, location]),
    )
    const baseFacilities = findArray(facilitiesJson.data, ['facilities', 'records', 'rows'])
      .map((record, index) => {
        const facility = normalizeFacility(record, index)
        const geocoded = geocodedByIndex.get(index)
        if (!facility || !geocoded) return facility
        return {
          ...facility,
          latitude: geocoded.latitude,
          longitude: geocoded.longitude,
          geocodedAddress: geocoded.google_geocoded_address,
          geocodePartialMatch: geocoded.google_partial_match,
        }
      })
      .filter((facility): facility is WaterFacility => Boolean(facility))
    const byId = new Map(baseFacilities.map((facility) => [facility.id, facility]))
    const byName = new Map(baseFacilities.map((facility) => [facility.name.toLowerCase(), facility]))
    const sampled = new Map<
      string,
      Pick<WaterFacility, 'bacteriologicalSamples' | 'chemicalResults' | 'lastSampleDate'>
    >()
    for (const sample of samples) {
      const facility =
        (sample.facilityId && byId.get(sample.facilityId)) ||
        (sample.facilityName && byName.get(sample.facilityName.toLowerCase()))
      if (!facility) continue
      let update = sampled.get(facility.id)
      if (!update) {
        const { bacteriologicalSamples, chemicalResults, lastSampleDate } = facility
        update = { bacteriologicalSamples, chemicalResults, lastSampleDate }
        sampled.set(facility.id, update)
      }
      if (sample.kind === 'bacteriological') update.bacteriologicalSamples += 1
      else update.chemicalResults += 1
      if (sample.date && (!update.lastSampleDate || sample.date > update.lastSampleDate))
        update.lastSampleDate = sample.date
    }
    return withFacilityNotices(
      baseFacilities.map((facility) => ({ ...facility, ...sampled.get(facility.id) })),
      activeNotices,
    ).sort(
      (left, right) =>
        right.activeNotices - left.activeNotices ||
        right.bacteriologicalSamples + right.chemicalResults - left.bacteriologicalSamples - left.chemicalResults,
    )
  }, [activeNotices, facilitiesJson.data, geocodedLocations.data, samples])

  const hazardCounts = useMemo(() => countHazards(facilities), [facilities])

  const hazardOptions = useMemo(() => orderHazardRatings(Object.keys(hazardCounts)), [hazardCounts])

  const facilityTypeCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const facility of facilities) {
      if (facility.noticeOnly) continue
      const type = facility.type || 'Unknown'
      counts[type] = (counts[type] ?? 0) + 1
    }
    return counts
  }, [facilities])

  const facilityTypeOptions = useMemo(
    () =>
      Object.keys(facilityTypeCounts).sort(
        (left, right) => facilityTypeCounts[right] - facilityTypeCounts[left] || left.localeCompare(right),
      ),
    [facilityTypeCounts],
  )

  const noticeKindCounts = useMemo(() => {
    const counts: Partial<Record<WaterNoticeKind, number>> = {}
    for (const notice of activeNotices) counts[notice.kind] = (counts[notice.kind] ?? 0) + 1
    return counts
  }, [activeNotices])

  const noticeKindOptions = useMemo(
    () => WATER_NOTICE_KINDS.filter((entry) => (noticeKindCounts[entry.kind] ?? 0) > 0).map((entry) => entry.kind),
    [noticeKindCounts],
  )

  // The notice type filter belongs to the Notices view; the other views count every notice.
  const noticeKindFilter = layerMode === 'notices' ? selectedNoticeKinds : null

  const toggleNoticeKind = useCallback(
    (kind: WaterNoticeKind) => {
      const current = selectedNoticeKinds ?? noticeKindOptions
      setSelectedNoticeKinds(current.includes(kind) ? current.filter((value) => value !== kind) : [...current, kind])
    },
    [noticeKindOptions, selectedNoticeKinds, setSelectedNoticeKinds],
  )

  const shownNotices = useMemo(
    () => (noticeKindFilter ? activeNotices.filter((notice) => noticeKindFilter.includes(notice.kind)) : activeNotices),
    [activeNotices, noticeKindFilter],
  )

  // When each source's notices were read. Interior Health is fetched on its own, so
  // its date says nothing about the HealthSpace and WaterToday extracts.
  const noticeSourceDates = useMemo(() => waterNoticeDates(activeNotices), [activeNotices])

  /** When the extracts were read: the facilities and the HealthSpace and WaterToday notices. */
  const scrapedAt = useMemo(() => {
    const stamps: unknown[] = []
    for (const record of findArray(facilitiesJson.data, ['facilities', 'records', 'rows']))
      stamps.push(record.scraped_at)
    for (const { source, date } of noticeSourceDates) if (source !== INTERIOR_HEALTH) stamps.push(date.toISOString())
    return latestScrapedAt(stamps)
  }, [facilitiesJson.data, noticeSourceDates])

  const interiorHealth = useMemo(() => {
    const file = interiorHealthJson.data
    if (!file || !Array.isArray(file.advisories)) return null
    const scraped = latestScrapedAt([file.scraped_at])
    return {
      scrapedAt: scraped,
      mapUrl: file.map_url || INTERIOR_HEALTH_MAP_URL,
      systemCount: typeof file.system_count === 'number' ? file.system_count : null,
      advisoryCount: interiorHealthMerge.joined + interiorHealthMerge.added,
      joined: interiorHealthMerge.joined,
      added: interiorHealthMerge.added,
    }
  }, [interiorHealthJson.data, interiorHealthMerge])

  const sampleKindCounts = useMemo(() => {
    const counts: Record<WaterSampleRow['kind'], number> = {
      bacteriological: 0,
      chemical: 0,
    }
    for (const sample of samples) {
      counts[sample.kind] += 1
    }
    return counts
  }, [samples])

  const sampleParameterCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const sample of samples) {
      if (sampleKindFilter !== 'all' && sample.kind !== sampleKindFilter) continue
      const parameter = sample.parameter || (sample.kind === 'bacteriological' ? 'Bacteriological' : 'Unknown')
      counts[parameter] = (counts[parameter] ?? 0) + 1
    }
    return counts
  }, [sampleKindFilter, samples])

  const sampleParameterOptions = useMemo(
    () =>
      Object.entries(sampleParameterCounts)
        .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
        .map(([parameter, count]) => ({
          value: parameter,
          label: `${parameter} (${count.toLocaleString(DEFAULT_LOCALE)})`,
        })),
    [sampleParameterCounts],
  )

  // A parameter that drops out of the current options falls back to 'all'
  // without rewriting the user's stored choice.
  const effectiveSampleParameterFilter =
    sampleParameterFilter !== 'all' && sampleParameterOptions.some((option) => option.value === sampleParameterFilter)
      ? sampleParameterFilter
      : 'all'

  const timeline = useMapTimeline(
    'water',
    useMemo(() => timelineRange(samples.map(sampleDay)), [samples]),
    opensWith,
  )
  const { span } = timeline

  const filteredSamples = useMemo(() => {
    return samples.filter((sample) => {
      if (sampleKindFilter !== 'all' && sample.kind !== sampleKindFilter) return false
      if (effectiveSampleParameterFilter !== 'all') {
        const parameter = sample.parameter || (sample.kind === 'bacteriological' ? 'Bacteriological' : 'Unknown')
        if (parameter !== effectiveSampleParameterFilter) return false
      }
      return !span || inSpan(sampleDay(sample), span)
    })
  }, [sampleKindFilter, effectiveSampleParameterFilter, samples, span])

  const facilityLookup = useMemo(
    () => ({
      byId: new Map(facilities.map((facility) => [facility.id, facility])),
      byName: new Map(facilities.map((facility) => [facility.name.toLowerCase(), facility])),
    }),
    [facilities],
  )

  const activeFacilityIds = useMemo(() => {
    const sampleFilterActive = span != null || sampleKindFilter !== 'all' || effectiveSampleParameterFilter !== 'all'
    if (!sampleFilterActive) return null
    const ids = new Set<string>()
    for (const sample of filteredSamples) {
      const facility =
        (sample.facilityId && facilityLookup.byId.get(sample.facilityId)) ||
        (sample.facilityName && facilityLookup.byName.get(sample.facilityName.toLowerCase()))
      if (facility) ids.add(facility.id)
    }
    return ids
  }, [facilityLookup, filteredSamples, sampleKindFilter, effectiveSampleParameterFilter, span])

  const facilityFilteredSampleCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const sample of filteredSamples) {
      const facility =
        (sample.facilityId && facilityLookup.byId.get(sample.facilityId)) ||
        (sample.facilityName && facilityLookup.byName.get(sample.facilityName.toLowerCase()))
      if (facility) counts.set(facility.id, (counts.get(facility.id) ?? 0) + 1)
    }
    return counts
  }, [facilityLookup, filteredSamples])

  const visibleFacilities = useMemo(() => {
    const modeFiltered = facilities.filter((facility) => {
      if (layerMode === 'notices') return facility.activeNotices > 0
      if (layerMode === 'samples')
        return !facility.noticeOnly && facility.bacteriologicalSamples + facility.chemicalResults > 0
      return !facility.noticeOnly
    })
    const kindFiltered = noticeKindFilter
      ? modeFiltered.flatMap((facility) => {
          // A facility shows only the notices of the chosen kinds, and only while it has one.
          const ids: string[] = []
          const kinds: WaterNoticeKind[] = []
          ;(facility.noticeKinds ?? []).forEach((kind, index) => {
            if (!noticeKindFilter.includes(kind)) return
            kinds.push(kind)
            ids.push(facility.noticeIds?.[index] ?? '')
          })
          return kinds.length ? [{ ...facility, activeNotices: kinds.length, noticeKinds: kinds, noticeIds: ids }] : []
        })
      : modeFiltered
    const facetFiltered = kindFiltered.filter((facility) => {
      if (facility.noticeOnly) return true
      const matchesHazard = !selectedHazardRatings || selectedHazardRatings.includes(facility.hazardRating || 'Unknown')
      const matchesType = !selectedFacilityTypes || selectedFacilityTypes.includes(facility.type || 'Unknown')
      return matchesHazard && matchesType
    })
    if (!activeFacilityIds) return facetFiltered
    return facetFiltered.filter((facility) => activeFacilityIds.has(facility.id))
  }, [activeFacilityIds, facilities, layerMode, noticeKindFilter, selectedFacilityTypes, selectedHazardRatings])

  /** What the map's legend counts: the facilities the filters and the timeline leave on it. */
  const shownHazardCounts = useMemo(() => countHazards(visibleFacilities), [visibleFacilities])

  const mappedFacilities = useMemo(
    () => visibleFacilities.filter((facility) => facility.latitude != null && facility.longitude != null),
    [visibleFacilities],
  )

  const tableSources = useMemo(
    () =>
      buildWaterTableSources({
        facilities: visibleFacilities,
        samples: filteredSamples,
        notices: shownNotices,
        lookup: facilityLookup,
        loading: !facilitiesJson.data && !facilitiesJson.error,
      }),
    [shownNotices, facilitiesJson.data, facilitiesJson.error, facilityLookup, filteredSamples, visibleFacilities],
  )
  const selectTableRow = useCallback(
    (row: WaterFacility | WaterSampleRow | WaterNoticeRow, source: MapTableSource) => {
      setSelectedFacilityId(
        source.id === WATER_FACILITIES_SOURCE
          ? row.id
          : (findRowFacility(row as WaterSampleRow | WaterNoticeRow, facilityLookup)?.id ?? null),
      )
    },
    [facilityLookup, setSelectedFacilityId],
  )

  const visibleNoticeCount = useMemo(
    () => visibleFacilities.reduce((sum, facility) => sum + facility.activeNotices, 0),
    [visibleFacilities],
  )

  const selectedFacility = useMemo(
    () => (selectedFacilityId ? (facilities.find((facility) => facility.id === selectedFacilityId) ?? null) : null),
    [facilities, selectedFacilityId],
  )

  const selectedFacilitySamples = useMemo(
    () =>
      selectedFacility
        ? samples
            .filter((sample) => sameFacility(sample, selectedFacility))
            .sort((left, right) => (right.date?.getTime() ?? 0) - (left.date?.getTime() ?? 0))
        : [],
    [samples, selectedFacility],
  )

  const selectedFacilityNotices = useMemo(
    () =>
      selectedFacility
        ? activeNotices
            .filter((notice) => sameFacility(notice, selectedFacility))
            .sort((left, right) => (right.date?.getTime() ?? 0) - (left.date?.getTime() ?? 0))
        : [],
    [activeNotices, selectedFacility],
  )

  const selectedFacilityInspections = useMemo(
    () => (selectedFacility ? getInspectionRows(selectedFacility) : []),
    [selectedFacility],
  )

  const bucketCounts = useMemo(() => countTimeline('month', samples, sampleDay), [samples])

  const heatmapData = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: 'FeatureCollection',
      features: mappedFacilities.map((facility) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [facility.longitude as number, facility.latitude as number] },
        properties: {
          id: facility.id,
          weight: Math.max(
            1,
            facility.activeNotices * NOTICE_WEIGHT +
              (facilityFilteredSampleCounts.get(facility.id) ?? getFacilitySampleTotal(facility)),
          ),
        },
      })),
    }),
    [facilityFilteredSampleCounts, mappedFacilities],
  )

  const facilityPointData = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point, WaterFacilityFeatureProperties>>(
    () => ({
      type: 'FeatureCollection',
      features: mappedFacilities.flatMap((facility) => {
        const categories: WaterPointCategory[] = []
        if (!facility.noticeOnly) categories.push('facility')
        if (!facility.noticeOnly && getFacilitySampleTotal(facility) > 0) categories.push('samples')
        if (facility.activeNotices > 0) categories.push('notice')
        const noticeKind = mostSevereNoticeKind(facility.noticeKinds ?? [])
        return categories.map((category) => ({
          type: 'Feature' as const,
          geometry: {
            type: 'Point' as const,
            coordinates: [facility.longitude as number, facility.latitude as number],
          },
          properties: {
            id: facility.id,
            name: facility.name,
            category,
            hazardRating: facility.hazardRating || 'Unknown',
            noticeKind: noticeKind ?? '',
            pointColor:
              category === 'facility'
                ? (WATER_HAZARD_DOT_COLORS[facility.hazardRating || 'Unknown'] ?? WATER_HAZARD_DOT_COLORS.Unknown)
                : category === 'notice' && noticeKind
                  ? noticeKindColor(noticeKind)
                  : WATER_POINT_COLORS[category],
          },
        }))
      }),
    }),
    [mappedFacilities],
  )

  const togglePointCategory = useCallback(
    (category: WaterPointCategory) => {
      setVisiblePointCategories((current) =>
        current.includes(category) ? current.filter((item) => item !== category) : [...current, category],
      )
    },
    [setVisiblePointCategories],
  )

  const boundaryLevelOptions =
    boundarySource === 'bcHealth'
      ? WATER_HEALTH_LEVEL_OPTIONS
      : boundarySource === 'regionalDistrict'
        ? WATER_REGIONAL_DISTRICT_LEVEL_OPTIONS
        : boundarySource === 'census'
          ? WATER_CENSUS_LEVEL_OPTIONS
          : boundarySource === 'watershed'
            ? WATER_WATERSHED_LEVEL_OPTIONS
            : WATER_NR_ADMIN_LEVEL_OPTIONS

  const boundaries = useMemo(
    () => prepareBoundaries(boundaryJson.data, boundaryConfig),
    [boundaryConfig, boundaryJson.data],
  )

  const areasAt = useMemo(() => areaLookup(boundaries.features), [boundaries])
  const boundaryFacilities = useMemo(() => {
    const inside: WaterFacility[][] = boundaries.features.map(() => [])
    for (const facility of mappedFacilities) {
      if (misplacedFacility(facility.source)) continue
      for (const area of areasAt(facility.longitude as number, facility.latitude as number)) inside[area].push(facility)
    }
    return inside
  }, [areasAt, boundaries, mappedFacilities])

  const boundaryData = useMemo<
    GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, WaterBoundaryAggregateProperties>
  >(
    () => ({
      type: 'FeatureCollection',
      features: boundaries.features.map((feature, index) => {
        const boundaryId = String(feature.properties?.boundaryId ?? feature.id ?? index)
        const boundaryName = String(feature.properties?.boundaryName ?? 'Boundary')
        const containedFacilities = boundaryFacilities[index]
        const properties: WaterBoundaryAggregateProperties = {
          ...feature.properties,
          boundaryId,
          boundaryName,
          facilityCount: containedFacilities.length,
          sampleRows: containedFacilities.reduce(
            (sum, facility) =>
              sum + (facilityFilteredSampleCounts.get(facility.id) ?? getFacilitySampleTotal(facility)),
            0,
          ),
          avgSamplesPerFacility: 0,
          activeNotices: containedFacilities.reduce((sum, facility) => sum + facility.activeNotices, 0),
          metricValue: 0,
        }
        properties.avgSamplesPerFacility =
          properties.facilityCount > 0 ? properties.sampleRows / properties.facilityCount : 0
        properties.metricValue = getBoundaryMetricValue(properties, boundaryMetric)
        return {
          ...feature,
          id: boundaryId,
          properties,
        }
      }),
    }),
    [boundaries, boundaryFacilities, boundaryMetric, facilityFilteredSampleCounts],
  )

  const boundaryMaxValue = useMemo(
    () => Math.max(1, ...boundaryData.features.map((feature) => feature.properties?.metricValue ?? 0)),
    [boundaryData],
  )

  const selectedBoundary = useMemo(
    () =>
      selectedBoundaryId
        ? (boundaryData.features.find((feature) => feature.properties.boundaryId === selectedBoundaryId) ?? null)
        : null,
    [boundaryData, selectedBoundaryId],
  )

  const handleBoundarySourceChange = useCallback(
    (source: WaterBoundarySource) => {
      setBoundarySource(source)
      setBoundaryLevel(
        source === 'bcHealth'
          ? 'chsa'
          : source === 'regionalDistrict'
            ? 'regionalDistrict'
            : source === 'census'
              ? 'da'
              : source === 'watershed'
                ? 'watershedGroup'
                : 'nrDistrict',
      )
      setShowBoundaries(true)
      setSelectedBoundaryId(null)
    },
    [setBoundaryLevel, setBoundarySource, setSelectedBoundaryId, setShowBoundaries],
  )

  const toggleHazardRating = useCallback(
    (rating: string) => {
      const current = selectedHazardRatings ?? hazardOptions
      setSelectedHazardRatings(
        current.includes(rating) ? current.filter((value) => value !== rating) : [...current, rating],
      )
    },
    [hazardOptions, selectedHazardRatings, setSelectedHazardRatings],
  )

  const toggleFacilityType = useCallback(
    (type: string) => {
      const current = selectedFacilityTypes ?? facilityTypeOptions
      setSelectedFacilityTypes(current.includes(type) ? current.filter((value) => value !== type) : [...current, type])
    },
    [facilityTypeOptions, selectedFacilityTypes, setSelectedFacilityTypes],
  )

  return {
    manifest,
    facilitiesJson,
    bacteriologicalJson,
    chemicalJson,
    noticesJson,
    combinedNoticesJson,
    combinedNoticesSummary,
    referenceJson,
    geocodedLocations,
    boundaryJson,
    boundarySource,
    boundaryLevel,
    boundaryLevelOptions,
    showBoundaries,
    setShowBoundaries,
    boundaryMetric,
    setBoundaryMetric,
    selectedBoundaryId,
    setSelectedBoundaryId,
    handleBoundarySourceChange,
    setBoundaryLevel,
    layerMode,
    setLayerMode,
    hazardOptions,
    hazardCounts,
    shownHazardCounts,
    selectedHazardRatings,
    toggleHazardRating,
    facilityTypeOptions,
    facilityTypeCounts,
    selectedFacilityTypes,
    toggleFacilityType,
    noticeKindOptions,
    noticeKindCounts,
    selectedNoticeKinds,
    toggleNoticeKind,
    shownNoticeCount: shownNotices.length,
    scrapedAt,
    noticeSourceDates,
    interiorHealth,
    interiorHealthJson,
    sampleKindFilter,
    setSampleKindFilter,
    sampleKindCounts,
    sampleParameterFilter: effectiveSampleParameterFilter,
    setSampleParameterFilter,
    sampleParameterOptions,
    sampleParameterCounts,
    showPoints,
    setShowPoints,
    visiblePointCategories,
    togglePointCategory,
    showHeatmap,
    setShowHeatmap,
    facilities,
    visibleFacilities,
    visibleNoticeCount,
    mappedFacilities,
    samples,
    filteredSamples,
    notices: activeNotices,
    combinedNoticeCount: notices.length,
    selectedFacility,
    selectedFacilitySamples,
    selectedFacilityNotices,
    selectedFacilityInspections,
    selectedFacilityId,
    setSelectedFacilityId,
    tableSources,
    selectedTableRowId: selectedFacilityId,
    selectTableRow,
    showSelectedFacilityReport,
    setShowSelectedFacilityReport,
    bucketCounts,
    timeline,
    heatmapData,
    facilityPointData,
    boundaries,
    boundaryData,
    boundaryMaxValue,
    selectedBoundary,
  }
}

export type WaterState = ReturnType<typeof useWaterData>
