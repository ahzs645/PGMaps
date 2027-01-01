import { segmentMetres, type LngLat } from '../../routeTools/geometry'
import { hikeCaption, hikeFacts } from '../hikes'
import { useEffect, useMemo, useState } from 'react'
import {
  ALL_HIKES,
  HIKE_PAGE_SIZE,
  readHikeGuide,
  type HikeGuide,
  type HikeDetail,
  type HikeFilters,
  type Hike,
} from '../hikes'

/** Both screens own the same search and selection state. Only asset I/O differs. */
export function useHikes(load: (signal: AbortSignal) => Promise<Uint8Array>, active = true) {
  const [compare, setCompare] = useState<Hike[]>([])
  const [near, setNear] = useState<LngLat>()
  const [bounds, setBounds] = useState<number[]>()
  const [status, setStatus] = useState('')
  const [guide, setGuide] = useState<HikeGuide>()
  const [error, fail] = useState('')
  const [attempt, retry] = useState(0)
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState(ALL_HIKES)
  const [area, setArea] = useState<string>()
  const [limit, setLimit] = useState(HIKE_PAGE_SIZE)
  const [detail, select] = useState<HikeDetail>()
  const [includePlaces, setPlaces] = useState(true)
  useEffect(() => {
    if (!active || guide) return
    const controller = new AbortController()
    const { signal } = controller
    void load(signal)
      .then((bytes) => {
        if (!signal.aborted) setGuide(readHikeGuide(bytes))
      })
      .catch(() => {
        if (!signal.aborted) fail('Could not load BC hikes. Check the connection or try again.')
      })
    return () => controller.abort()
  }, [load, attempt, active, guide])
  const results = useMemo(() => {
    const found = active ? (guide?.search(query, filters, area) ?? []) : []
    if (bounds) {
      const [w, s, e, n] = bounds
      return found.filter(
        ({ startAt: [x, y] }) =>
          y >= s && y <= n && [x, x - 360, x + 360].some((lon) => (w <= e ? lon >= w && lon <= e : x >= w || x <= e)),
      )
    }
    if (near)
      return found
        .map((h) => ({ h, d: segmentMetres(h.startAt, near) }))
        .filter((p) => p.d <= 100000)
        .sort((a, b) => a.d - b.d)
        .map((p) => p.h)
    return found
  }, [guide, query, filters, area, active, bounds, near])
  function change(text: string, options: HikeFilters, scope?: string) {
    setQuery(text)
    setFilters(options)
    setArea(scope)
    setLimit(HIKE_PAGE_SIZE)
    select(undefined)
  }
  const choices = detail ? (guide?.areas.get(detail.h.slug) ?? []) : []
  const rows = results.slice(0, limit)
  return {
    guide,
    compare,
    status,
    compareToggle: (h: Hike) =>
      setCompare((list) => (list.includes(h) ? list.filter((x) => x !== h) : [...list, h].slice(0, 3))),
    comparison: compare.map((h) => ({
      h,
      values: [
        h.shape,
        hikeFacts(h).stats[0][1],
        h.gain + ' m ↑',
        h.loss + ' m ↓',
        hikeFacts(h).stats[3][1],
        h.sac ? 'T' + h.sac : 'Unknown',
        h.road + '% road',
        h.returnBy || (h.uphill ? 'Uphill only' : h.start),
      ],
    })),
    caption: (h: Hike) =>
      hikeCaption(h) + (near ? ' · ' + (segmentMetres(h.startAt, near) / 1000).toFixed(1) + ' km away' : ''),
    locate: async (get: () => Promise<number[] | undefined>) => {
      setStatus('Locating…')
      try {
        const v = await get()
        if (!v || ![2, 4].includes(v.length) || !v.every(Number.isFinite)) throw Error()
        setNear(v.length === 2 ? [v[0], v[1]] : undefined)
        setBounds(v.length === 4 ? v : undefined)
        setStatus(
          v.length === 2
            ? 'Trailheads within 100 km · nearest first, straight-line distance'
            : 'Trailheads in this map view · search again after moving',
        )
        change(query, filters)
      } catch {
        setStatus('Location unavailable. Check GPS permission or open the map and try again.')
      }
    },
    query,
    filters,
    area: area ? guide?.areas.get(area)?.[0]?.area : undefined,
    rows,
    total: results.length,
    more: () => setLimit((v) => v + HIKE_PAGE_SIZE),
    detail,
    choices,
    includePlaces,
    setPlaces,
    items: detail ? (includePlaces ? detail.items : detail.items.slice(0, 1)) : [],
    choose: (h?: Hike) => {
      const next = h ? guide?.detail(h) : undefined
      select(next)
      return next
    },
    search: (q: string) => change(q, filters, area),
    filter: (key: keyof HikeFilters, value: string) => change(query, { ...filters, [key]: value }, area),
    browse: (slug?: string) => {
      setStatus('')
      setNear(undefined)
      setBounds(undefined)
      change('', ALL_HIKES, slug)
    },
    error,
    retry: () => {
      fail('')
      retry((n) => n + 1)
    },
  }
}
