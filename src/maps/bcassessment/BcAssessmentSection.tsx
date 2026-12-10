import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { DEFAULT_LOCALE, formatCompactCurrency } from '@/lib/format'
import { useSearchParams } from 'react-router-dom'
import { useUrlParamSync } from '@/hooks/useUrlState'
import { useUrlSelection } from '@/hooks/useUrlSelection'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { MobileFeatureCard } from '@/components/ui/mobile-feature-card'
import { useIsMobile } from '@/hooks/useIsMobile'
import { MapLegendPanel, MapSteppedLegend } from '@/components/ui/map-panels'
import { Timeline } from '@/components/ui/timeline'
import { toggleArrayItem } from '@/hooks/useToggleArray'
import { BcAssessmentMap } from './components/BcAssessmentMap'
import { BcAssessmentSidebar, PropertyDetails } from './components/BcAssessmentSidebar'
import { ParcelBylaws } from './bylaws/ParcelBylaws'
import { TransitEligibilityPanel } from './bylaws/TransitEligibilityPanel'
import { UNBC_REVIEW_ASSESSMENT_IDS } from './bylaws/transitEvidence'
import { useParcelBylaws } from './bylaws/useParcelBylaws'
import { ZoningAmendmentMap } from './bylaws/ZoningHistoryPanel'
import { mappedAmendmentPids } from './bylaws/zoningHistory'
import { normalizePid } from './bylaws/cityLayers'
import { exhibitsForYear, zoningExhibitSource } from './bylaws/zoningExhibits'
import { readComparisonSelection, type ComparisonSelection } from './bylaws/ParcelComparisonPanel'
import { HOUSING_SOURCES, CITY_CADASTRE, OVERLAYS } from './bylaws/sources'
import { useBcAssessmentData } from './hooks/useBcAssessmentData'
import { useBoundaryData } from './hooks/useBoundaryData'
import { useBoundaryAggregates } from './hooks/useBoundaryAggregates'
import { ALL_CATEGORIES, ASSESSMENT_HISTORY_START_YEAR, CATEGORY_LABELS, VALUE_STOPS, YEAR_STOPS } from './constants'
import type {
  AssessmentBoundaryLevel,
  AssessmentBoundarySource,
  Property,
  PropertyCategory,
  ColorMetric,
  BoundaryLevel,
} from './types'
import { ToolState } from '@/lib/state/web/ToolState'
import { bcAssessmentWorkers } from './state/web'

const REGION_PARAM = ['region'] as const
const getPropertyId = (property: Property) => property.id

// A search reads these for all ~30,000 parcels, and toLocaleString rebuilds its
// formatter on each call, so the table keeps one formatter and plain property reads.
const PARCEL_CURRENCY = new Intl.NumberFormat(DEFAULT_LOCALE, {
  style: 'currency',
  currency: 'CAD',
  maximumFractionDigits: 0,
})
const parcelCurrency = (value: number) => PARCEL_CURRENCY.format(value)
const parcelRowId = (property: Property) => property.id || property.roll

const PARCEL_COLUMNS = [
  textColumn<Property>('address', 'Address', (property) => property.address, { width: 240 }),
  textColumn<Property>('category', 'Category', (property) => CATEGORY_LABELS[property.category], { width: 130 }),
  numberColumn<Property>('totalAssessed', 'Total assessed', (property) => property.totalAssessed, {
    format: parcelCurrency,
    width: 140,
  }),
  numberColumn<Property>('totalLand', 'Land', (property) => property.totalLand, { format: parcelCurrency }),
  numberColumn<Property>('totalBuilding', 'Building', (property) => property.totalBuilding, {
    format: parcelCurrency,
  }),
  numberColumn<Property>('yearBuilt', 'Year built', (property) => property.yearBuilt, { format: String, width: 100 }),
  numberColumn<Property>('salePrice', 'Sale price', (property) => property.salePrice, { format: parcelCurrency }),
  textColumn<Property>('saleDate', 'Sale date', (property) => property.saleDate, { width: 120 }),
  textColumn<Property>('roll', 'Roll', (property) => property.roll, { width: 130 }),
]

type AssessmentLegendMode = 'rows' | 'horizontal' | 'gradient'

const ASSESSMENT_LEGEND_MODE: AssessmentLegendMode = 'horizontal'

const DEFAULT_LEVEL_BY_SOURCE: Record<AssessmentBoundarySource, AssessmentBoundaryLevel> = {
  bcHealth: 'chsa',
  regionalDistrict: 'regionalDistrict',
  census: 'ct',
  cityPG: 'elementarySchoolCatchment',
  watershed: 'majorWatershed',
}

const SOURCE_BY_LEVEL: Record<AssessmentBoundaryLevel, AssessmentBoundarySource> = {
  healthAuthority: 'bcHealth',
  hsda: 'bcHealth',
  lha: 'bcHealth',
  chsa: 'bcHealth',
  regionalDistrict: 'regionalDistrict',
  ct: 'census',
  da: 'census',
  db: 'census',
  elementarySchoolCatchment: 'cityPG',
  secondarySchoolCatchment: 'cityPG',
  majorWatershed: 'watershed',
  watershedGroup: 'watershed',
  assessmentWatershed: 'watershed',
}

function isAssessmentBoundaryLevel(level: string | null): level is AssessmentBoundaryLevel {
  return !!level && level in SOURCE_BY_LEVEL
}

function isAssessmentBoundarySource(source: string | null): source is AssessmentBoundarySource {
  return !!source && source in DEFAULT_LEVEL_BY_SOURCE
}

function BcAssessmentPage() {
  const isMobileViewport = useIsMobile()
  const [searchParams] = useSearchParams()
  const { properties, loading, error } = useBcAssessmentData()

  // null means "no explicit selection yet" and resolves to every category, so
  // no initialization effect is needed once properties load.
  const [selectedCategoriesOverride, setSelectedCategoriesOverride] = useState<PropertyCategory[] | null>(null)
  const selectedCategories = selectedCategoriesOverride ?? ALL_CATEGORIES
  const [searchQuery, setSearchQuery] = useState(() => searchParams.get('q') || '')
  const [colorMetric, setColorMetric] = useState<ColorMetric>(
    () => (searchParams.get('metric') as ColorMetric) || 'totalAssessed',
  )
  const [boundaryLevel, setBoundaryLevel] = useState<BoundaryLevel>(() => {
    const boundary = searchParams.get('boundary')
    return isAssessmentBoundaryLevel(boundary) ? boundary : 'none'
  })
  const [boundarySource, setBoundarySource] = useState<AssessmentBoundarySource>(() => {
    const source = searchParams.get('source')
    if (isAssessmentBoundarySource(source)) return source
    const boundary = searchParams.get('boundary')
    return isAssessmentBoundaryLevel(boundary) ? SOURCE_BY_LEVEL[boundary] : 'census'
  })
  const [selectedBoundaryId, setSelectedBoundaryId] = useState<string | null>(() => searchParams.get('region'))
  const [showTimeline, setShowTimeline] = useState(false)
  const [showTransitStops, setShowTransitStops] = useState(() => searchParams.get('sixUnitTransit') === '1')
  const [showScheduleJ, setShowScheduleJ] = useState(() => searchParams.get('scheduleJ') === '1')
  const [showAmendments, setShowAmendments] = useState(() => searchParams.get('amendments') === '1')
  const [includeAmendmentAddresses, setIncludeAmendmentAddresses] = useState(
    () => searchParams.get('amendmentAddresses') === '1',
  )
  const [amendmentYear, setAmendmentYear] = useState(() => {
    const value = searchParams.get('amendmentYear')
    return value && /^[0-9]{4}$/.test(value) ? value : 'all'
  })
  const unbcReviewParcels = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: showTransitStops
        ? properties
            .filter(({ id }) => UNBC_REVIEW_ASSESSMENT_IDS.has(id))
            .map(({ id, geometry }) => ({ type: 'Feature', properties: { id }, geometry }))
        : [],
    }),
    [properties, showTransitStops],
  )

  const { boundaryData } = useBoundaryData(boundaryLevel)

  const propertySelection = useUrlSelection<Property>({
    param: 'property',
    items: properties,
    getId: getPropertyId,
    clearParams: REGION_PARAM,
  })
  const effectiveSelectedProperty = propertySelection.selected

  const timelineYearOptions = useMemo(() => {
    const maxHistoryLength = properties.reduce((max, property) => Math.max(max, property.histValues?.length ?? 0), 0)
    if (maxHistoryLength === 0) return [new Date().getFullYear()]
    return Array.from({ length: maxHistoryLength }, (_, index) => ASSESSMENT_HISTORY_START_YEAR + index)
  }, [properties])
  const [timelineYearState, setTimelineYear] = useState(new Date().getFullYear())
  const timelineYear = timelineYearOptions.includes(timelineYearState)
    ? timelineYearState
    : (timelineYearOptions[timelineYearOptions.length - 1] ?? timelineYearState)

  const filteredBaseProperties = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return properties.filter((prop) => {
      const matchesCategory = selectedCategories.includes(prop.category)
      const matchesSearch = !query || prop.address.toLowerCase().includes(query)
      return matchesCategory && matchesSearch
    })
  }, [properties, selectedCategories, searchQuery])

  const filteredProperties = useMemo(() => {
    if (!showTimeline) return filteredBaseProperties
    const historyIndex = timelineYear - ASSESSMENT_HISTORY_START_YEAR

    return filteredBaseProperties.map((property) => {
      const historicalValue = property.histValues?.[historyIndex]
      if (typeof historicalValue !== 'number' || !Number.isFinite(historicalValue)) return property

      return {
        ...property,
        totalAssessed: historicalValue,
      }
    })
  }, [filteredBaseProperties, showTimeline, timelineYear])

  const visibleSelectedProperty = useMemo(() => {
    if (!effectiveSelectedProperty) return null
    return filteredBaseProperties.some((property) => property.id === effectiveSelectedProperty.id)
      ? effectiveSelectedProperty
      : null
  }, [filteredBaseProperties, effectiveSelectedProperty])

  const selectedDisplayProperty = useMemo(() => {
    if (!visibleSelectedProperty) return null
    return filteredProperties.find((property) => property.id === visibleSelectedProperty.id) ?? visibleSelectedProperty
  }, [filteredProperties, visibleSelectedProperty])

  const amendmentParcels = useMemo<GeoJSON.FeatureCollection>(() => {
    const pids = mappedAmendmentPids(amendmentYear)
    const civicPids = includeAmendmentAddresses ? mappedAmendmentPids(amendmentYear, true) : new Set<string>()
    const highlights: GeoJSON.Feature[] = filteredBaseProperties.flatMap(({ id, pid, geometry }) => {
      const key = normalizePid(pid) ?? ''
      const precise = pids.has(key)
      return precise || civicPids.has(key) ? [{ type: 'Feature', properties: { id, precise }, geometry }] : []
    })
    highlights.push(...exhibitsForYear(amendmentYear))
    return {
      type: 'FeatureCollection',
      features: highlights,
    }
  }, [amendmentYear, filteredBaseProperties, includeAmendmentAddresses])

  const bylawReview = useParcelBylaws(visibleSelectedProperty)
  const [shownBylawOverlay, setShownBylawOverlay] = useState<{ parcelId: string; overlayId: string } | null>(() => {
    const parcelId = searchParams.get('property')
    const overlayId = searchParams.get('parcelOverlay')
    return parcelId && overlayId && /^[a-z0-9-]{1,80}$/i.test(overlayId) ? { parcelId, overlayId } : null
  })
  const [comparisonState, setComparisonState] = useState<{ parcelId: string | null; selection: ComparisonSelection }>(
    () => ({ parcelId: searchParams.get('property'), selection: readComparisonSelection(searchParams) }),
  )
  const parcelComparison =
    comparisonState.parcelId === visibleSelectedProperty?.id
      ? comparisonState.selection
      : { open: false, from: null, to: null }

  const activeBylawOverlay = shownBylawOverlay?.parcelId === visibleSelectedProperty?.id ? shownBylawOverlay : null
  const displayedOverlay = activeBylawOverlay?.overlayId
  const review = bylawReview.result
  const highlightedOverlap =
    displayedOverlay === 'city-cadastre'
      ? review?.cityFootprint
      : displayedOverlay === 'schedule-k'
        ? review?.scheduleK?.assessment.geometry
        : displayedOverlay === 'schedule-k-city'
          ? review?.scheduleK?.city?.geometry
          : review?.overlays.find(({ id }) => id === displayedOverlay)?.geometry
  const activeSource = displayedOverlay
    ? (zoningExhibitSource(displayedOverlay) ?? OVERLAYS.find(({ id }) => id === displayedOverlay))
    : undefined
  const overlayLabel = highlightedOverlap
    ? (activeSource?.label ?? (displayedOverlay === 'city-cadastre' ? 'City cadastre' : 'Schedule K'))
    : undefined
  const parcelBylaws = visibleSelectedProperty && (
    <ParcelBylaws
      key={visibleSelectedProperty.id}
      pid={visibleSelectedProperty.pid}
      address={visibleSelectedProperty.address}
      geometry={visibleSelectedProperty.geometry}
      comparison={parcelComparison}
      onComparison={(selection) => setComparisonState({ parcelId: visibleSelectedProperty.id, selection })}
      highlightedOverlap={highlightedOverlap}
      overlayLabel={overlayLabel}
      overlaySource={
        activeSource?.bylaw ??
        (displayedOverlay?.startsWith('schedule-k')
          ? HOUSING_SOURCES.citySchedule
          : displayedOverlay === 'city-cadastre'
            ? { label: 'City cadastre layer', url: CITY_CADASTRE }
            : undefined)
      }
      yearBuilt={visibleSelectedProperty.yearBuilt}
      result={bylawReview.result}
      error={bylawReview.error}
      active={activeBylawOverlay?.overlayId ?? null}
      onRetry={bylawReview.retry}
      onShow={(overlayId) => {
        setShownBylawOverlay(
          activeBylawOverlay?.overlayId === overlayId ? null : { parcelId: visibleSelectedProperty.id, overlayId },
        )
      }}
    />
  )

  // A deep-linked property cannot resolve until its parcel records arrive.
  // Preserve the selection parameter while loading, as the parks section does.
  useUrlParamSync(
    propertySelection.pending
      ? null
      : {
          q: searchQuery.trim(),
          metric: colorMetric === 'totalAssessed' ? null : colorMetric,
          boundary: boundaryLevel === 'none' ? null : boundaryLevel,
          source: boundarySource === 'census' ? null : boundarySource,
          property: visibleSelectedProperty ? visibleSelectedProperty.id : null,
          region: selectedBoundaryId,
          sixUnitTransit: showTransitStops ? '1' : null,
          scheduleJ: showScheduleJ ? '1' : null,
          amendments: showAmendments ? '1' : null,
          amendmentYear: amendmentYear === 'all' ? null : amendmentYear,
          amendmentAddresses: includeAmendmentAddresses ? '1' : null,
          parcelOverlay: displayedOverlay ?? null,
          parcelCompare: parcelComparison.open ? '1' : null,
          parcelFrom: parcelComparison.from,
          parcelTo: parcelComparison.to,
        },
  )

  const timelineBucketValues = useMemo(() => {
    const totals = new Map<string, { total: number; count: number }>()
    for (const property of filteredBaseProperties) {
      property.histValues?.forEach((value, index) => {
        if (typeof value !== 'number' || !Number.isFinite(value)) return
        const year = String(ASSESSMENT_HISTORY_START_YEAR + index)
        const current = totals.get(year) ?? { total: 0, count: 0 }
        current.total += value
        current.count += 1
        totals.set(year, current)
      })
    }

    return new Map(
      Array.from(totals.entries()).map(([year, summary]) => [
        year,
        summary.count === 0 ? 0 : Math.round(summary.total / summary.count),
      ]),
    )
  }, [filteredBaseProperties])

  const timelineDateRange = useMemo(
    () => ({
      start: new Date(timelineYearOptions[0] ?? timelineYear, 0, 1),
      end: new Date(timelineYearOptions[timelineYearOptions.length - 1] ?? timelineYear, 0, 1),
    }),
    [timelineYear, timelineYearOptions],
  )

  const boundaryAggregates = useBoundaryAggregates(filteredProperties, boundaryLevel)
  const toggleCategory = useCallback((category: PropertyCategory) => {
    setSelectedCategoriesOverride((current) => toggleArrayItem(current ?? ALL_CATEGORIES, category))
  }, [])

  const handleClearSelection = useCallback(() => {
    propertySelection.clear()
    setSelectedBoundaryId(null)
    setShownBylawOverlay(null)
    setComparisonState({ parcelId: null, selection: { open: false, from: null, to: null } })
  }, [propertySelection])

  const handlePropertyClick = useCallback(
    (property: Property) => {
      if (effectiveSelectedProperty?.id === property.id) {
        handleClearSelection()
        return
      }
      propertySelection.select(property)
      setSelectedBoundaryId(null)
      setShownBylawOverlay(null)
      setComparisonState({ parcelId: null, selection: { open: false, from: null, to: null } })
    },
    [handleClearSelection, effectiveSelectedProperty, propertySelection],
  )

  const tableSources = useMemo(
    () => [
      defineTableSource<Property>({
        id: 'parcels',
        label: 'Parcels',
        color: '#2563eb',
        shape: 'fill',
        rows: filteredProperties,
        columns: PARCEL_COLUMNS,
        getRowId: parcelRowId,
        getRowCenter: (property) => [property.longitude, property.latitude],
        status: loading ? 'loading' : error ? 'error' : 'ready',
        emptyMessage: error ?? 'No parcels match these filters.',
        exportFileName: 'bc-assessment-parcels',
      }),
    ],
    [error, filteredProperties, loading],
  )
  const table = useMapTable({
    sources: tableSources,
    selectedRowId: visibleSelectedProperty ? parcelRowId(visibleSelectedProperty) : null,
    // handlePropertyClick toggles, and a table row or a link only ever means "show this one".
    onSelectRow: (property: Property) => {
      if (effectiveSelectedProperty?.id !== property.id) handlePropertyClick(property)
    },
    // BcAssessmentMap flies to the selected parcel, which also covers a click on the map.
    flyOnSelect: false,
  })

  const handleBoundaryClick = useCallback(
    (boundaryId: string) => {
      if (selectedBoundaryId === boundaryId) {
        handleClearSelection()
        return
      }
      setSelectedBoundaryId(boundaryId)
      propertySelection.select(null)
    },
    [handleClearSelection, selectedBoundaryId, propertySelection],
  )

  const handleBoundarySourceChange = useCallback((source: AssessmentBoundarySource) => {
    setBoundarySource(source)
    setBoundaryLevel(DEFAULT_LEVEL_BY_SOURCE[source])
    setSelectedBoundaryId(null)
  }, [])

  // Build legend
  const legendItems = useMemo(() => {
    const stops = colorMetric === 'yearBuilt' ? YEAR_STOPS : VALUE_STOPS
    return stops.map(([value, color]) => ({
      label: colorMetric === 'yearBuilt' ? String(value) : formatCompactCurrency(value),
      color,
    }))
  }, [colorMetric])

  const continuousLegendLabels = useMemo(() => {
    if (legendItems.length <= 4) return legendItems.map((item) => item.label)

    const indexes = [
      0,
      Math.round((legendItems.length - 1) / 3),
      Math.round(((legendItems.length - 1) * 2) / 3),
      legendItems.length - 1,
    ]

    return Array.from(new Set(indexes)).map((index) => legendItems[index].label)
  }, [legendItems])

  return (
    <MapSectionLayout
      table={table}
      mobilePeekTitle={<>BC Assessment | {filteredProperties.length.toLocaleString(DEFAULT_LOCALE)} parcels</>}
      mobilePeekSubtitle={<>{visibleSelectedProperty?.address || selectedBoundaryId || colorMetric}</>}
      sidebar={
        <BcAssessmentSidebar
          className={MAP_SIDEBAR_CLASS}
          properties={properties}
          filteredProperties={filteredProperties}
          selectedCategories={selectedCategories}
          selectedProperty={selectedDisplayProperty}
          parcelBylaws={parcelBylaws}
          transitEligibility={
            <TransitEligibilityPanel
              showStops={showTransitStops}
              onToggleStops={() => setShowTransitStops((show) => !show)}
              showScheduleJ={showScheduleJ}
              onToggleScheduleJ={() => setShowScheduleJ((show) => !show)}
            />
          }
          amendmentMap={
            <ZoningAmendmentMap
              year={amendmentYear}
              onYear={setAmendmentYear}
              shown={showAmendments}
              onToggle={() => setShowAmendments((show) => !show)}
              parcels={amendmentParcels.features.filter(({ properties }) => properties?.id).length}
              includeAddressMatches={includeAmendmentAddresses}
              onIncludeAddressMatches={setIncludeAmendmentAddresses}
            />
          }
          boundaryAggregates={boundaryAggregates}
          searchQuery={searchQuery}
          colorMetric={colorMetric}
          boundarySource={boundarySource}
          boundaryLevel={boundaryLevel}
          loading={loading}
          error={error}
          showTimeline={showTimeline}
          timelineYear={timelineYear}
          timelineYearOptions={timelineYearOptions}
          onSearchQueryChange={setSearchQuery}
          onToggleCategory={toggleCategory}
          onColorMetricChange={setColorMetric}
          onBoundarySourceChange={handleBoundarySourceChange}
          selectedBoundary={selectedBoundaryId ? (boundaryAggregates.get(selectedBoundaryId) ?? null) : null}
          onBoundaryLevelChange={(level) => {
            setBoundaryLevel(level)
            setSelectedBoundaryId(null)
          }}
          onPropertyClick={handlePropertyClick}
          onClearSelection={handleClearSelection}
          onToggleTimeline={() => setShowTimeline((current) => !current)}
          onTimelineYearChange={setTimelineYear}
        />
      }
    >
      <div className="relative h-full">
        <BcAssessmentMap
          properties={filteredProperties}
          colorMetric={colorMetric}
          selectedProperty={selectedDisplayProperty}
          highlightedOverlap={highlightedOverlap}
          showTransitStops={showTransitStops}
          unbcReviewParcels={unbcReviewParcels}
          showScheduleJ={showScheduleJ}
          amendmentParcels={showAmendments ? amendmentParcels : null}
          selectedBoundaryId={selectedBoundaryId}
          boundaryLevel={boundaryLevel}
          boundaryData={boundaryData}
          boundaryAggregates={boundaryAggregates}
          colorScaleMode={ASSESSMENT_LEGEND_MODE === 'gradient' ? 'continuous' : 'stepped'}
          onPropertyClick={handlePropertyClick}
          onBoundaryClick={handleBoundaryClick}
          loading={loading}
          table={table}
        />

        {/* Legend */}
        {legendItems.length > 0 && (
          <MapLegendPanel
            title={`${boundaryLevel !== 'none' ? 'Avg ' : ''}${colorMetric === 'yearBuilt' ? 'Year Built' : 'Assessed Value'}`}
            collapsible
            defaultCollapsed="mobile"
            width={ASSESSMENT_LEGEND_MODE === 'rows' ? 'md' : 'lg'}
          >
            {ASSESSMENT_LEGEND_MODE === 'rows' ? (
              <MapSteppedLegend bands={legendItems} variant="rows" showBandLabels={false} />
            ) : (
              <MapSteppedLegend
                bands={legendItems}
                variant={ASSESSMENT_LEGEND_MODE === 'gradient' ? 'gradient' : 'strip'}
                labels={ASSESSMENT_LEGEND_MODE === 'gradient' ? continuousLegendLabels : undefined}
              />
            )}
          </MapLegendPanel>
        )}

        {isMobileViewport && visibleSelectedProperty && (
          <MobileBcAssessmentFeatureCard
            property={selectedDisplayProperty ?? visibleSelectedProperty}
            parcelBylaws={parcelBylaws}
            onClose={handleClearSelection}
          />
        )}

        {showTimeline && timelineYearOptions.length > 1 && (
          <Timeline
            startDate={timelineDateRange.start}
            endDate={timelineDateRange.end}
            currentDate={new Date(timelineYear, 0, 1)}
            onDateChange={(date) => setTimelineYear(date.getFullYear())}
            onClose={() => setShowTimeline(false)}
            granularity="year"
            bucketCounts={timelineBucketValues}
            bucketValueFormatter={formatCompactCurrency}
            bucketValueLabel="avg assessed"
            percentChangeMode={{ enabled: true, label: 'YoY' }}
            statsLabel={`${formatCompactCurrency(timelineBucketValues.get(String(timelineYear)) ?? 0)} avg assessed`}
          />
        )}
      </div>
    </MapSectionLayout>
  )
}

function MobileBcAssessmentFeatureCard({
  property,
  parcelBylaws,
  onClose,
}: {
  property: Property
  parcelBylaws: ReactNode
  onClose: () => void
}) {
  return (
    <MobileFeatureCard cardKey={property.id} title={property.address} subtitle={property.description} onClose={onClose}>
      <PropertyDetails
        property={property}
        className="mt-3 rounded-md border border-blue-300/60 bg-blue-50 p-3 text-blue-900 dark:border-blue-800/60 dark:bg-blue-950/25 dark:text-blue-100"
      />
      <div className="mt-3">{parcelBylaws}</div>
    </MobileFeatureCard>
  )
}

/** BC Assessment, in its own registry (`docs/state-atoms.md`, **Registries**). */
export default function BcAssessmentSection() {
  return (
    <ToolState initialValues={bcAssessmentWorkers}>
      <BcAssessmentPage />
    </ToolState>
  )
}
