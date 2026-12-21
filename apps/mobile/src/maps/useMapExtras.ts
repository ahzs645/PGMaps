import { useWalkability } from './useWalkability'
import { useCarrierCoverage } from './CarrierCoverage'
import { useSurface } from './useSurface'
import { useIcbc, useWars } from './useCollisions'
import type { IcbcSource } from './collisions'
import { useFlood } from './useFlood'
import { recencyCutoff, type Recency } from '@/maps/enmods/snapshot'
import { monitoringSince } from './monitoring'
import { allWells } from '@/maps/pgdata/bcerData'
import { wellChoices, wellView } from './wells'
import { allLitter, litterView, litterWebLink } from './litter'
import { foodAt, inspectionHistory, latestFood } from '../features/explore/food-safety/foodTimeline'
import type { ColourChoice } from '@/lib/mapApps/colours'
import { allTransit, transitFilters } from './transitFilters'
import { filterNetworkSites, networkChoices } from './networkSites'
import type { SiteFilter } from '@/maps/networks/cellSites'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { MapAppId } from '@/lib/mapApps/catalogue'
import type { Place } from '@/lib/mapApps/places'
import {
  downloadableExplorer,
  explorerInRange,
  explorerOptions,
  explorerWebLink,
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
) {
  const icbc = useIcbc(mode === 'icbc' ? crashes : undefined, visible)
  const wars = useWars(mode === 'wars' && !!base[0]?.facts?.wars, visible, base, online)
  const walkability = useWalkability(mode === 'walkability', visible, walkLink)
  const flood = useFlood(mode === 'flood', visible, base)
  const surface = useSurface(mode === 'heatShade')
  const [recency, setRecency] = useState<Recency>('all')
  // Downloads made before EnMoDS visit fields were kept cannot answer a date filter.
  const monitoring = mode === 'monitoring' && !!base[0]?.facts?.monitoring
  const [wellFilters, setWells] = useState(allWells)
  const [wellHeat, setWellHeat] = useState(false)
  const [crimeHeat, setCrimeHeat] = useState(false)
  const [wellPoints, setWellPoints] = useState(true)
  const areas = useMemo(() => (mode === 'bcer' ? wellChoices(base) : undefined), [mode, base])
  const wells = useMemo(() => wellView(base, areas, wellFilters), [base, areas, wellFilters])
  const [foodSelection, setFood] = useState(latestFood)
  const history = useMemo(() => (mode === 'food' ? inspectionHistory(base) : undefined), [mode, base])
  const food = useMemo(() => (history ? foodAt(history, foodSelection) : undefined), [history, foodSelection])
  const [transitSelection, setTransit] = useState(allTransit)
  const transit = useMemo(
    () => (mode === 'transit' ? transitFilters(base, transitSelection) : undefined),
    [mode, base, transitSelection],
  )
  const [selection, setLitter] = useState(allLitter)
  const [litterHeat, setLitterHeat] = useState(false)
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

  return {
    icbc,
    wars,
    places: icbc?.places ?? flood?.places ?? places,
    filtered: icbc?.places ?? wars?.filtered ?? flood?.filtered ?? wells?.filtered ?? filtered,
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
      (wells ? wellHeat : mode === 'crime' ? crimeHeat : litter ? litterHeat : explorer && heat),
    litter: litter ? { ...litter, selection, set: setLitter, toggleHeat: () => setLitterHeat((s) => !s) } : undefined,
    food: history && food ? { ...food, buckets: history.buckets, selection: foodSelection, set: setFood } : undefined,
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
      if (litter) return litterWebLink(url, selection, litterHeat)
      if (food) return food.webLink(url, choice?.kind === 'hazard')
      if (!explorer) return url
      const layers = [...new Set(places.map((p) => p.layer))].filter((layer) => !hidden.includes(layer))
      return explorerWebLink(url, layers, range, heat)
    },
  }
}
