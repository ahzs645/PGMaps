import { fromByteArray } from 'base64-js'
import { digest, CryptoDigestAlgorithm, randomUUID } from 'expo-crypto'
import { Directory, File, Paths } from 'expo-file-system'
import { fetch } from 'expo/fetch'
import { withBase } from '../maps/source'
import { hills, rideFile, ridePackage, transferRide, verifyBytes, type RidePackage, type SkiId } from './catalogue'

const root = () => new Directory(Paths.document, 'ski-hills')
const folder = (pack: RidePackage) => new Directory(root(), pack.id + '-' + pack.revision)

async function sha256(data: Uint8Array) {
  const hash = await digest(CryptoDigestAlgorithm.SHA256, data.slice())
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('')
}

export function savedRides() {
  if (!root().exists) return []
  return hills
    .map((h) => ridePackage(h.id))
    .filter((pack) => {
      const dir = folder(pack)
      return (
        dir.exists &&
        pack.files.every((f) => {
          const file = new File(dir, f.name)
          return file.exists && file.size === f.bytes
        })
      )
    })
}

export function removeRide(id: SkiId) {
  const dir = folder(ridePackage(id))
  if (dir.exists) dir.delete()
}

async function fetchHillData(url: string, signal: AbortSignal): Promise<Uint8Array> {
  const response = await fetch(withBase(url), { signal })
  if (!response.ok) throw Error('Could not load hill data (' + response.status + ').')
  return new Uint8Array(await response.arrayBuffer())
}

export type RideSource = 'bundled' | 'online' | 'saved'

/** One open hill. Repeat rides and an optional save reuse only verified files.
 * Changing hills or closing the map releases them without creating a download. */
export function openRideFiles(id: SkiId) {
  const pack = ridePackage(id)
  const online = new Map<string, Uint8Array>()
  async function readBytes(name: string, source: RideSource, signal: AbortSignal) {
    const file = rideFile(pack, name)
    if (signal.aborted) throw Error('Cancelled')
    const url = pack.base + file.name
    const cached = source === 'online' && online.get(url)
    if (cached) return cached
    const bytes =
      source === 'bundled'
        ? await (await import('./bundle')).hillBytes(id, file.name)
        : source === 'saved'
          ? await new File(folder(pack), file.name).bytes()
          : await fetchHillData(url, signal)
    await verifyBytes(file, bytes, sha256)
    if (signal.aborted) throw Error('Cancelled')
    if (source === 'online') online.set(url, bytes)
    return bytes
  }
  async function read(name: string, source: RideSource, signal: AbortSignal) {
    return fromByteArray(await readBytes(name, source, signal))
  }
  async function save(signal: AbortSignal, progress: (fraction: number) => void) {
    await saveRide(pack, signal, progress, async (url, signal) => online.get(url) ?? fetchHillData(url, signal))
    if (!signal.aborted) online.clear()
  }
  return { pack, read, readBytes, save }
}
export type RideFiles = ReturnType<typeof openRideFiles>

async function saveRide(
  pack: RidePackage,
  signal: AbortSignal,
  progress: (fraction: number) => void,
  read: typeof fetchHillData,
) {
  const staging = new Directory(Paths.cache, 'ski-' + randomUUID())
  staging.create()
  let published = false
  try {
    await transferRide(pack, signal, read, sha256, (name, bytes) => new File(staging, name).write(bytes), progress)
    if (signal.aborted) return
    root().create({ idempotent: true, intermediates: true })
    removeRide(pack.id)
    await staging.move(folder(pack))
    published = true
  } finally {
    // Directory.move also changes the URI of the Directory instance.
    if (!published && staging.exists) staging.delete()
  }
}
