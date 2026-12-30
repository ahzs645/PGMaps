import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Map as MapLibre } from 'maplibre-gl'
import { featureCollectionBounds } from '@/lib/geo'
import { HAZARDS, type HazardId, type HazardOptions, type HazardStatuses } from './catalog'
import { cyclones } from './cyclones'
import { earthquakes, isEarthquake, type Earthquake } from './earthquakes'
import { fireDanger } from './fireDanger'
import { fires, hotspots } from './fires'
import { gefsTime, loadGefs, type GefsTracks } from './gefs'
import { fronts } from './fronts'
import { useHazardMap } from './map'
import { milton, miltonAxes } from './milton'
import { HOUR, utc, type HazardFeed } from './records'
import { selectHazards, type Result } from './selection'
import { tropicalBulletin } from './tropicalArchive'
import { tropicalAxes } from './tropicalAxes'
import { DEFAULT_PROFILE, useEarthquakeLayers } from './useEarthquakeLayers'
import { canadianWarnings, MET_LICENSE, norwegianWarnings, usWarnings } from './warnings'

type Loader = (signal: AbortSignal) => Promise<HazardFeed>
const LOADERS: Record<HazardId, [refreshMinutes: number, load: Loader]> = {
  'warnings-ca': [5, canadianWarnings],
  'warnings-us': [5, usWarnings],
  'warnings-no': [0, norwegianWarnings], // User-initiated reads only.
  earthquakes: [5, earthquakes],
  fronts: [30, fronts],
  hurricanes: [15, cyclones],
  'tropical-axes': [30, tropicalAxes],
  hotspots: [15, hotspots],
  wildfires: [30, (signal) => fires(false, signal)],
  'fire-perimeters': [30, (signal) => fires(true, signal)],
  'fire-danger': [0, fireDanger],
}

/** A toggle, refresh or unmount cancels just the affected requests. A slider
 * tick changes only the visibility test, even for large GeoJSON sources. */
function start(id: HazardId, publish: (value: Result) => void) {
  const [minutes, load] = LOADERS[id]
  let controller: AbortController | undefined
  let timer: ReturnType<typeof setTimeout>
  function stop() {
    clearTimeout(timer)
    controller?.abort()
  }
  async function read(reset = false) {
    stop()
    controller = new AbortController()
    const { signal } = controller
    if (reset) publish(undefined)
    try {
      const value = await load(signal)
      if (!signal.aborted) publish(value)
    } catch {
      if (!signal.aborted) publish('error')
    }
    if (!signal.aborted && minutes > 0) timer = setTimeout(read, minutes * 60_000)
  }
  timer = setTimeout(() => read(true), 0)
  return {
    stop,
    disable() {
      stop()
      // Do not redisplay a previous response, even briefly, on reactivation.
      publish(undefined)
    },
    refresh: () => read(true),
  }
}

export interface StormControls {
  follow: boolean
  waveMotion: boolean
  setWaveMotion: (enabled: boolean) => void
  convergence: boolean
  setConvergence: (enabled: boolean) => void
  ensemble: boolean
  setFollow: (enabled: boolean) => void
  setEnsemble: (enabled: boolean) => void
}

const DEFAULT_STORM_CONTROLS: StormControls = {
  follow: true,
  waveMotion: false,
  setWaveMotion: () => undefined,
  convergence: false,
  setConvergence: () => undefined,
  ensemble: false,
  setFollow: () => undefined,
  setEnsemble: () => undefined,
}

type Props = HazardOptions & {
  map: MapLibre | null
  enabled: readonly HazardId[]
  onSelectEarthquake?: () => void
  stormControls?: Partial<StormControls>
}

function fitRecords(map: MapLibre, records: HazardFeed['records']) {
  const bounds = featureCollectionBounds({
    type: 'FeatureCollection',
    features: records.map(({ geometry }) => ({ type: 'Feature', geometry, properties: null })),
  })
  if (!bounds) return
  const { clientWidth: w, clientHeight: h } = map.getContainer()
  map.fitBounds(bounds, { padding: Math.min(w / 6, h / 6, 88), duration: 450 })
}

/** Keep a replay frame in the viewport without overriding a user's zoom or
 * interrupting a manual pan. Re-evaluate only when the frame changes. */
function useFollowStorm(
  map: MapLibre | null,
  { follow, setFollow }: StormControls,
  storm?: HazardFeed,
  axes?: HazardFeed,
) {
  // Redrawing the GEFS members leaves the advisory centre unchanged.
  const [lng, lat] = storm?.focus ?? []
  useEffect(() => {
    if (!map || lng === undefined || lat === undefined || !follow) return
    const focus: [number, number] = [lng, lat]
    const move = () => {
      const { clientWidth: w, clientHeight: h } = map.getContainer()
      if (!w || !h) return
      const { x, y } = map.project(focus)
      const padX = Math.min(150, w / 4),
        padY = Math.min(130, h / 4)
      const nearEdge = x < padX || x > w - padX || y < padY || y > h - padY
      const underCaption = x < 260 && y < 145
      if (nearEdge || underCaption) map.easeTo({ center: focus, duration: 300 })
    }
    if (map.isMoving()) map.once('moveend', move)
    else move()
    return () => {
      map.off('moveend', move)
    }
  }, [map, lng, lat, follow])
  function fit(includeAxes: boolean) {
    if (!map || !storm) return
    const records = [...storm.records, ...(includeAxes && axes ? axes.records : [])]
    setFollow(false)
    fitRecords(map, records)
  }
  return fit
}

/** The ensemble's tracks (19 KB), fetched the first time they are switched on and kept. Switching the
 * layer off and on again retries a failed read. */
function useGefs(wanted: boolean) {
  const [tracks, setTracks] = useState<GefsTracks>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!wanted || tracks) return
    const controller = new AbortController()
    loadGefs(controller.signal).then(
      (next) => {
        if (!controller.signal.aborted) setTracks(next)
      },
      () => {
        if (!controller.signal.aborted) setFailed(true)
      },
    )
    return () => {
      controller.abort()
      setFailed(false)
    }
  }, [wanted, tracks])
  return { tracks: wanted ? tracks : undefined, failed }
}

export function useHazards({
  map,
  enabled,
  time,
  tornadoOnly,
  minMagnitude,
  quakeHours,
  tropicalReplay,
  replayTime,
  onSelectEarthquake,
  stormControls,
}: Props) {
  const [results, setResults] = useState<Partial<Record<HazardId, Result>>>({})
  const [now, tick] = useState(Date.now)
  const jobs = useRef(new Map<HazardId, ReturnType<typeof start>>())
  const active = HAZARDS.filter((layer) => enabled.includes(layer.id))
    .map((layer) => layer.id)
    .join(',')
  const ids = useMemo(() => HAZARDS.map((layer) => layer.id).filter((id) => active.split(',').includes(id)), [active])
  useEffect(() => {
    const running = jobs.current
    return () => {
      running.forEach((job) => job.stop())
      running.clear()
    }
  }, [])
  useEffect(() => {
    const live = ids.filter((id) => !tropicalReplay || (id !== 'hurricanes' && id !== 'tropical-axes'))
    for (const [id, job] of jobs.current) {
      if (!live.includes(id)) {
        job.disable()
        jobs.current.delete(id)
      }
    }
    if (!live.length) return
    for (const id of live) {
      if (!jobs.current.has(id))
        jobs.current.set(
          id,
          start(id, (value) => {
            setResults((previous) => ({ ...previous, [id]: value }))
            tick(Date.now())
          }),
        )
    }
    const clock = setInterval(() => tick(Date.now()), 60_000)
    return () => clearInterval(clock)
  }, [ids, tropicalReplay])
  const refresh = useCallback(() => jobs.current.forEach((job) => job.refresh()), [])
  const archiveTime = tropicalReplay ? (replayTime ?? time) : null
  const controls = { ...DEFAULT_STORM_CONTROLS, ...stormControls }
  const { ensemble, waveMotion } = controls
  const gefs = useGefs(!!tropicalReplay && ensemble)
  const storm = useMemo(
    () => (tropicalReplay ? milton(archiveTime, gefs.tracks) : undefined),
    [tropicalReplay, archiveTime, gefs.tracks],
  )
  const analysisTime = ids.includes('tropical-axes') ? storm?.asOf : undefined
  const axes = useMemo(
    () => (analysisTime === undefined ? undefined : miltonAxes(analysisTime, waveMotion)),
    [analysisTime, waveMotion],
  )
  const atlantic = analysisTime === undefined ? undefined : tropicalBulletin(analysisTime, 'AT')
  const pacific = analysisTime === undefined ? undefined : tropicalBulletin(analysisTime, 'EP')
  const motionAvailable = !!axes?.records.some((record) => record.motionEstimate)
  const motionTime = motionAvailable && atlantic ? atlantic.analysis + 6 * HOUR : undefined
  const fit = useFollowStorm(map, controls, ids.includes('hurricanes') ? storm : undefined, axes)
  const replay = {
    ...controls,
    atlantic,
    pacific,
    motionAvailable,
    motionTime,
    fit,
    ensembleFailed: gefs.failed,
    ensembleTime: storm && ids.includes('hurricanes') && gefs.tracks ? gefsTime(storm.asOf) : undefined,
  }
  const views = useMemo(
    () =>
      ids.map((id) => {
        const data = storm && id === 'hurricanes' ? storm : axes && id === 'tropical-axes' ? axes : results[id]
        return selectHazards(id, data, { time, tornadoOnly, minMagnitude, quakeHours }, now)
      }),
    [ids, results, now, time, tornadoOnly, minMagnitude, quakeHours, storm, axes],
  )
  // Selection and its map overlays belong to the scene. Opening Export
  // unmounts the inspector, but must not change the image or its credits.
  const [selection, setSelection] = useState<{ id: string; profile: typeof DEFAULT_PROFILE }>()
  const events = useMemo(
    () => views.find((view) => view.id === 'earthquakes')?.records.filter(isEarthquake) ?? [],
    [views],
  )
  const selected = events.find((event) => event.eventId === selection?.id)
  if (selection && !selected && (!ids.includes('earthquakes') || results.earthquakes !== undefined)) {
    setSelection(undefined)
  }
  function select(event: Earthquake | null) {
    setSelection((previous) =>
      event ? { id: event.eventId, profile: previous?.profile ?? DEFAULT_PROFILE } : undefined,
    )
    if (event) onSelectEarthquake?.()
  }
  function updateProfile(changes: Partial<typeof DEFAULT_PROFILE>) {
    setSelection((previous) => previous && { ...previous, profile: { ...previous.profile, ...changes } })
  }
  const profile = selection?.profile ?? DEFAULT_PROFILE
  const { boundaries, shake, faults, credit: contextCredit } = useEarthquakeLayers(map, selected, profile)
  useHazardMap(map, views, select, faults === 'error' ? undefined : faults?.records, selected?.eventId)
  const statuses: HazardStatuses = Object.fromEntries(
    views.map(({ id, source, status, records }) => {
      let credit = status.credit ?? source
      if (id === 'warnings-no') credit += ' ' + MET_LICENSE
      if (id === 'earthquakes' && contextCredit) credit += ' · ' + contextCredit
      if (id === 'tropical-axes' && atlantic && pacific) {
        credit += ' · Atlantic ' + utc(atlantic.analysis) + ' · E Pacific ' + utc(pacific.analysis)
        if (motionTime != null) credit += ' · PGMaps experimental 6 h wave motion ' + utc(motionTime)
        credit += ' · Latest discussion'
      }
      const canFit = id === 'warnings-no' || id === 'fire-danger' || (id === 'tropical-axes' && !tropicalReplay)
      const fit = map && canFit && records.length ? () => fitRecords(map, records) : undefined
      const bulletin =
        id === 'tropical-axes'
          ? ([atlantic, pacific].find((discussion) => discussion?.issued === status.asOf)?.url ??
            records.find((record) => record.from === status.asOf)?.url)
          : undefined
      return [id, { ...status, credit, fit, bulletin }]
    }),
  )
  return {
    statuses,
    refresh,
    earthquakes: {
      events,
      selected,
      select,
      map,
      windowLabel: statuses.earthquakes?.message,
      ...profile,
      updateProfile,
      boundaries,
      shake,
      faults,
    },
    replay,
  }
}

export type EarthquakeSelection = ReturnType<typeof useHazards>['earthquakes']
export type ReplayCamera = ReturnType<typeof useHazards>['replay']
