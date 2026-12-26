import { useEffect, useMemo, useState } from 'react'
import { readWaterLink, writeWaterLink } from '@/lib/mapApps/mapLinks'
import type { Place } from '@/lib/mapApps/places'
import { WATER_NOTICE_KINDS, type WaterNoticeKind } from '@/maps/pgdata/water/noticeKinds'
import { orderHazardRatings } from '@/maps/pgdata/water/utils'
import { useMapLink, withParams, type MapLink } from './mapLink'
import { reader } from './source'
import { noticePlaces, readNoticeSites } from './water'

export type WaterView = 'facilities' | 'notices'
type Notices = Awaited<ReturnType<typeof readNoticeSites>>
const flip = <T>(items: T[], item: T) => (items.includes(item) ? items.filter((x) => x !== item) : [...items, item])
function tally<T extends string>(values: readonly T[]) {
  const counts = new Map<T, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  return counts
}

/** The web's facilities and notices views. Its samples view reads 18 MB for the whole province, so
 * a phone opens the samples of one facility instead (`WaterDetails`). */
export function useWater(active: boolean, visible: boolean, base: Place[], link?: MapLink) {
  const [view, choose] = useState<WaterView>('facilities')
  const [heat, setHeat] = useState(false)
  const [hiddenRatings, hideRatings] = useState<string[]>([])
  const [hiddenTypes, hideTypes] = useState<string[]>([])
  const [hiddenKinds, hideKinds] = useState<WaterNoticeKind[]>([])
  const [notices, keep] = useState<Notices>()
  const [failed, fail] = useState(false)
  useMapLink(link, 'water', (params) => {
    const next = readWaterLink(params)
    choose(next.notices ? 'notices' : 'facilities')
    setHeat(next.heat)
    hideRatings([])
    hideTypes([])
    hideKinds([])
  })
  const loading = active && view === 'notices' && !notices && !failed
  useEffect(() => {
    if (!loading || !visible) return
    const stop = new AbortController()
    void readNoticeSites(reader(stop.signal)).then(
      (next) => {
        if (!stop.signal.aborted) keep(next)
      },
      () => {
        if (!stop.signal.aborted) fail(true)
      },
    )
    return () => stop.abort()
  }, [loading, visible])
  const options = useMemo(() => {
    if (!active) return
    const ratings = tally(base.map((p) => p.legendLabel ?? 'Unknown'))
    const types = tally(base.map((p) => p.facts?.water?.type ?? 'Unknown'))
    return {
      ratings: orderHazardRatings([...ratings.keys()]).map((id) => [id, ratings.get(id) ?? 0] as const),
      types: [...types].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    }
  }, [active, base])
  const kinds = useMemo(() => {
    const counts = tally(notices?.sites.flatMap((site) => site.notices.map(({ kind }) => kind)) ?? [])
    return WATER_NOTICE_KINDS.flatMap((entry) =>
      counts.has(entry.kind) ? [{ ...entry, count: counts.get(entry.kind)! }] : [],
    )
  }, [notices])
  // Until the notices arrive, the facilities stay drawn and the legend names them.
  const shown: WaterView = view === 'notices' && notices ? 'notices' : 'facilities'
  const places = useMemo(
    () => (shown === 'notices' && notices ? noticePlaces(notices.sites) : base),
    [shown, notices, base],
  )
  const filtered = useMemo(() => {
    if (shown === 'notices' && notices) return hiddenKinds.length ? noticePlaces(notices.sites, hiddenKinds) : places
    if (!hiddenRatings.length && !hiddenTypes.length) return places
    return places.filter(
      (p) =>
        !hiddenRatings.includes(p.legendLabel ?? 'Unknown') && !hiddenTypes.includes(p.facts?.water?.type ?? 'Unknown'),
    )
  }, [shown, notices, hiddenKinds, hiddenRatings, hiddenTypes, places])
  if (!options) return
  return {
    view,
    shown,
    choose,
    loading,
    failed,
    retry: () => fail(false),
    heat,
    toggleHeat: () => setHeat((v) => !v),
    ...options,
    kinds,
    hiddenRatings,
    hiddenTypes,
    hiddenKinds,
    toggleRating: (id: string) => hideRatings((items) => flip(items, id)),
    toggleType: (id: string) => hideTypes((items) => flip(items, id)),
    toggleKind: (id: WaterNoticeKind) => hideKinds((items) => flip(items, id)),
    places,
    filtered,
    note:
      shown === 'notices' && notices
        ? [
            'Notices as read',
            ...notices.dates,
            notices.partial && 'Some notice sources were unavailable',
            'Confirm current notices with the issuer',
          ]
            .filter(Boolean)
            .join(' · ') + '.'
        : undefined,
    webLink: (url: string) => withParams(url, (params) => writeWaterLink(params, { view, heat })),
  }
}
