import { skiDestinations, skiMaps, type SkiId, type SkiMapId } from '@/pages/dev-ski-hills/skiDestinations'
import pin from './packages.json'

export type { SkiId, SkiMapId }
export const skiEntry = {
  id: 'ski-hills',
  title: 'Ski Hills',
  summary: 'Trail maps and downhill simulator',
  tone: 'sky',
} as const
export const hills = Object.values(skiDestinations)
export type SkiDestination = (typeof skiMaps)[SkiMapId]
export const firstHill = hills[0].id
export function matchingHills(search: string) {
  const words = search.trim().toLowerCase().split(/\s+/)
  return Object.values(skiMaps).filter((h) => {
    const terms = h.ride
      ? skiEntry.summary + ' snowboard lifts runs'
      : 'trail maps cross country cross-country grooming online'
    const index = [skiEntry.title, terms, h.name, h.place].join(' ').toLowerCase()
    return words.every((word) => index.includes(word))
  })
}

export type SkiFile = { name: string; bytes: number; sha256: string }
export function hillCredits(id: SkiId) {
  return pin.credits[skiDestinations[id].ride.package]
}

export function ridePackage(id: SkiId) {
  const { ride, name } = skiDestinations[id]
  const files = Object.entries(pin.packages[ride.package]).map(([name, file]) => ({ name, ...file }))
  const bytes = files.reduce((sum, file) => sum + file.bytes, 0)
  const base =
    'https://raw.githubusercontent.com/ahzs645/hart-ski-hill/' + pin.revision + '/public/hills/' + ride.package + '/'
  return { id, name, files, bytes, base, revision: pin.revision }
}
export type RidePackage = ReturnType<typeof ridePackage>

/** Fail closed before a name from the DOM can reach the filesystem. */
export function rideFile(pack: RidePackage, name: string) {
  const file = pack.files.find((f) => f.name === name)
  if (!file) throw Error('Unknown hill file.')
  return file
}

export async function verifyBytes(file: SkiFile, bytes: Uint8Array, sha: (data: Uint8Array) => Promise<string>) {
  if (bytes.byteLength !== file.bytes || (await sha(bytes)) !== file.sha256)
    throw Error('Invalid hill data in ' + file.name + '.')
}

/** The caller publishes the staging directory only after all files have passed verification. */
export async function transferRide(
  pack: RidePackage,
  signal: AbortSignal,
  read: (url: string, signal: AbortSignal) => Promise<Uint8Array>,
  sha: (data: Uint8Array) => Promise<string>,
  write: (name: string, data: Uint8Array) => Promise<void>,
  progress: (fraction: number) => void,
) {
  let done = 0
  for (const file of pack.files) {
    if (signal.aborted) throw Error('Cancelled')
    const data = await read(pack.base + file.name, signal)
    await verifyBytes(file, data, sha)
    if (signal.aborted) throw Error('Cancelled')
    await write(file.name, data)
    if (signal.aborted) throw Error('Cancelled')
    done += file.bytes
    progress(done / pack.bytes)
  }
}
