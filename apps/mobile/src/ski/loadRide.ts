import { toByteArray } from 'base64-js'
import { loadHill, rideAlongRoute, type Vec2 } from '@hart-ski-hill'
import { joinWinterHill, rideStart } from '@/pages/dev-ski-hills/joinWinterHill'
import { ridePackage, type SkiId } from './catalogue'
import { trails } from './trails'

export type PlannedRide = { from: Vec2; to: Vec2; label: string }

/** Native code verifies all sources. Only the local blobs below can supply hill files. */
export async function loadRide(
  id: SkiId,
  run: string | null,
  read: (name: string) => Promise<string>,
  signal: AbortSignal,
  plan?: PlannedRide,
) {
  const links = new Map<string, string>()
  try {
    // Asked for together: each crosses from the phone (or the network) on its own.
    await Promise.all(
      ridePackage(id).files.map(async (file) => {
        const bytes = toByteArray(await read(file.name))
        if (signal.aborted) throw Error('Cancelled')
        links.set(file.name, URL.createObjectURL(new Blob([bytes.slice()])))
      }),
    )
    const hill = await loadHill((name) => {
      const url = links.get(name)
      if (!url) throw Error('Missing data for this hill.')
      return url
    })
    const winter = joinWinterHill(hill, trails(id).items)
    const route = plan && winter.plan(plan.from, plan.to)
    if (plan && !route) throw Error('This route is no longer available.')
    const start = plan && route ? rideAlongRoute(route, plan.label) : rideStart(winter, run)
    if (run && !winter.drawn(run).length) throw Error('This run has no simulator data.')
    return { hill, start }
  } finally {
    for (const url of links.values()) URL.revokeObjectURL(url)
  }
}
