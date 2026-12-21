import { useWindowDimensions } from 'react-native'
import type { TabCamera } from '../components/FieldMap'
import { warsIntensity } from './warsIntensity'
import { useMemo, useState, useEffect } from 'react'
import type { Place } from '@/lib/mapApps/places'
import type { Version } from '../offline/versions'
import { getIcbcDatasetLabel, icbcWeightStops, icbcDensity, icbcParams } from '@/maps/pgdata/icbcData'
import {
  DEFAULT_WARS_HEATMAP,
  warsDensity,
  serializeWarsHeatmapSettings,
  type WarsHeatmapSettings,
} from '@/maps/pgdata/warsDensity'
import { icbcView, readCrashTypes, readIcbc, warsOptions, warsView, allWildlife, type IcbcSource } from './collisions'
import { reader } from './source'
import { useWinterRange } from './useWinterRange'

type IcbcLoad = { shown?: IcbcSource; versions?: Version[]; failed?: string }
function link(url: string, params: URLSearchParams) {
  return url + (url.includes('?') ? '&' : '?') + params.toString()
}

export function useIcbc(source: IcbcSource | undefined, visible: boolean) {
  const [id, select] = useState('')
  const [load, save] = useState<IcbcLoad>()
  const [year, setYear] = useState(0)
  const [size, setSize] = useState(1)
  const [heat, setHeat] = useState(true)
  const [points, setPoints] = useState(false)
  const choice = source?.manifest.datasets.find((d) => d.id === id) ?? source?.dataset
  const shown =
    choice === source?.dataset ? source : source && load?.shown?.manifest === source.manifest ? load.shown : source
  const failed = load?.failed === choice?.id && !!choice
  const loading = !!choice && choice !== shown?.dataset && !failed
  if (!source && load) save(undefined)
  useEffect(() => {
    if (!loading || !visible || !source || !choice) return
    const stop = new AbortController()
    const versions: Version[] = []
    void readIcbc(reader(stop.signal, versions), source.manifest, choice).then(
      (next) => {
        if (!stop.signal.aborted) save({ shown: next, versions })
      },
      () => {
        if (!stop.signal.aborted) save((last) => ({ ...last, failed: choice.id }))
      },
    )
    return () => stop.abort()
  }, [visible, source, choice, loading])
  const [companions, keep] = useState<{ base: IcbcSource; types?: IcbcSource[] }>()
  if (!source && companions) keep(undefined)
  const drawTypes = points && shown?.dataset.id === 'all_crashes'
  const cached = source && companions?.base === source ? companions : undefined
  useEffect(() => {
    if (!drawTypes || !source || !visible || cached) return
    const stop = new AbortController()
    void readCrashTypes(reader(stop.signal), source.manifest).then(
      (types) => {
        if (!stop.signal.aborted) keep({ base: source, types })
      },
      () => {
        if (!stop.signal.aborted) keep({ base: source })
      },
    )
    return () => stop.abort()
  }, [source, drawTypes, visible, cached])
  const types = drawTypes ? cached?.types : undefined
  const view = useMemo(() => (shown ? icbcView(shown, year, size, types) : undefined), [shown, year, size, types])
  const density = useMemo(
    () => (heat && view ? { ...icbcDensity, stops: icbcWeightStops(view.maximum), points } : undefined),
    [heat, points, view],
  )
  if (!shown || !choice || !view) return
  const { manifest, dataset } = shown
  const start = manifest.yearStart ?? dataset.yearStart
  const end = manifest.yearEnd ?? dataset.yearEnd
  const years = start && end ? Array.from({ length: end - start + 1 }, (_, i) => end - i) : []
  return {
    ...view,
    years,
    manifest,
    choice,
    shown: getIcbcDatasetLabel(dataset),
    shownId: dataset.id,
    typed: !!types,
    loadingTypes: drawTypes && !cached,
    failedTypes: drawTypes && !!cached && !types,
    retryTypes: () => keep(undefined),
    year,
    setYear,
    size,
    setSize,
    heat,
    setHeat,
    points,
    setPoints,
    density,
    loading,
    failed,
    versions: shown === source ? undefined : load?.versions,
    choose: (value: string) => {
      select(value)
      if (value === source?.dataset.id) save(undefined)
      else if (load?.failed) save({ ...load, failed: undefined })
    },
    webLink: (url: string) => {
      const params = new URLSearchParams()
      icbcParams(params, dataset.id, points, heat)
      return link(url, params)
    },
  }
}

export function useWars(active: boolean, visible: boolean, base: Place[], online: boolean) {
  const [selection, set] = useState(allWildlife)
  const [heat, setHeat] = useState(false)
  const [points, setPoints] = useState(true)
  const [settings, change] = useState<WarsHeatmapSettings>(DEFAULT_WARS_HEATMAP)
  const [camera, move] = useState<TabCamera>()
  const { width, height } = useWindowDimensions()
  const choices = useMemo(() => (active ? warsOptions(base) : undefined), [base, active])
  const view = useMemo(
    () => (choices ? warsView(base, selection, choices.years[0]) : undefined),
    [choices, base, selection],
  )
  const winter = useWinterRange(active && online, visible, base, view?.filtered ?? base)
  const intensity = useMemo(
    () =>
      active && heat && settings.scale === 'relative' && camera && view
        ? warsIntensity(view.filtered, settings, camera, width, height)
        : 1,
    [active, heat, camera, settings, width, height, view],
  )
  const density = useMemo(
    () => (active && heat ? { ...warsDensity(settings, intensity), weighting: settings.weighting, points } : undefined),
    [active, heat, points, settings, intensity],
  )
  if (!choices || !view) return
  return {
    ...choices,
    move,
    ...view,
    selection,
    set,
    heat,
    setHeat,
    points,
    setPoints,
    settings,
    change,
    density,
    winter,
    online,
    webLink: (url: string) =>
      link(
        url,
        new URLSearchParams({
          warsSpecies: selection.species,
          warsHeatmap: heat ? '1' : '0',
          warsPoints: points ? '1' : '0',
          warsHeatmapOptions: serializeWarsHeatmapSettings(settings),
          warsWinterRange: winter.show ? '1' : '0',
        }),
      ),
  }
}
