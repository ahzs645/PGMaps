import { useWalkability } from './useWalkability'
import { useCarrierCoverage } from './CarrierCoverage'
import { useSurface } from './useSurface'
import { useIcbc, useWars } from './useCollisions'
import { openSpan, timelineLink, type TimelineControl, type TimelineModel } from './useTimeline'
import {
  countTimeline,
  inSpan,
  mapTimeline,
  timelineRange,
  TO_DATE,
  writeTimelineLink,
  type TimelineView,
} from '@/lib/mapApps/mapTimelines'
import { useTimelineView } from '@/lib/mapApps/useTimelineView'
import type { IcbcSource } from './collisions'
import { useFlood } from './useFlood'
import { useWater } from './useWater'
import { useLitterHexes } from './useLitterHexes'
import { useShownCategories } from './useShownCategories'
import { recencyCutoff, type Recency } from '@/maps/enmods/snapshot'
import { monitoringSince } from './monitoring'
import { allWells } from '@/maps/pgdata/bcerData'
import { wellChoices, wellView } from './wells'
import { allLitter, litterView, litterWebLink } from './litter'
import {
  foodAt,
  inspectionHistory,
  latestFood,
  type ChangeDirection,
} from '../features/explore/food-safety/foodTimeline'
import type { ColourChoice } from '@/lib/mapApps/colours'
import { allTransit, transitFilters } from './transitFilters'
import { filterNetworkSites, networkChoices } from './networkSites'
import type { SiteFilter } from '@/maps/networks/cellSites'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { readExplorerLink, readLitterLink } from '@/lib/mapApps/mapLinks'
import { useMapLink, withParams, type MapLink } from './mapLink'
import type { MapAppId } from '@/lib/mapApps/catalogue'
import type { Place } from '@/lib/mapApps/places'
import {
  downloadableExplorer,
  explorerInRange,
  linkedExplorerLayers,
  explorerOptions,
  explorerWebLink,
  parksWebLink,
  readExplorerLayer,
  readWirelessCoverage,
  type ExtraId,
  type Range,
} from './mapExtras'

type Coverage = Awaited<ReturnType<typeof readWirelessCoverage>>
type ExtraLoad = { places?: Place[]; note?: string; error?: string }
type Loads = Partial<Record<ExtraId, ExtraLoad>>
const allDates = { from: '', to: '' }
const unchanged = (places: Place[]) => places
const dayOf = (p: Place) => p.facts?.day
const reportNoun = (mode: MapAppId | undefined) => (mode === 'crime' ? 'incidents' : 'records')
/** A count over the window the timeline shows. */
const total = (view: TimelineView | undefined, counts: ReadonlyMap<string, number>) =>
  view?.buckets.slice(view.range.start, view.range.end + 1).reduce((n, { key }) => n + (counts.get(key) ?? 0), 0) ?? 0
const toggle = (items: string[], item: string) =>
  items.includes(item) ? items.filter((x) => x !== item) : [...items, item]

/** Optional layers never block the base view or own the camera. Hold the wire payload
 * across technology toggles so a visibility change never submits the polygons again. */
export function useMapExtras(
  mode: MapAppId | undefined,
  base: Place[],
  visible: boolean,
  crashes?: IcbcSource,
  online = true,
  walkLink?: URLSearchParams,
  link?: MapLink,
  timeline?: TimelineControl,
) {
  const icbc = useIcbc(mode === 'icbc' ? crashes : undefined, visible, timeline, link)
  const wars = useWars(mode === 'wars' && !!base[0]?.facts?.wars, visible, base, online, timeline, link)
  const walkability = useWalkability(mode === 'walkability', visible, walkLink)
  const flood = useFlood(mode === 'flood', visible, base)
  const water = useWater(mode === 'water', visible, base, timeline, link)
  const surface = useSurface(mode === 'heatShade')
  const [recency, setRecency] = useState<Recency>('all')
  // Downloads made before EnMoDS visit fields were kept cannot answer a date filter.
  const monitoring = mode === 'monitoring' && !!base[0]?.facts?.monitoring
  const [wellFilters, setWells] = useState(allWells)
  const [wellHeat, setWellHeat] = useState(false)
  const [crimeHeat, setCrimeHeat] = useState(false)
  const [wellPoints, setWellPoints] = useState(true)
  useMapLink(link, 'crime', (params) => setCrimeHeat(params.get('heatmap') === '1'))
  const areas = useMemo(() => (mode === 'bcer' ? wellChoices(base) : undefined), [mode, base])
  const wells = useMemo(() => wellView(base, areas, wellFilters), [base, areas, wellFilters])
  const [direction, setDirection] = useState<ChangeDirection>('all')
  useMapLink(link, 'food', () => setDirection('all'))
  const history = useMemo(() => (mode === 'food' ? inspectionHistory(base) : undefined), [mode, base])
  const foodDate = timeline?.open ? timeline.date : ''
  const foodWindow = timeline?.window ?? latestFood.window
  const food = useMemo(
    () => (history ? foodAt(history, { date: foodDate, window: foodWindow, direction }) : undefined),
    [history, foodDate, foodWindow, direction],
  )
  const [transitSelection, setTransit] = useState(allTransit)
  const transit = useMemo(
    () => (mode === 'transit' ? transitFilters(base, transitSelection) : undefined),
    [mode, base, transitSelection],
  )
  const [selection, setLitter] = useState(allLitter)
  const [litterHeat, setLitterHeat] = useState(false)
  const [litterPoints, setLitterPoints] = useState(true)
  const [hexesOn, setHexes] = useState(false)
  useMapLink(link, 'openLitterMap', (params) => {
    const { category, object, heat, points, hexes } = readLitterLink(params)
    setLitter({ category, object })
    setLitterHeat(heat)
    setLitterPoints(points)
    setHexes(hexes)
  })
  const litter = useMemo(
    () => (mode === 'openLitterMap' ? litterView(base, selection) : undefined),
    [mode, base, selection],
  )
  const network = mode === 'network'
  const carriers = useCarrierCoverage(network && visible)
  const explorer = mode === 'explorer'
  const [coverage, setCoverage] = useState<Coverage>()
  const [failed, setFailed] = useState(false)
  const [hiddenTech, hideTech] = useState<string[]>([])
  const [hiddenOperators, hideOperator] = useState<string[]>([])
  const [siteFilter, setSiteFilter] = useState<SiteFilter>({})
  const siteChoices = useMemo(() => (network ? networkChoices(base) : []), [network, base])
  if (!network && (coverage || failed)) {
    setCoverage(undefined)
    setFailed(false)
  }
  useEffect(() => {
    if (!network || !visible || coverage || failed) return
    const controller = new AbortController()
    void readWirelessCoverage(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setCoverage(data)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [network, visible, coverage, failed])
  const overlay = useMemo(
    () => (network && coverage ? { ...coverage, hiddenTech } : undefined),
    [network, coverage, hiddenTech],
  )

  const [heat, setHeat] = useState(false)
  const [range, setRange] = useState<Range>(allDates)
  const [loads, setLoads] = useState<Loads>({})
  const [linkedLayers, wantLayers] = useState<ExtraId[]>([])
  useMapLink(link, 'explorer', (params) => {
    const next = readExplorerLink(params)
    setRange(next.range)
    setHeat(next.heat)
    wantLayers(linkedExplorerLayers(next.datasets).extra)
  })
  const requests = useRef(new Map<ExtraId, AbortController>())
  if (!explorer && Object.keys(loads).length) setLoads({})
  else if (!visible && Object.values(loads).some((load) => load && !load.error && !load.places)) {
    // An interrupted selection may be retried after leaving a full-screen catalogue.
    setLoads(Object.fromEntries(Object.entries(loads).filter(([, load]) => load?.error || load?.places)))
  }
  useEffect(() => {
    if (!visible || !explorer) return
    const controllers = requests.current
    return () => {
      for (const controller of controllers.values()) controller.abort()
      controllers.clear()
    }
  }, [explorer, visible])
  function request(id: ExtraId) {
    if (!explorer || !visible) return
    const pending = requests.current.get(id)
    if (pending) {
      pending.abort()
      requests.current.delete(id)
      setLoads((s) => ({ ...s, [id]: undefined }))
      return
    }
    const controller = new AbortController()
    requests.current.set(id, controller)
    setLoads((s) => ({ ...s, [id]: {} }))
    function complete(value: ExtraLoad) {
      if (controller.signal.aborted) return
      requests.current.delete(id)
      setLoads((s) => ({ ...s, [id]: value }))
    }
    void readExplorerLayer(id, controller.signal)
      .then(complete)
      .catch(() => complete({ error: 'Unable to load. Tap to retry.' }))
  }

  const requestLinked = useEffectEvent((ids: ExtraId[]) => {
    for (const id of ids) if (!requests.current.has(id) && !loads[id]?.places) request(id)
    wantLayers([])
  })
  useEffect(() => {
    if (explorer && visible && linkedLayers.length) requestLinked(linkedLayers)
  }, [explorer, visible, linkedLayers])

  const places = useMemo(() => {
    if (!explorer) return food?.places ?? base
    const extra = explorerOptions.flatMap(({ id }) => loads[id]?.places ?? [])
    return extra.length ? base.concat(extra) : base
  }, [base, explorer, loads, food])
  const filtered = useMemo(() => {
    if (monitoring) return monitoringSince(places, recencyCutoff(recency, new Date()))
    if (litter) return litter.filtered
    if (food) return food.filtered
    if (transit) return transit.filtered
    if (explorer) return explorerInRange(places, range)
    if (network) return filterNetworkSites(places, hiddenOperators, siteFilter)
    return places
  }, [places, explorer, network, range, hiddenOperators, siteFilter, transit, food, litter, monitoring, recency])

  const categories = useShownCategories(mode, filtered, link)
  // Reports with a day each: the bars count what the filters keep, and the window then keeps its days.
  const dated = mode === 'crime' ? (categories?.filtered ?? filtered) : litter?.filtered
  const all = mode === 'crime' || mode === 'openLitterMap' ? base : undefined
  const days = useMemo(() => (all ? timelineRange(all.map(dayOf)) : undefined), [all])
  const step = timeline ? mapTimeline(timeline.id).step : 'month'
  const view = useTimelineView(step, history?.days ?? days, timeline?.date ?? '', timeline?.window ?? TO_DATE)
  const span = openSpan(timeline, view)
  const inWindow = useMemo(() => (dated && span ? dated.filter((p) => inSpan(dayOf(p), span)) : dated), [dated, span])
  const hexes = useLitterHexes(hexesOn && visible ? litter && inWindow : undefined)
  const reportCounts = useMemo(() => (dated ? countTimeline('month', dated, dayOf) : undefined), [dated])
  const model: (TimelineModel & { rating?: TimelineModel }) | undefined =
    icbc?.timeline ??
    wars?.timeline ??
    water?.timeline ??
    (history && food
      ? {
          view,
          counts: history.critical,
          summary: total(view, history.critical).toLocaleString() + ' critical violations',
          rating: {
            counts: history.changesByMonth,
            summary: food.better.toLocaleString() + ' improved · ' + food.worse.toLocaleString() + ' worse',
            single: true,
          },
        }
      : dated && inWindow
        ? { view, counts: reportCounts, summary: inWindow.length.toLocaleString() + ' ' + reportNoun(mode) }
        : undefined)
  const dates = (url: string) =>
    timeline ? withParams(url, (params) => writeTimelineLink(timeline.id, params, timelineLink(timeline, view))) : url
  return {
    timeline: model,
    icbc,
    wars,
    water,
    categories,
    /** Followed on every map, so the hexagons open at the right size wherever the camera already is. */
    moveHexes: hexes.move,
    places: icbc?.places ?? flood?.places ?? water?.places ?? places,
    filtered:
      icbc?.places ??
      wars?.filtered ??
      flood?.filtered ??
      water?.filtered ??
      inWindow ??
      categories?.filtered ??
      wells?.filtered ??
      filtered,
    wells: wells
      ? { ...wells, set: setWells, points: wellPoints, setPoints: setWellPoints, setHeat: setWellHeat }
      : undefined,
    surface,
    walkability,
    flood,
    overlay,
    monitoring: monitoring ? { recency, setRecency } : undefined,
    crime: mode === 'crime' ? { toggle: () => setCrimeHeat((value) => !value) } : undefined,
    heat:
      icbc?.heat ??
      wars?.heat ??
      water?.heat ??
      (wells ? wellHeat : mode === 'crime' ? crimeHeat : litter ? litterHeat : explorer && heat),
    /** Only the heatmap is drawn: crime and Explorer always, as on the web; wells and litter by choice. */
    hidePoints:
      (mode === 'crime' && crimeHeat) ||
      (explorer && heat) ||
      (!!wells && wellHeat && !wellPoints) ||
      (!!litter && (litterHeat || hexesOn) && !litterPoints),
    litter: litter
      ? {
          ...litter,
          set: setLitter,
          toggleHeat: () => setLitterHeat((s) => !s),
          points: litterPoints,
          togglePoints: () => setLitterPoints((s) => !s),
          hexesOn,
          toggleHexes: () => setHexes((s) => !s),
          hexes: hexes.layer,
        }
      : undefined,
    food:
      food && timeline
        ? {
            ...food,
            control: timeline,
            direction,
            setDirection,
            changed: food.earlier || timeline.window !== latestFood.window || direction !== 'all',
            reset: () => {
              setDirection('all')
              timeline.setDate('')
              timeline.setWindow(latestFood.window)
            },
          }
        : undefined,
    transit: transit
      ? {
          ...transit,
          set: setTransit,
          toggleRoute: (id: string) => setTransit((s) => ({ ...s, hidden: toggle(s.hidden, id) })),
          toggleCategory: (id: string) => setTransit((s) => ({ ...s, categories: toggle(s.categories, id) })),
        }
      : undefined,
    network: network
      ? {
          carriers,
          failed,
          retry: () => setFailed(false),
          hiddenOperators,
          siteChoices,
          siteFilter,
          setSiteFilter,
          resetSites: () => {
            hideOperator([])
            setSiteFilter({})
          },
          toggleOperator: (id: string) => hideOperator((items) => toggle(items, id)),
          toggleTechnology: (tech: string) => hideTech((items) => toggle(items, tech)),
        }
      : undefined,
    explorer: explorer ? { loads, request, range, setRange, toggleHeat: () => setHeat((v) => !v) } : undefined,
    downloadable: explorer ? downloadableExplorer : (food?.downloadable ?? unchanged),
    webLink(url: string, hidden: string[], choice?: ColourChoice) {
      if (icbc) return icbc.webLink(url)
      if (wars) return wars.webLink(url)
      if (water) return water.webLink(url)
      if (litter)
        return dates(
          litterWebLink(url, litter.selection, litterHeat, litterPoints || !(litterHeat || hexesOn), hexesOn),
        )
      if (food) {
        const page = food.webLink(url, choice?.kind === 'hazard')
        return categories?.webLink(page) ?? page
      }
      if (mode === 'crime') return dates(withParams(url, (params) => crimeHeat && params.set('heatmap', '1')))
      if (mode === 'parks') return parksWebLink(url, hidden)
      if (!explorer) return url
      const layers = [...new Set(places.map((p) => p.layer))].filter((layer) => !hidden.includes(layer))
      return explorerWebLink(url, layers, range, heat)
    },
  }
}
