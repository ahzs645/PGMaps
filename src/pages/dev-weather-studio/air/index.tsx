import { lazy, memo, Suspense, useEffect, useMemo, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { LocateFixed, RefreshCw } from 'lucide-react'
import { SelectField } from '@/components/ui/form-field'
import { CollapsibleSection, InlineAlert, MapSteppedLegend } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { AQHI_LEVELS } from '@/maps/aqmap/lib/aqhiScale'
import { AqhiSection } from './AqhiSection'
import { useStationLayer } from './layer'
import { stationPm25, type SmokeRun } from './cams'
import { StationMeasurements } from './StationCard'
import {
  hasPair,
  isStale,
  loadStations,
  MAX_AGE,
  STATION_CSV,
  utc,
  type AirStation,
  type StationFeed,
} from './stations'

const History = lazy(() => import('./History'))

const StationHistory = memo(function StationHistory({ station, smoke }: { station: AirStation; smoke?: SmokeRun }) {
  const [open, setOpen] = useState(false)
  const comparison = stationPm25(smoke, station, station.observed, station.pm25)
  return (
    <>
      {comparison !== null && station.pm25 !== null && (
        <div className="space-y-0.5 text-[11px] leading-4">
          <p className="text-muted-foreground">{utc(station.observed)} · µg/m³</p>
          <p className="flex flex-wrap gap-x-3 tabular-nums">
            <span className="text-[#62dce6]">Observed {station.pm25.toFixed(1)}</span>
            <span className="text-[#ffbd74]">
              CAMS {smoke?.replay ? 'replay' : 'estimate'} {comparison.toFixed(1)}
            </span>
          </p>
          <p className="text-muted-foreground">The regional grid can miss local peaks.</p>
        </div>
      )}
      <CollapsibleSection
        label="PM2.5 history · 24 hours"
        open={open}
        onOpenChange={setOpen}
        className="rounded-md border"
        contentClassName="px-2 pb-2"
      >
        {open && (
          <Suspense fallback={<InlineAlert loading>Loading chart…</InlineAlert>}>
            <History station={station} smoke={smoke} />
          </Suspense>
        )}
      </CollapsibleSection>
    </>
  )
})

interface AirOptions {
  map: MapLibreMap | null
  enabled: boolean
  time: number | null
  smoke?: SmokeRun
}

interface AirStatus {
  state: 'idle' | 'loading' | 'ready' | 'error' | 'stale'
  count: number
  asOf: number | null
  message: string
}

function stationStatus(
  feed: StationFeed | null | undefined,
  enabled: boolean,
  now: number,
  visible: AirStation[],
): AirStatus {
  const empty = { count: 0, asOf: null }
  if (!enabled) return { ...empty, state: 'idle', message: '' }
  if (feed === undefined) return { ...empty, state: 'loading', message: 'Reading BC stations…' }
  if (feed === null)
    return { ...empty, state: 'error', message: 'BC station data and archived readings are unavailable.' }
  const { snapshot } = feed
  const asOf =
    visible === feed.stations || !visible.length ? feed.asOf : Math.max(...visible.map((s) => s.observed ?? 0)) || null
  const stale = isStale(asOf, now)
  const label = snapshot ? 'archived' : stale ? 'stale' : 'latest'
  return {
    state: stale || snapshot ? 'stale' : 'ready',
    count: visible.length,
    asOf,
    message: `BC stations · ${label} ${utc(asOf)}${visible.length ? '' : ' · No paired readings'}`,
  }
}

/** Source-timed observations stay fixed even when the model clock is scrubbed. */
export function useAirStations({ map, enabled, time, smoke }: AirOptions) {
  const [revision, setRevision] = useState(0)
  const request = useMemo(() => ({ enabled, revision }), [enabled, revision])
  const [result, setResult] = useState<{ request: typeof request; feed: StationFeed | null }>()
  const [now, setNow] = useState(Date.now)
  const [filter, setFilter] = useState<'all' | 'paired'>('all')
  const refresh = () => setRevision((value) => value + 1)

  useEffect(() => {
    if (!request.enabled) return
    const controller = new AbortController()
    const update = (feed: StationFeed | null) => {
      if (controller.signal.aborted) return
      setNow(Date.now())
      setResult({ request, feed })
    }
    loadStations(controller.signal).then(update, () => update(null))
    return () => controller.abort()
  }, [request])

  const feed = result?.request === request ? result.feed : undefined
  // Only change the markers as individual observations cross freshness boundaries.
  useEffect(() => {
    if (!feed || feed.snapshot) return
    const deadlines = feed.stations.flatMap((s) => (s.observed === null ? [] : [s.observed, s.observed + MAX_AGE + 1]))
    const next = Math.min(...deadlines.filter((t) => t > now))
    if (!Number.isFinite(next)) return
    const timer = setTimeout(() => setNow(Date.now()), Math.min(2_000_000_000, Math.max(1, next - Date.now())))
    return () => clearTimeout(timer)
  }, [feed, now])

  const paired = useMemo(() => feed?.stations.filter(hasPair) ?? [], [feed])
  const stations = filter === 'paired' ? paired : (feed?.stations ?? [])
  const status = stationStatus(feed, enabled, now, stations)
  const { current, inspect } = useStationLayer(map, stations, !!feed?.snapshot, now)
  const hasStale = stations.some((s) => isStale(s.observed, now))

  const controls = enabled && (
    <div className="space-y-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <ExternalLink href={STATION_CSV}>BC station CSV</ExternalLink>
        <TextButton
          disabled={!map}
          onClick={() =>
            map?.fitBounds(
              [
                [-139.2, 48.2],
                [-114, 60],
              ],
              { padding: 30, duration: 500 },
            )
          }
        >
          <LocateFixed size={13} /> View BC
        </TextButton>
        <TextButton onClick={refresh} disabled={status.state === 'loading'}>
          <RefreshCw size={12} /> Refresh
        </TextButton>
      </div>
      {status.state === 'ready' ? (
        <p className="text-muted-foreground">{status.message}</p>
      ) : (
        <InlineAlert
          loading={status.state === 'loading'}
          tone={status.state === 'error' ? 'error' : status.state === 'stale' ? 'warning' : 'info'}
        >
          {feed?.snapshot && 'The provincial feed failed. Showing the PGMaps snapshot. '}
          {status.message}
        </InlineAlert>
      )}
      {feed && (
        <>
          <SegmentedControl
            size="sm"
            label="BC station readings"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: `All · ${feed.stations.length}` },
              { value: 'paired', label: `PM2.5 + wind · ${paired.length}` },
            ]}
          />
          <SelectField
            label="Inspect a BC air station"
            className="ws-select"
            hideLabel
            value={current?.id ?? ''}
            onChange={(event) => inspect(event.target.value)}
            disabled={!map || !stations.length}
          >
            <option value="">{stations.length ? 'Inspect a station…' : 'No stations with both readings'}</option>
            {stations.map((station) => (
              <option key={station.id} value={station.id}>
                {station.name}
              </option>
            ))}
          </SelectField>
          {current && (
            <div className="space-y-2 rounded-md border p-2 min-[840px]:hidden">
              <p
                className={feed.snapshot || isStale(current.observed, now) ? 'text-amber-300' : 'text-muted-foreground'}
              >
                {feed.snapshot ? 'Archived' : isStale(current.observed, now) ? 'Stale' : 'Observed'} ·{' '}
                {utc(current.observed)}
              </p>
              <StationMeasurements station={current} />
            </div>
          )}
          {current && !feed.snapshot && <StationHistory station={current} key={current.id} smoke={smoke} />}
          <div className="space-y-1">
            <p className="font-medium">Station PM2.5 · 1 h · µg/m³</p>
            <MapSteppedLegend
              bands={AQHI_LEVELS}
              labels={AQHI_LEVELS.map((band) => (band.id === '+' ? '100+' : band.min))}
            />
          </div>
          <p className="text-[11px] leading-4 text-muted-foreground">
            Arrows point downwind. Grey dots lack PM2.5.
            {time !== null && ' Observations stay fixed during playback.'}
            {feed.snapshot
              ? ' Amber rings mark archived stations.'
              : hasStale && ' Amber rings mark readings over 3 h old or with uncertain times.'}
          </p>
        </>
      )}
      <AqhiSection station={feed?.snapshot ? undefined : current} />
    </div>
  )

  return { controls, status, refresh }
}
