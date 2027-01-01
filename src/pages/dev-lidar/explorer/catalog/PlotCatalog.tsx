import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, Box, MapPin, LocateFixed } from 'lucide-react'
import { formatDate, formatLength, formatNumber } from '@pgmaps/geo-toolkit/format'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { SearchInput } from '@/components/ui/map-panels'
import { ListHeader, ListState, ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import forestUrl from '../../forestry.generated.json?url'
import { useInventoryData } from '../../inventory/useInventoryData'
import { NAZKO, type Cloud } from '../cloud'
import type { LocalSurvey } from '../surveyFile'
import { SiteMap, SurfaceCells } from '../overview/location/SiteMap'
import { sampledSurface, type Surface } from '../overview/location/site'
import { isRevelstoke, REVELSTOKE } from '../overview/related/surveys'
import { ACTION, Interval, SELECT } from '../DisplayControls'
import {
  canopyCells,
  catalogPlots,
  inView,
  matchesPlot,
  MODEL_NAMES,
  sortPlots,
  SURVEYS,
  type Bounds,
  type CatalogPlot,
  type MapCell,
  type PlotOrder,
  type PlotRanges,
  type Survey,
  type XY,
} from './catalogData'
import { PlotThumbnail, SurveyMap } from './SurveyMap'

const PlotPreview3D = lazy(() => import('./PlotPreview3D').then((m) => ({ default: m.PlotPreview3D })))

interface Props {
  cloud: Cloud
  survey?: LocalSurvey
  plots: readonly string[]
  select: (id: string) => void
}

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
  const byCount = min < max
  const byDate = dates.length > 1
  if (!byDate && !byCount) return null
  const active = ranges.from || ranges.through || ranges.points
  return (
    <details className="text-xs">
      <summary className="cursor-pointer py-1 font-medium">
        {byDate ? (byCount ? 'Date and point count' : 'Survey date') : 'Source point count'}
        {active && <span className="text-teal-700 dark:text-teal-300"> · active</span>}
      </summary>
      <div className="space-y-2 pt-1">
        {byDate && (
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
        )}
        {byCount && (
          <Interval
            label="Source points"
            domain={[min, max]}
            value={ranges.points ?? null}
            onChange={(points) => change({ ...ranges, points })}
            step={1}
            showTrack={!byDate}
          />
        )}
      </div>
    </details>
  )
}

// Load one local aggregate layer. Browsing the catalogue never decodes the other point clouds.
function useCanopy(source?: string) {
  const [loaded, setLoaded] = useState<{ source: string; cells: MapCell[] } | null>(null)
  useEffect(() => {
    if (!source) return
    const abort = new AbortController()
    fetch(forestUrl, { signal: abort.signal })
      .then(async (response) => {
        if (!response.ok) throw Error('Canopy grid unavailable')
        return canopyCells(await response.json(), source)
      })
      .then((cells) => {
        if (!abort.signal.aborted) setLoaded({ source, cells })
      })
      .catch(() => {
        if (!abort.signal.aborted) setLoaded({ source, cells: [] })
      })
    return () => abort.abort()
  }, [source])
  return loaded && loaded.source === source ? loaded.cells : []
}

function FlightThumbnail({ plot, surface }: { plot: CatalogPlot; surface: Surface }) {
  return (
    <svg
      className="size-12 rounded-md bg-[#0b1821]"
      role="img"
      aria-label={surface ? 'Sample height overview' : 'Revelstoke survey ' + plot.id}
      viewBox="0 0 96 96"
    >
      {surface ? (
        <g transform="translate(0 96) scale(1 -1)">
          <SurfaceCells surface={surface} />
        </g>
      ) : (
        <>
          <path d="M8 24h80M8 48h80M8 72h80M24 8v80M48 8v80M72 8v80" stroke="#285066" />
          <text x="48" y="56" fill="#a5f3de" fontSize="24" fontWeight="600" textAnchor="middle">
            {plot.id}
          </text>
        </>
      )}
    </svg>
  )
}

function Details({ plot, cloud, survey: assets, select }: Omit<Props, 'plots'> & { plot: CatalogPlot }) {
  const [preview, setPreview] = useState(false)
  const survey = SURVEYS[plot.survey]
  const nazko = plot.id === NAZKO
  const date = formatDate(survey.date, { timeZone: 'UTC' })
  return (
    <div className="flex shrink-0 flex-wrap items-start justify-between gap-2 border-t px-3 py-2 md:p-4">
      <div className="min-w-0 flex-1 space-y-0.5 md:space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h3 className="font-semibold">{plot.label}</h3>
          <span className="hidden text-xs text-muted-foreground md:inline">
            {plot.site ? 'Approx. ' : ''}
            {survey.size} × {survey.size} m · {date}
          </span>
        </div>
        {plot.site ? (
          <div className="space-y-1 text-xs text-muted-foreground">
            <p>
              <span className="md:hidden">{date} · </span>
              {formatNumber(plot.sourceCount)} source returns
              <span className="hidden md:inline">
                {plot.count !== null ? ' · ' + formatNumber(plot.count) + ' sampled' : ''} · Normalized height
              </span>
            </p>
            <p>
              {plot.models.length > 0 && (
                <span className="hidden md:inline">{plot.models.join(' + ').toUpperCase()} viewer predictions · </span>
              )}
              Same stand · Alignment between flights unverified.
            </p>
            {plot.id === '3793' && (
              <p className="hidden md:block">GPS times indicate 10 May 2025. DataCite lists 8 May.</p>
            )}
          </div>
        ) : (
          <>
            <p className="text-xs md:hidden">
              {survey.size} m · {date} · {formatNumber(plot.count)} points
            </p>
            <p className="hidden text-xs md:block">
              {plot.count == null
                ? 'Point count unavailable'
                : nazko
                  ? formatNumber(plot.count) +
                    ' of ' +
                    formatNumber(plot.sourceCount) +
                    ' returns · Sample with RGB, intensity and 25 tiles'
                  : formatNumber(plot.count) + ' returns · Original points with elevation'}
            </p>
            <p className="text-xs text-muted-foreground md:hidden">
              {nazko ? 'RGB · Intensity · 25 tiles' : plot.models.length + ' point models · Elevation'}
            </p>
            <p className="hidden text-xs text-muted-foreground md:block">
              {plot.models.map((key) => MODEL_NAMES[key] ?? key).join(' · ')}
            </p>
          </>
        )}
        <p className="hidden text-[11px] text-muted-foreground md:block">
          {survey.source}{' '}
          {plot.centre && ' · ' + plot.centre[1].toFixed(5) + '° N, ' + (-plot.centre[0]).toFixed(5) + '° W'}
        </p>
      </div>
      <div className="relative flex shrink-0 flex-col gap-1.5 xl:flex-row">
        <Button
          variant="outline"
          size="field"
          touchSize="default"
          className={ACTION}
          aria-label={'Preview 3D · ' + plot.label}
          aria-haspopup="dialog"
          onClick={() => setPreview(true)}
        >
          <Box /> Preview 3D
        </Button>
        <Button
          size="field"
          touchSize="default"
          className={ACTION + ' bg-teal-700 text-white hover:bg-teal-800'}
          aria-label={'Open ' + plot.label + ' in Points'}
          onClick={() => select(plot.id)}
        >
          Open Points <ArrowUpRight />
        </Button>
        {preview && (
          <Suspense
            fallback={
              <span role="status" className="absolute left-0 top-0 rounded-md bg-background p-2 text-xs">
                Loading preview…
              </span>
            }
          >
            <PlotPreview3D
              plot={plot}
              cloud={cloud}
              survey={assets}
              onClose={() => setPreview(false)}
              onOpen={() => {
                setPreview(false)
                select(plot.id)
              }}
            />
          </Suspense>
        )}
      </div>
    </div>
  )
}

export function PlotCatalog({ cloud, plots: ids, select, survey: assets }: Props) {
  const { data, error, retry } = useInventoryData(/^\d+-\d+$/.test(cloud.id) && !cloud.local ? cloud.source : undefined)
  const background = useCanopy(data?.source_sha256)
  const plots = useMemo(() => catalogPlots(ids, cloud, data), [ids, cloud, data])
  const surface = useMemo(() => (isRevelstoke(cloud.id) ? sampledSurface(cloud) : null), [cloud])
  const tiles = useMemo(
    () =>
      cloud.id === NAZKO
        ? (cloud.tiles?.map(({ fm }) => ({ x: fm.tile_xmin, y: fm.tile_ymin, value: fm.zq90 })) ?? [])
        : [],
    [cloud],
  )
  const [query, setQuery] = useState('')
  const [model, setModel] = useState('')
  const [ranges, setRanges] = useState<PlotRanges>({})
  const [order, setOrder] = useState<PlotOrder>('distance')
  const [focus, setFocus] = useState(cloud.id)
  const [hover, highlight] = useState<string | null>(null)
  const [extentOnly, setExtentOnly] = useState(false)
  const [bounds, setBounds] = useState<Bounds | null>(null)
  const [fit, setFit] = useState(0)
  const [locate, setLocate] = useState<{ id: string; origin: XY } | null>(null)
  const matches = sortPlots(
    plots.filter((p) => matchesPlot(p, query, model, ranges)),
    order,
  )
  const selected = matches.find((p) => p.id === focus) ?? matches[0] ?? plots.find((p) => p.id === cloud.id) ?? plots[0]
  const survey = selected.survey
  const visible = matches.filter((p) => inView(p, survey, selected.site ? null : bounds))
  const results = extentOnly ? visible : matches
  const surveys = (Object.keys(SURVEYS) as Survey[])
    .filter((key) => plots.some((p) => p.survey === key))
    .map((key) => {
      const count = matches.filter((p) => p.survey === key).length
      return { value: key, label: SURVEYS[key].name + ' · ' + count, disabled: !count }
    })
  const showing = results.find((p) => p.id === selected.id) ?? results[0] ?? null
  const choose = (p: CatalogPlot) => {
    setLocate(null)
    if (!inView(p, survey, bounds)) {
      setBounds(null)
      setFit((n) => n + 1)
    }
    setFocus(p.id)
  }
  const reset = () => {
    setLocate(null)
    setExtentOnly(false)
    setModel('')
    setRanges({})
    setQuery('')
    setFocus(cloud.id)
    setFit((n) => n + 1)
  }
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-y-auto md:flex-row">
      <aside
        aria-label="Plot catalogue"
        className="order-2 flex min-h-[190px] flex-1 flex-col overflow-y-auto border-t md:order-1 md:min-h-0 md:w-[310px] md:flex-none md:border-r md:border-t-0 xl:w-[338px]"
      >
        <div className="space-y-2 border-b p-3">
          <h2 className="hidden items-center gap-2 text-sm font-semibold md:flex">
            <MapPin className="size-4 text-teal-600" />
            Available plots
          </h2>
          <SearchInput
            icon
            aria-label="Search plots"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onClear={() => setQuery('')}
            className="h-9 md:text-sm"
            placeholder="Plot, place, date or model"
          />
          <div className="flex gap-2">
            <StyledSelect
              aria-label="Point model"
              className={SELECT + ' flex-1'}
              value={model}
              onChange={(e) => setModel(e.target.value)}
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
              <option value="distance">Nearest first</option>
              <option value="name">Plot name</option>
              <option value="date">Newest survey</option>
              <option value="count">Most source points</option>
            </StyledSelect>
          </div>
          <RangeFilters plots={plots} ranges={ranges} change={setRanges} />
        </div>
        <ListHeader
          count={results.length}
          noun={['plot', 'plots']}
          aside={
            <label className="flex cursor-pointer items-center gap-1.5 text-foreground">
              <input
                type="checkbox"
                className="size-4"
                checked={extentOnly}
                onChange={(e) => setExtentOnly(e.target.checked)}
              />
              In map view ({visible.length})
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
          empty={!results.length}
          onReset={reset}
          emptyLabel={
            matches.length
              ? 'No matching plots in the map view. Zoom out or change survey.'
              : 'No plots match these filters.'
          }
        >
          <div className="divide-y">
            {results.map((p) => (
              <ResultRow
                key={p.id}
                data-plot={p.id}
                selected={p.id === showing?.id}
                accent="teal"
                className={hover === p.id ? 'bg-teal-50 dark:bg-teal-950' : undefined}
                title={isRevelstoke(p.id) ? REVELSTOKE[p.id].stage + ' · ' + p.id : p.label}
                leading={
                  p.site ? (
                    <FlightThumbnail plot={p} surface={p.id === cloud.id ? surface : null} />
                  ) : (
                    <PlotThumbnail plot={p} tiles={tiles} />
                  )
                }
                subtitle={
                  p.site
                    ? formatNumber(p.sourceCount) + ' source points'
                    : (p.count === null ? 'Count unavailable' : formatNumber(p.count) + ' points') +
                      (p.id === NAZKO ? ' · Sample' : '')
                }
                meta={(p.site ? 'Revelstoke' : SURVEYS[p.survey].name) + ' · ' + SURVEYS[p.survey].date}
                trailing={
                  p.id === cloud.id ? (
                    <span className="text-[11px] text-teal-700 dark:text-teal-300">Loaded</span>
                  ) : (
                    <span className="text-xs font-normal text-muted-foreground">
                      {p.companion ? 'Same stand' : formatLength(p.distance)}
                    </span>
                  )
                }
                onMouseEnter={() => highlight(p.id)}
                onMouseLeave={() => highlight(null)}
                onFocus={() => highlight(p.id)}
                onBlur={() => highlight(null)}
                onClick={() => choose(p)}
              />
            ))}
          </div>
        </ListState>
        <p className="mt-auto border-t px-3 py-2 text-[11px] leading-4 text-muted-foreground">
          {plots.some((plot) => plot.id === cloud.id) && 'Distances start at the loaded plot centre. '}
          Core thumbnails show SegmentAnyTree candidate tops at least 5 m high.
        </p>
      </aside>
      <section
        className="order-1 flex h-[56%] min-h-[318px] min-w-0 shrink-0 flex-col md:order-2 md:h-auto md:min-h-0 md:flex-1"
        aria-label="Survey map"
      >
        <div className="flex items-center justify-between gap-1 border-b px-2 py-1.5 md:px-3">
          {plots.some((p) => p.site) ? (
            <StyledSelect
              className={SELECT + ' max-w-[75%]'}
              aria-label="Survey area"
              value={survey}
              onChange={(event) => {
                const first = matches.find((p) => p.survey === event.target.value)
                if (first) choose(first)
              }}
            >
              {surveys.map((s) => (
                <option key={s.value} value={s.value} disabled={s.disabled}>
                  {s.label}
                </option>
              ))}
            </StyledSelect>
          ) : plots.some((p) => p.id === NAZKO) ? (
            <SegmentedControl
              label="Survey area"
              fullWidth={false}
              options={surveys}
              value={survey}
              size="sm"
              onChange={(key) => {
                const first = matches.find((p) => p.survey === key)
                if (first) choose(first)
              }}
            />
          ) : (
            <h3 className="px-1 text-sm font-medium">Prince George</h3>
          )}
          {!selected.site && (
            <Button
              variant="ghost"
              aria-label="Locate selected plot"
              title="Locate selected plot"
              size="field"
              touchSize="default"
              className={ACTION}
              disabled={!showing?.origin}
              onClick={() => {
                if (showing?.origin) {
                  setFocus(showing.id)
                  setLocate({ id: showing.id, origin: [...showing.origin] })
                }
              }}
            >
              <LocateFixed />
              <span className="hidden lg:inline">Locate plot</span>
            </Button>
          )}
        </div>
        {selected.site ? (
          <SiteMap key={selected.id} site={selected.site} surface={selected.id === cloud.id ? surface : null} wide />
        ) : (
          <SurveyMap
            key={survey + fit}
            plots={plots}
            matches={matches}
            selected={showing ?? selected}
            hover={hover}
            highlight={highlight}
            choose={choose}
            locate={locate?.id === selected.id ? locate.origin : null}
            setBounds={setBounds}
            cells={survey === 'pg' ? background : tiles}
          />
        )}
        {!!matches.length && (
          <div className="relative shrink-0">
            {/* Retain the footer height while panning over an empty area. Resizing the map would refit it. */}
            <div className={showing ? undefined : 'invisible'} aria-hidden={!showing}>
              <Details
                key={(showing ?? selected).id}
                plot={showing ?? selected}
                cloud={cloud}
                survey={assets}
                select={select}
              />
            </div>
            {!showing && (
              <div className="absolute inset-0 flex items-center justify-between gap-2 border-t px-3 text-xs">
                No matching plots in view.
                <Button
                  size="field"
                  touchSize="default"
                  className={ACTION}
                  variant="outline"
                  onClick={() => setExtentOnly(false)}
                >
                  Clear map filter
                </Button>
              </div>
            )}
          </div>
        )}
        <p className="hidden shrink-0 border-t bg-muted/20 px-4 py-1.5 text-[11px] text-muted-foreground md:block">
          Dates refer to LiDAR surveys. This offline map uses no aerial imagery.
        </p>
      </section>
    </div>
  )
}
