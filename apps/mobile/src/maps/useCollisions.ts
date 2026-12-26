import { useWindowDimensions } from 'react-native'
import type { TabCamera } from '../components/FieldMap'
import { warsIntensity } from './warsIntensity'
import { useMemo, useState, useEffect } from 'react'
import type { Place } from '@/lib/mapApps/places'
import type { Version } from '../offline/versions'
import { getIcbcDatasetLabel, icbcWeightStops, icbcDensity } from '@/maps/pgdata/icbcData'
import { readIcbcLink, readWarsLink, writeIcbcLink, writeWarsLink } from '@/lib/mapApps/mapLinks'
import { useMapLink, withParams, type MapLink } from './mapLink'
import { DEFAULT_WARS_HEATMAP, warsDensity, type WarsHeatmapSettings } from '@/maps/pgdata/warsDensity'
import { icbcView, readCrashTypes, readIcbc, warsOptions, warsView, allWildlife, type IcbcSource } from './collisions'
import { reader } from './source'
import { useWinterRange } from './useWinterRange'

type IcbcLoad = { shown?: IcbcSource; versions?: Version[]; failed?: string }

export function useIcbc(source: IcbcSource | undefined, visible: boolean, link?: MapLink) {
  const [id, select] = useState('')
  const [load, save] = useState<IcbcLoad>()
  const [year, setYear] = useState(0)
  const [size, setSize] = useState(1)
  const [heat, setHeat] = useState(true)
  const [points, setPoints] = useState(false)
  useMapLink(link, 'icbc', (params) => {
    const next = readIcbcLink(params)
    select(next.dataset)
    setHeat(next.heat)
    setPoints(next.points)
    setYear(0)
    setSize(1)
  })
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
    webLink: (url: string) => withParams(url, (params) => writeIcbcLink(params, dataset.id, points, heat)),
  }
}

export function useWars(active: boolean, visible: boolean, base: Place[], online: boolean, link?: MapLink) {
  const [asked, set] = useState(allWildlife)
  const [heat, setHeat] = useState(false)
  const [points, setPoints] = useState(true)
  const [settings, change] = useState<WarsHeatmapSettings>(DEFAULT_WARS_HEATMAP)
  const [camera, move] = useState<TabCamera>()
  const [linkedWinter, wantWinter] = useState(false)
  useMapLink(link, 'wars', (params) => {
    const next = readWarsLink(params)
    set({ ...allWildlife, species: next.species })
    setHeat(next.heat)
    setPoints(next.points)
    change(next.settings)
    wantWinter(next.winterRange)
  })
  const { width, height } = useWindowDimensions()
  const choices = useMemo(() => (active ? warsOptions(base) : undefined), [base, active])
  // A link may name a species these records do not have.
  const selection = useMemo(
    () =>
      choices && asked.species !== allWildlife.species && !choices.species.some(([name]) => name === asked.species)
        ? { ...asked, species: allWildlife.species }
        : asked,
    [asked, choices],
  )
  const view = useMemo(
    () => (choices ? warsView(base, selection, choices.years[0]) : undefined),
    [choices, base, selection],
  )
  const winter = useWinterRange(active && online, visible, base, view?.filtered ?? base)
  if (linkedWinter && choices) {
    wantWinter(false)
    if (online) winter.toggle(true)
  }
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
      withParams(url, (params) =>
        writeWarsLink(params, { species: selection.species, heat, points, settings, winterRange: winter.show }),
      ),
  }
}
