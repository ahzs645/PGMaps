import { useMemo, useState } from 'react'
import type { MapAppId } from '@/lib/mapApps/catalogue'
import type { Place } from '@/lib/mapApps/places'
import { HAZARD_RATINGS } from '@/lib/mapApps/foodBands'
import { foodRating } from '@/lib/mapApps/foodView'
import { ALL_CATEGORIES } from '@/maps/bcassessment/constants'
import { CRIME_CATEGORY_COLORS, getCrimeCategory } from '@/maps/pgdata/constants'
import { withParams, type MapLink } from './mapLink'

/** The categories the web's sidebar can hide, in its order. */
const SORTED: Partial<
  Record<
    MapAppId,
    { order: readonly string[]; of: (p: Place) => string; /** Its name in the web address. */ key?: string }
  >
> = {
  food: { order: HAZARD_RATINGS, of: foodRating, key: 'hazard' },
  assessment: { order: ALL_CATEGORIES, of: (p) => p.facts?.parcel?.category ?? 'other' },
  crime: { order: Object.keys(CRIME_CATEGORY_COLORS), of: (p) => getCrimeCategory(p.title) },
}

/** The categories shown, as on the web: every one until the reader hides some. A new link shows all again. */
export function useShownCategories(id: MapAppId | undefined, base: Place[], link?: MapLink) {
  const [chosen, choose] = useState<{ id?: MapAppId; hidden: string[] }>({ hidden: [] })
  const sorted = id && SORTED[id]
  const [seen, see] = useState<MapLink>()
  if (link && link !== seen) {
    see(link)
    const { key, order } = SORTED[link.id] ?? {}
    const shown = key && link.params.get(key)?.split(',')
    choose({ id: link.id, hidden: shown && order ? order.filter((item) => !shown.includes(item)) : [] })
  }
  const hidden = useMemo(() => (chosen.id === id ? chosen.hidden : []), [chosen, id])
  const counts = useMemo(() => {
    if (!sorted) return
    const tally = new Map<string, number>()
    for (const p of base) tally.set(sorted.of(p), (tally.get(sorted.of(p)) ?? 0) + 1)
    return sorted.order.flatMap((key) => (tally.has(key) ? [{ key, count: tally.get(key)! }] : []))
  }, [sorted, base])
  const filtered = useMemo(
    () => (sorted && hidden.length ? base.filter((p) => !hidden.includes(sorted.of(p))) : base),
    [sorted, base, hidden],
  )
  if (!counts) return
  return {
    counts,
    hidden,
    filtered,
    toggle: (key: string) =>
      choose({ id, hidden: hidden.includes(key) ? hidden.filter((item) => item !== key) : [...hidden, key] }),
    showAll: () => choose({ hidden: [] }),
    webLink: (url: string) =>
      withParams(url, (params) => {
        const shown = sorted?.order.filter((key) => !hidden.includes(key))
        if (sorted?.key && hidden.length && shown?.length) params.set(sorted.key, [...shown].sort().join(','))
      }),
  }
}
export type ShownCategories = NonNullable<ReturnType<typeof useShownCategories>>
