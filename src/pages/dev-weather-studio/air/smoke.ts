import { useEffect, useMemo, useRef, useState } from 'react'
import type { Map as MapLibre } from 'maplibre-gl'
import { mountScalarRaster } from '../fields/raster'
import { legend, legendColor, paleStart, type FieldLegend } from '../fields/scales'
import { FORECAST_HOURS, VISIBLE_HISTORY } from '../forecast/request'
import { BC_REPLAY_BOUNDS, BC_REPLAY_TIME, type ForecastBounds } from '../forecast/types'
import { usePictureLight } from '@/lib/theme/picture'
import { dateLabel, HOUR } from '../time'
import { CAMS_FIELDS, loadCams, loadCamsReplay, smokeFrame, type SmokeRun, type CamsField } from './cams'
import { CAMS_ATTRIBUTION, CAMS_SOURCE, CAMS_LICENSE, CAMS_DOI } from './camsAttribution'

const SOURCE = 'weather-studio-cams-pm25'
const link = (href: string, title: string) =>
  '<a href="' + href + '" target="_blank" rel="noopener noreferrer">' + title + '</a>'
const credit =
  link(CAMS_DOI, 'Copernicus CAMS global (ECMWF)') +
  ' via ' +
  link(CAMS_SOURCE, 'Open-Meteo') +
  ' · ' +
  link(CAMS_LICENSE, 'CC BY 4.0')

// Keep physical scales fixed when stepping through time. A zero concentration
// gets a visible colour, distinct from transparent missing cells.
function camsScale(field: CamsField, values: number[], colors: string[]) {
  const { title, units, decimals } = CAMS_FIELDS[field]
  return { ...legend(title, units, values, colors), decimals }
}

const scales = {
  pm25: camsScale(
    'pm25',
    [0, 1, 3, 5, 10, 15, 25, 35, 50, 75, 100],
    [
      '#17345c',
      '#204d7c',
      '#167ead',
      '#22a8bb',
      '#66ccc0',
      '#ccdb99',
      '#ffd36a',
      '#fb9450',
      '#ed4f54',
      '#b53b72',
      '#733d9b',
    ],
  ),
  dust: camsScale(
    'dust',
    [0, 1, 3, 5, 10, 25, 50, 100, 200, 500, 1000],
    [
      '#17374e',
      '#34556a',
      '#597584',
      '#899896',
      '#bbc0a1',
      '#f0d085',
      '#feb650',
      '#e7813f',
      '#bd4b2e',
      '#8b2d3e',
      '#531d45',
    ],
  ),
  aod: camsScale(
    'aod',
    [0, 0.025, 0.05, 0.1, 0.2, 0.4, 0.6, 0.8, 1, 1.5, 2],
    [
      '#192e57',
      '#245885',
      '#2882aa',
      '#36abb7',
      '#69cfbd',
      '#c2e59c',
      '#f6da79',
      '#fc9a62',
      '#e65369',
      '#af3f91',
      '#622a88',
    ],
  ),
}
// Clean air is pale on a light map, and still a colour: missing cells stay clear.
const lightScales: Record<CamsField, FieldLegend> = {
  pm25: paleStart(scales.pm25, ['#e3edf5', '#bedaed', '#86c3df', '#4db7c4']),
  dust: paleStart(scales.dust, ['#e6edf0', '#cfdadd', '#bccaca', '#b3bbae']),
  aod: paleStart(scales.aod, ['#e3edf5', '#bedaed', '#86c3df', '#4db7c4']),
}
const REPLAY_LABEL = 'CAMS PM2.5 replay'
const replayScale = { ...scales.pm25, label: REPLAY_LABEL }
const lightReplayScale = { ...lightScales.pm25, label: REPLAY_LABEL }
const allFields: CamsField[] = ['pm25', 'dust', 'aod']
const replayFields: CamsField[] = ['pm25']
const NO_TIMES: number[] = []

interface SmokeOptions {
  hour: number
  map: MapLibre | null
  enabled: boolean
  grid: ForecastBounds | null
  time: number | null
  beforeId?: string
  opacity?: number
  replay?: boolean
  field?: CamsField
}
interface Status {
  state: 'idle' | 'loading' | 'ready' | 'error' | 'empty'
  message: string
  asOf: number | null
  count: number
}

function currentHour() {
  return Math.floor(Date.now() / HOUR) * HOUR
}

/** Share the initial UTC hour with overlays before any CAMS grid has loaded. */
export function useCamsHour() {
  const [hour, setHour] = useState(currentHour)
  useEffect(() => {
    const timer = setTimeout(() => setHour(currentHour()), Math.max(0, hour + HOUR - Date.now()))
    return () => clearTimeout(timer)
  }, [hour])
  return hour
}

/** CAMS works even if the independent weather or GeoMet requests fail.
 * The playback clock only selects a frame from one regional request. */
export function useSmokeForecast({
  hour,
  map,
  enabled,
  grid,
  time,
  beforeId,
  opacity = 0.82,
  replay = false,
  field: choice = 'pm25',
}: SmokeOptions) {
  const field = replay ? 'pm25' : choice
  const { title, label } = CAMS_FIELDS[field]
  const light = usePictureLight()
  const scale = replay ? (light ? lightReplayScale : replayScale) : (light ? lightScales : scales)[field]
  const name = scale.label + (field === 'dust' ? ' · Near surface' : field === 'aod' ? ' · Whole column' : '')
  const at = time ?? (replay ? BC_REPLAY_TIME : hour)
  const outside =
    !replay &&
    (!Number.isFinite(at) || at < hour - (VISIBLE_HISTORY + 0.5) * HOUR || at > hour + (FORECAST_HOURS - 0.5) * HOUR)
  const [revision, setRevision] = useState(0)
  const refreshed = useRef(0)
  const area = replay ? BC_REPLAY_BOUNDS : grid
  const { west, east, north, south } = area ?? {}
  const request = useMemo(() => {
    if (!enabled || west == null || east == null || north == null || south == null) return null
    return { bounds: { west, east, north, south }, revision, replay }
  }, [enabled, west, east, north, south, revision, replay])
  const [result, setResult] = useState<{ request: typeof request; run?: SmokeRun; error?: string }>()
  const current = result?.request === request ? result : undefined
  // Do not start a request for an archive. Keep an already-loaded timeline
  // available when another layer takes the clock past either end of it.
  const skip = outside && !current
  useEffect(() => {
    if (!request || skip) return
    const controller = new AbortController()
    const force = request.revision !== refreshed.current
    refreshed.current = request.revision
    const pending = request.replay
      ? loadCamsReplay(controller.signal, force)
      : loadCams(request.bounds, controller.signal, force)
    pending.then(
      (run) => {
        if (!controller.signal.aborted) setResult({ request, run })
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setResult({
            request,
            error: request.replay
              ? 'The BC CAMS PM2.5 replay is unavailable.'
              : error instanceof Error
                ? error.message
                : 'CAMS unavailable.',
          })
      },
    )
    return () => controller.abort()
  }, [request, skip])
  const run = current?.run
  const available = replay ? replayFields : (run?.available ?? allFields)
  const sample = run ? smokeFrame(run, at, field) : null
  const frame = sample?.drawable ? sample : null
  const status: Status = { state: 'idle', message: '', asOf: null, count: 0 }
  if (enabled) {
    if (!area || (outside && !sample)) {
      status.state = 'empty'
      status.message = outside
        ? 'CAMS has no ' + label + ' data at this time. Choose a current forecast.'
        : 'Choose a forecast area for ' + title + '.'
    } else if (current?.error) {
      status.state = 'error'
      status.message = current.error
    } else if (!run) {
      status.state = 'loading'
      status.message = replay ? 'Reading the BC CAMS replay…' : 'Reading CAMS global ' + label + '…'
    } else if (!available.includes(field)) {
      status.state = 'empty'
      status.message = title + ' is missing from this response. Select another field or refresh.'
    } else if (!frame) {
      status.state = 'empty'
      status.message = replay
        ? 'Time outside the BC CAMS replay.'
        : 'No ' + title + ' coverage for this time. Refresh to retry.'
    } else {
      status.state = 'ready'
      status.asOf = frame.time
      status.count = frame.count
      status.message =
        name + ' · ' + dateLabel(frame.time, 'utc') + (frame.count < frame.values.length ? ' · Partial coverage' : '')
    }
  }

  const layer = useRef<ReturnType<typeof mountScalarRaster> | null>(null)
  useEffect(() => {
    if (!map || !enabled) return
    const raster = mountScalarRaster(map, SOURCE)
    layer.current = raster
    return () => {
      layer.current = null
      raster.dispose()
    }
  }, [map, enabled])
  useEffect(() => {
    layer.current?.update(frame, legendColor(scale), opacity, beforeId, credit + ' · ' + name)
  }, [map, enabled, frame, opacity, beforeId, scale, name])

  return {
    run,
    field,
    available,
    frame,
    status,
    times: run?.times ?? NO_TIMES,
    time: frame?.time ?? null,
    legend: frame && opacity > 0 ? scale : null,
    refresh: () => {
      if (current && !outside) setRevision((v) => v + 1)
    },
    attribution: CAMS_ATTRIBUTION + ' · ' + name + ' · CC BY 4.0' + (replay ? ' · 29 Dec 2026 19 UTC replay' : ''),
    sourceUrl: CAMS_SOURCE,
  }
}
