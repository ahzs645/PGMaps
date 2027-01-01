import { useEffect, useMemo, useState } from 'react'
import type { Place } from '@/lib/mapApps/places'
import {
  floodModeLabel,
  type FloodPointMode,
  type FloodRiskFilter,
  type FloodBasinCollection,
} from '@/maps/pgdata/floodData'
import { byFloodRisk, floodBasins, floodMap, floodNote } from './flood'
import { reader } from './source'

type Forecast = { mode: FloodPointMode; places: Place[] }
type StationRead = { base: Place[]; shown?: Forecast; failed?: FloodPointMode }

/** The base register supplies observations. Fetch one RFC model at a time;
 * while it loads or after a failure the legend names what is still drawn. */
export function useFlood(active: boolean, visible: boolean, base: Place[]) {
  const [mode, choose] = useState<FloodPointMode>('current')
  const [risk, setRisk] = useState<FloodRiskFilter>('all')
  const [showBasins, setBasins] = useState(true)
  const [basins, store] = useState<FloodBasinCollection>()
  const [basinFailed, fail] = useState(false)
  const [last, set] = useState<StationRead>()
  const current = base === last?.base ? last : undefined
  const shown = mode !== 'current' ? current?.shown : undefined
  const shownMode = shown?.mode ?? 'current'
  const failed = mode !== 'current' && current?.failed === mode
  const places = shown?.places ?? base
  const filtered = useMemo(() => (active ? byFloodRisk(places, risk) : places), [active, places, risk])
  const loading = active && mode !== shownMode && !failed
  useEffect(() => {
    if (!visible || !loading) return
    const stop = new AbortController()
    void floodMap(reader(stop.signal), mode).then(
      (data) => {
        if (!stop.signal.aborted) set({ base, shown: { mode, places: data.places } })
      },
      () => {
        if (!stop.signal.aborted) set({ base, failed: mode, shown })
      },
    )
    return () => stop.abort()
  }, [visible, loading, mode, base, shown])
  useEffect(() => {
    if (!active || !visible || !showBasins || basins || basinFailed) return
    const stop = new AbortController()
    void floodBasins(reader(stop.signal)).then(
      (data) => {
        if (!stop.signal.aborted) store(data)
      },
      () => {
        if (!stop.signal.aborted) fail(true)
      },
    )
    return () => stop.abort()
  }, [active, visible, showBasins, basins, basinFailed])
  const overlay = useMemo(
    () => (active && basins ? { basins, visible: showBasins } : undefined),
    [active, basins, showBasins],
  )
  if (!active) return undefined
  return {
    mode,
    shownMode,
    choose: (value: FloodPointMode) => {
      choose(value)
      if (value === 'current') set(undefined)
      else if (current?.failed) set({ base, shown })
    },
    loading,
    failed,
    retry: () => set({ base, shown }),
    risk,
    setRisk,
    places,
    filtered,
    shownLabel: floodModeLabel(shownMode),
    note: floodNote(shownMode),
    showBasins,
    setBasins,
    overlay,
    basinFailed,
    retryBasins: () => fail(false),
  }
}
