import { reportWindow, type Range } from '@/lib/mapApps/reportRange'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTimelineState } from '@/hooks/useTimelineState'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useSearchParams } from 'react-router-dom'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { dateColumn, numberColumn, textColumn } from '@/components/map/tableColumns'
import { defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { MobileFeatureCard } from '@/components/ui/mobile-feature-card'
import { Timeline } from '@/components/ui/timeline'
import { featureCenter, featuresBounds } from '@/lib/featureBounds'
import { formatDate, formatNumber } from '@/lib/format'
import { DroughtBasinDetails } from './components/DroughtBasinDetails'
import { DroughtLegend } from './components/DroughtLegend'
import { DroughtMap } from './components/DroughtMap'
import { DroughtSidebar } from './components/DroughtSidebar'
import { useDroughtData } from './hooks/useDroughtData'
import type { DroughtFeature, DroughtFeatureCollection, DroughtTimeSeriesRecord } from './types'

import {
  DEFAULT_YEAR,
  droughtPaint,
  selectBasinReport,
  recordOverlapsWindow,
  droughtRange,
  writeDroughtRange,
  droughtRangeLabel,
} from './constants'

const FALLBACK_YEARS = Array.from({ length: 11 }, (_, index) => DEFAULT_YEAR - index)

const EMPTY_COLLECTION: DroughtFeatureCollection = {
  type: 'FeatureCollection',
  features: [],
}

const DROUGHT_TIMELINE_WINDOW_OPTIONS = [
  { value: 1, label: '1 wk' },
  { value: 2, label: '2 wk' },
  { value: 4, label: '4 wk' },
  { value: -1, label: 'Cumul.' },
]

/**
 * A source date at local noon. A plain date parses as UTC midnight, which is the
 * day before west of Greenwich, and the column shows local dates but exports UTC.
 */
function tableDate(value: string | null) {
  return value ? `${value}T12:00:00` : null
}

const BASIN_COLUMNS = [
  textColumn<DroughtFeature>('basin', 'Basin', (feature) => feature.properties.basinName, { width: 260 }),
  numberColumn<DroughtFeature>('level', 'Level', (feature) => feature.properties.droughtLevel, {
    format: String,
    width: 90,
  }),
  textColumn<DroughtFeature>('reported', 'Reported as', (feature) => {
    const raw = feature.properties.droughtLevelRaw
    return raw == null ? '' : String(raw)
  }),
  dateColumn<DroughtFeature>('start', 'Start', (feature) => tableDate(feature.properties.startDate)),
  dateColumn<DroughtFeature>('end', 'End', (feature) => tableDate(feature.properties.endDate)),
  textColumn<DroughtFeature>('sourceBasin', 'Source basin', (feature) => feature.properties.sourceBasinName, {
    defaultHidden: true,
  }),
]

function dateFromIso(value: string | null) {
  if (!value) return null
  const date = new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime()) ? null : date
}

function startOfWeekKey(date: Date) {
  const week = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  week.setDate(week.getDate() - week.getDay())
  return week.toISOString().slice(0, 10)
}

function getTimelineWindow(dateRange: { start: Date; end: Date }, currentDate: Date, windowSize: number) {
  const start = windowSize === -1 ? new Date(dateRange.start) : new Date(currentDate)
  const end = new Date(currentDate)
  if (windowSize !== -1) {
    end.setDate(end.getDate() + windowSize * 7 - 1)
  }
  end.setHours(23, 59, 59, 999)
  return {
    startMs: start.getTime(),
    endMs: Math.min(end.getTime(), dateRange.end.getTime()),
  }
}

interface DroughtSectionProps {
  yearParam?: string
}

export function DroughtSection({ yearParam = 'year' }: DroughtSectionProps) {
  const [searchParams, setSearchParams] = useSearchParams()
  const isMobileViewport = useIsMobile()
  const initialYear = Number(searchParams.get(yearParam)) || DEFAULT_YEAR
  const [selectedYear, setSelectedYear] = useState(initialYear)
  const {
    timelineEnabled,
    setTimelineEnabled,
    timelineDate,
    setTimelineDate,
    timelineWindowSize,
    setTimelineWindowSize,
  } = useTimelineState(1)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const {
    manifest,
    collection,
    timeseries,
    records: annualRecords,
    yearInfo,
    loading,
    error,
  } = useDroughtData(selectedYear)
  const range = useMemo(() => droughtRange(searchParams), [searchParams])
  const period = range ? droughtRangeLabel(range) : String(selectedYear)
  const records = useMemo(() => {
    if (!range || !timeseries) return annualRecords
    const { startMs, endMs } = reportWindow(range)
    return timeseries.records.filter((r) => recordOverlapsWindow(r, startMs, endMs))
  }, [range, timeseries, annualRecords])
  const setRange = useCallback(
    (dates?: Range) => {
      setTimelineEnabled(false)
      setTimelineDate(null)
      setSearchParams(
        (current) => {
          const params = new URLSearchParams(current)
          writeDroughtRange(params, dates)
          return params
        },
        { replace: true },
      )
    },
    [setTimelineDate, setTimelineEnabled, setSearchParams],
  )

  const availableYears = useMemo(() => {
    const years = manifest?.years.map((item) => item.year).sort((a, b) => b - a)
    return years?.length ? years : FALLBACK_YEARS
  }, [manifest])

  const dateRange = useMemo(() => {
    const start = dateFromIso(yearInfo?.startDate ?? null) ?? new Date(selectedYear, 0, 1)
    const end = dateFromIso(yearInfo?.endDate ?? null) ?? new Date(selectedYear, 11, 31)
    return { start, end }
  }, [selectedYear, yearInfo])

  // The scrub follows the end of the selected year's range until the user
  // picks a date; switching years clears the override in handleYearChange.
  const effectiveTimelineDate = timelineDate ?? dateRange.end

  useEffect(() => {
    const params = new URLSearchParams(searchParams)
    params.set(yearParam, String(selectedYear))
    if (params.toString() !== searchParams.toString()) {
      setSearchParams(params, { replace: true })
    }
  }, [searchParams, selectedYear, setSearchParams, yearParam])

  const bucketCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const record of records) {
      const startDate = dateFromIso(record.startDate)
      if (!startDate) continue
      const key = startOfWeekKey(startDate)
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return counts
  }, [records])

  const activeCollection = useMemo<DroughtFeatureCollection>(() => {
    if (!collection) return EMPTY_COLLECTION
    const recordsByBasin = new Map<string, DroughtTimeSeriesRecord[]>()
    const window =
      timelineEnabled && effectiveTimelineDate
        ? getTimelineWindow(dateRange, effectiveTimelineDate, timelineWindowSize)
        : null
    const candidateRecords =
      !timelineEnabled || !effectiveTimelineDate
        ? records
        : records.filter((record) => window && recordOverlapsWindow(record, window.startMs, window.endMs))

    for (const record of candidateRecords) {
      const basinRecords = recordsByBasin.get(record.basinId) ?? []
      basinRecords.push(record)
      recordsByBasin.set(record.basinId, basinRecords)
    }

    return {
      ...collection,
      features: collection.features.map((feature) => {
        const basinId = String(feature.properties.basinId ?? feature.id)
        const record = selectBasinReport(
          recordsByBasin.get(basinId) ?? [],
          (r) => r.droughtLevel,
          (r) => r.endDateMs ?? 0,
        )
        return {
          ...feature,
          properties: {
            ...feature.properties,
            droughtLevel: record?.droughtLevel ?? null,
            droughtLevelRaw: record?.droughtLevelRaw ?? null,
            droughtColor: record?.droughtColor ?? droughtPaint.noReportColor,
            startDate: record?.startDate ?? null,
            endDate: record?.endDate ?? null,
            startDateMs: record?.startDateMs ?? null,
            endDateMs: record?.endDateMs ?? null,
            activeRecordId: record?.id ?? null,
            sourceBasinName: record?.sourceBasinName ?? null,
          },
        }
      }),
    }
  }, [collection, dateRange, records, effectiveTimelineDate, timelineEnabled, timelineWindowSize])

  const filledBasinCount = useMemo(
    () => activeCollection.features.filter((feature) => feature.properties.activeRecordId).length,
    [activeCollection.features],
  )

  const selectedFeature = useMemo(() => {
    if (!selectedId) return null
    return activeCollection.features.find((feature) => String(feature.id) === selectedId) ?? null
  }, [activeCollection.features, selectedId])

  // Walking a province's worth of basin outlines on every map move is not free,
  // and the outlines stay the same across years.
  const basinBounds = useMemo(
    () => new Map((collection?.features ?? []).map((feature) => [String(feature.id), featuresBounds([feature])])),
    [collection],
  )
  const tableSources = useMemo(
    () => [
      defineTableSource<DroughtFeature>({
        id: 'drought-basins',
        label: `Basins, ${period}`,
        color: '#e4aa28',
        shape: 'fill',
        rows: activeCollection.features,
        columns: BASIN_COLUMNS,
        getRowId: (feature) => String(feature.id),
        getRowCenter: featureCenter,
        getRowBounds: (feature) => basinBounds.get(String(feature.id)) ?? null,
        flyZoom: 6.5,
        status: error ? 'error' : loading ? 'loading' : 'ready',
        emptyMessage: error ?? undefined,
      }),
    ],
    [activeCollection.features, basinBounds, error, loading, period],
  )
  const table = useMapTable({
    sources: tableSources,
    selectedRowId: selectedId,
    onSelectRow: (feature: DroughtFeature) => setSelectedId(String(feature.id)),
  })

  const handleYearChange = useCallback(
    (year: number) => {
      if (range) setRange()
      setSelectedYear(year)
      setTimelineDate(null)
      setSelectedId(null)
    },
    [setTimelineDate, range, setRange],
  )

  return (
    <MapSectionLayout
      table={table}
      mobilePeekTitle={`Drought Levels · ${period}`}
      mobilePeekSubtitle={`${formatNumber(filledBasinCount)} filled basins`}
      sidebar={
        <DroughtSidebar
          className={MAP_SIDEBAR_CLASS}
          manifest={manifest}
          selectedYear={selectedYear}
          range={range}
          setRange={setRange}
          availableYears={availableYears}
          visibleCount={filledBasinCount}
          totalCount={records.length}
          loading={loading}
          error={error}
          selectedFeature={selectedFeature}
          showSelectedFeature={!isMobileViewport}
          timelineEnabled={timelineEnabled}
          onYearChange={handleYearChange}
          onClearSelection={() => setSelectedId(null)}
          onToggleTimeline={() => {
            if (range) setRange()
            setTimelineEnabled((current) => !current)
          }}
        />
      }
    >
      <div className="relative h-full">
        <DroughtMap
          data={activeCollection}
          selectedId={selectedId}
          onFeatureClick={(id) => setSelectedId((current) => (current === id ? null : id))}
          loading={loading}
          table={table}
        />

        {/* The open timeline reads out the date itself. */}
        {!timelineEnabled && (
          <div className="absolute right-14 top-16 z-10 rounded-md border border-border bg-background/95 px-2 py-1.5 text-xs shadow-lg backdrop-blur sm:right-16 sm:rounded-lg sm:px-3 sm:py-2 sm:text-xs md:right-16 md:top-4">
            <div className="font-semibold leading-tight text-foreground">{period}</div>
            <div className="leading-tight text-muted-foreground">
              {range ? 'Highest reported level' : formatDate(effectiveTimelineDate, { fallback: '' })}
            </div>
          </div>
        )}

        {isMobileViewport && selectedFeature && (
          <MobileDroughtFeatureCard feature={selectedFeature} onClose={() => setSelectedId(null)} />
        )}

        {timelineEnabled && effectiveTimelineDate && (
          <Timeline
            startDate={dateRange.start}
            endDate={dateRange.end}
            currentDate={effectiveTimelineDate}
            onDateChange={setTimelineDate}
            onClose={() => setTimelineEnabled(false)}
            bucketCounts={bucketCounts}
            statsLabel={`${formatNumber(filledBasinCount)} filled basins`}
            granularity="week"
            windowMode={{
              size: timelineWindowSize,
              onSizeChange: setTimelineWindowSize,
              options: DROUGHT_TIMELINE_WINDOW_OPTIONS,
            }}
          />
        )}

        <DroughtLegend />
      </div>
    </MapSectionLayout>
  )
}

function MobileDroughtFeatureCard({ feature, onClose }: { feature: DroughtFeature; onClose: () => void }) {
  return (
    <MobileFeatureCard
      title={feature.properties.basinName || 'Drought basin'}
      subtitle="Selected Basin"
      cardKey={String(feature.id)}
      onClose={onClose}
    >
      <div className="rounded-md border border-border bg-background p-3">
        <DroughtBasinDetails feature={feature} />
      </div>
    </MobileFeatureCard>
  )
}
