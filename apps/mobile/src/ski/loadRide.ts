import { toByteArray } from 'base64-js'
import { loadHill, rideAlongRoute, type Vec2 } from '@hart-ski-hill'
import { joinWinterHill, rideStart } from '@/pages/dev-ski-hills/joinWinterHill'
import { hillItems, type SkiHill } from '@/pages/dev-ski-hills/skiHill'
import { skiDestinations, type SkiId } from '@/pages/dev-ski-hills/skiDestinations'

export type PlannedRide = { from: Vec2; to: Vec2; label: string }

/** Native code verifies all sources. Only the local blobs below can supply hill files. */
export async function loadRide(
  id: SkiId,
  run: string | null,
  /** The simulator's own files, by its names (`rideNames`). */
  names: readonly string[],
  read: (name: string) => Promise<string>,
  signal: AbortSignal,
  plan?: PlannedRide,
) {
  const links = new Map<string, string>()
  try {
    // Asked for together: each crosses from the phone (or the network) on its own.
    const [map] = await Promise.all([
      read('map.json'),
      ...names.map(async (name) => {
        const bytes = toByteArray(await read('ride/' + name))
        if (signal.aborted) throw Error('Cancelled')
        links.set(name, URL.createObjectURL(new Blob([bytes.slice()])))
      }),
    ])
    const data = JSON.parse(new TextDecoder().decode(toByteArray(map))) as SkiHill
    const hill = await loadHill((name) => {
      const url = links.get(name)
      if (!url) throw Error('Missing data for this hill.')
      return url
    })
    const winter = joinWinterHill(hill, hillItems(data, skiDestinations[id].name), data.floodlights)
    const route = plan && winter.plan(plan.from, plan.to)
    if (plan && !route) throw Error('This route is no longer available.')
    const start = plan && route ? rideAlongRoute(route, plan.label) : rideStart(winter, run)
    if (run && !winter.drawn(run).length) throw Error('This run has no simulator data.')
    return { hill, start }
  } finally {
    for (const url of links.values()) URL.revokeObjectURL(url)
  }
}
