import { toByteArray } from 'base64-js'
import { loadHill } from '@hart-ski-hill'
import { joinWinterHill, rideStart } from '@/pages/dev-ski-hills/joinWinterHill'
import { ridePackage, type SkiId } from './catalogue'
import { trails } from './trails'

/** Only verified, device-local bytes reach the game. No network fallback or remote scripts. */
export async function loadRide(
  id: SkiId,
  run: string | null,
  read: (name: string) => Promise<string>,
  signal: AbortSignal,
) {
  const links = new Map<string, string>()
  try {
    for (const file of ridePackage(id).files) {
      const bytes = toByteArray(await read(file.name))
      if (signal.aborted) throw Error('Cancelled')
      links.set(file.name, URL.createObjectURL(new Blob([bytes.slice()])))
    }
    const hill = await loadHill((name) => {
      const url = links.get(name)
      if (!url) throw Error('Missing data for this hill.')
      return url
    })
    const winter = joinWinterHill(hill, trails(id).items)
    const start = rideStart(winter, run)
    if (run && !winter.drawn(run).length) throw Error('This run has no simulator data.')
    return { hill, start }
  } finally {
    for (const url of links.values()) URL.revokeObjectURL(url)
  }
}
