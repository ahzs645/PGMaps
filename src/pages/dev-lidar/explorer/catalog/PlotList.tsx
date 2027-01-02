import { useEffect, useRef } from 'react'
import { FileBox } from 'lucide-react'
import { formatLength, formatNumber } from '@pgmaps/geo-toolkit/format'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { SearchInput } from '@/components/ui/map-panels'
import { ListHeader, ListState, ResultRow } from '@/components/ui/result-list'
import { NAZKO, type Cloud } from '../cloud'
import { Interval, SELECT } from '../DisplayControls'
import type { Surface } from '../overview/location/site'
import { isRevelstoke, REVELSTOKE } from '../overview/related/surveys'
import {
  MODEL_NAMES,
  SURVEYS,
  type CatalogPlot,
  type MapCell,
  type PlotOrder,
  type PlotRanges,
  type Survey,
} from './catalogData'
import { PlotThumbnail } from './PlotThumbnail'

export interface PlotFilters {
  query: string
  survey: Survey | ''
  model: string
  ranges: PlotRanges
  inMap: boolean
}
export const NO_PLOT_FILTERS: PlotFilters = { query: '', survey: '', model: '', ranges: {}, inMap: false }

function RangeFilters({
  plots,
  ranges,
  change,
}: {
  plots: CatalogPlot[]
  ranges: PlotRanges
  change: (ranges: PlotRanges) => void
}) {
  const dates = [...new Set(plots.map((p) => SURVEYS[p.survey].date))].sort()
  const counts = plots.flatMap((p) => (p.sourceCount === null ? [] : [p.sourceCount]))
  const min = Math.min(...counts)
  const max = Math.max(...counts)
  const active = ranges.from || ranges.through || ranges.points
  return (
    <details className="text-xs">
      <summary className="cursor-pointer py-1 font-medium">
        Date and point count
        {active && <span className="text-teal-700 dark:text-teal-300"> · active</span>}
      </summary>
      <div className="space-y-2 pt-1">
        <div className="grid grid-cols-2 gap-2">
          {(['from', 'through'] as const).map((key) => (
            <label key={key} className="grid min-w-0 gap-1 text-[11px] text-muted-foreground">
              {key === 'from' ? 'Survey from' : 'Survey through'}
              <StyledSelect
                className={SELECT}
                aria-label={key === 'from' ? 'Survey from' : 'Survey through'}
                value={ranges[key] ?? ''}
                onChange={(e) => change({ ...ranges, [key]: e.target.value })}
              >
                <option value="">Any date</option>
                {dates.map((date) => (
                  <option
                    key={date}
                    value={date}
                    disabled={
                      key === 'from' ? !!ranges.through && date > ranges.through : !!ranges.from && date < ranges.from
                    }
                  >
                    {date}
                  </option>
                ))}
              </StyledSelect>
            </label>
          ))}
        </div>
        {min < max && (
          <Interval
            label="Source points"
            domain={[min, max]}
            value={ranges.points ?? null}
            onChange={(points) => change({ ...ranges, points })}
            step={1}
            showTrack={false}
          />
        )}
      </div>
    </details>
  )
}

interface Props {
  plots: CatalogPlot[]
  results: CatalogPlot[]
  cloud: Cloud
  /** The opened file's row, when the filters keep it. */
  local: boolean
  filters: PlotFilters
  change: (next: Partial<PlotFilters>) => void
  order: PlotOrder
  setOrder: (order: PlotOrder) => void
  selected: string | null
  hover: string | null
  onHover: (id: string | null) => void
  onSelect: (id: string) => void
  needsFile: (id: string) => boolean
  tiles: MapCell[]
  surface: Surface
  error: boolean
  retry: () => void
}

export function PlotList({
  plots,
  results,
  cloud,
  local,
  filters,
  change,
  order,
  setOrder,
  selected,
  hover,
  onHover,
  onSelect,
  needsFile,
  tiles,
  surface,
  error,
  retry,
}: Props) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (selected) list.current?.querySelector(`[data-plot="${selected}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [selected])
  const measured = plots.some((p) => p.distance !== null)
  const hovering = (id: string) => ({
    onMouseEnter: () => onHover(id),
    onMouseLeave: () => onHover(null),
    onFocus: () => onHover(id),
    onBlur: () => onHover(null),
  })
  const count = results.length + (local ? 1 : 0)
  return (
    <div ref={list} className="flex h-full min-h-0 flex-col overflow-y-auto">
      <div className="space-y-2 border-b p-3">
        <SearchInput
          icon
          aria-label="Search plots"
          value={filters.query}
          onChange={(e) => change({ query: e.target.value })}
          onClear={() => change({ query: '' })}
          className="h-9 md:text-sm"
          placeholder="Plot, place, date or model"
        />
        <StyledSelect
          aria-label="Survey"
          className={SELECT + ' w-full'}
          value={filters.survey}
          onChange={(e) => change({ survey: e.target.value as Survey | '' })}
        >
          <option value="">All surveys</option>
          {(Object.keys(SURVEYS) as Survey[]).map((key) => (
            <option key={key} value={key}>
              {SURVEYS[key].name + ' · ' + plots.filter((p) => p.survey === key).length}
            </option>
          ))}
        </StyledSelect>
        <div className="flex gap-2">
          <StyledSelect
            aria-label="Point model"
            className={SELECT + ' flex-1'}
            value={filters.model}
            onChange={(e) => change({ model: e.target.value })}
          >
            <option value="">All models</option>
            {Object.entries(MODEL_NAMES)
              .filter(([id]) => plots.some((p) => p.models.includes(id)))
              .map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
          </StyledSelect>
          <StyledSelect
            aria-label="Sort plots"
            value={order}
            className={SELECT + ' flex-1'}
            onChange={(e) => setOrder(e.target.value as PlotOrder)}
          >
            {measured && <option value="distance">Nearest first</option>}
            <option value="name">Plot name</option>
            <option value="date">Newest survey</option>
            <option value="count">Most source points</option>
          </StyledSelect>
        </div>
        <RangeFilters plots={plots} ranges={filters.ranges} change={(ranges) => change({ ranges })} />
      </div>
      <ListHeader
        count={count}
        noun={['plot', 'plots']}
        aside={
          <label className="flex cursor-pointer items-center gap-1.5 text-foreground">
            <input
              type="checkbox"
              className="size-4"
              checked={filters.inMap}
              onChange={(e) => change({ inMap: e.target.checked })}
            />
            In map view
          </label>
        }
      />
      {error && (
        <div role="status" className="border-b p-3 text-xs">
          Some footprints are unavailable.
          <Button size="sm" variant="link" onClick={retry}>
            Retry
          </Button>
        </div>
      )}
      <ListState
        empty={!count}
        onReset={() => change(NO_PLOT_FILTERS)}
        emptyLabel={filters.inMap ? 'No matching plots in the map view.' : 'No plots match these filters.'}
      >
        <div className="divide-y">
          {local && (
            <ResultRow
              data-plot="local"
              selected={selected === 'local'}
              accent="teal"
              title={cloud.label}
              leading={
                <span className="flex size-12 items-center justify-center rounded-md bg-muted">
                  <FileBox aria-hidden className="size-5" />
                </span>
              }
              subtitle={formatNumber(cloud.sourceCount) + ' source points'}
              meta="Local file · not on the map"
              trailing={<span className="text-[11px] text-teal-700 dark:text-teal-300">Current</span>}
              onClick={() => onSelect('local')}
            />
          )}
          {results.map((p) => (
            <ResultRow
              key={p.id}
              data-plot={p.id}
              selected={p.id === selected}
              accent="teal"
              className={hover === p.id ? 'bg-teal-50 dark:bg-teal-950' : undefined}
              title={isRevelstoke(p.id) ? REVELSTOKE[p.id].stage + ' · ' + p.id : p.label}
              leading={<PlotThumbnail plot={p} tiles={tiles} surface={p.id === cloud.id ? surface : null} />}
              subtitle={
                p.sourceCount === null
                  ? 'Count unavailable'
                  : formatNumber(p.sourceCount) + (p.site || p.id === NAZKO ? ' source points' : ' points')
              }
              meta={
                <>
                  {(p.site ? 'Revelstoke' : SURVEYS[p.survey].name) + ' · ' + SURVEYS[p.survey].date}
                  {needsFile(p.id) && <span className="block text-warning">Needs a local file to open</span>}
                </>
              }
              trailing={
                p.id === cloud.id && !cloud.local ? (
                  <span className="text-[11px] text-teal-700 dark:text-teal-300">Current</span>
                ) : p.distance !== null || p.companion ? (
                  <span className="text-xs font-normal text-muted-foreground">
                    {p.companion ? 'Same stand' : formatLength(p.distance)}
                  </span>
                ) : undefined
              }
              {...hovering(p.id)}
              onClick={() => onSelect(p.id)}
            />
          ))}
        </div>
      </ListState>
      <p className="mt-auto border-t px-3 py-2 text-[11px] leading-4 text-muted-foreground">
        {measured && 'Distances start at the current plot’s centre. '}
        Core thumbnails show SegmentAnyTree candidate tops at least 5 m high. Dates are LiDAR survey dates, not imagery
        dates.
      </p>
    </div>
  )
}
