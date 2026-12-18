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

export async function readRideFile(id: SkiId, name: string) {
  const pack = ridePackage(id)
  const file = rideFile(pack, name)
  const bytes = await new File(folder(pack), file.name).bytes()
  await verifyBytes(file, bytes, sha256)
  return fromByteArray(bytes)
}

export async function saveRide(id: SkiId, signal: AbortSignal, progress: (fraction: number) => void) {
  const pack = ridePackage(id)
  const staging = new Directory(Paths.cache, 'ski-' + randomUUID())
  staging.create()
  let published = false
  try {
    await transferRide(
      pack,
      signal,
      async (url, signal) => {
        const response = await fetch(withBase(url), { signal })
        if (!response.ok) throw Error('Could not download hill data (' + response.status + ').')
        return new Uint8Array(await response.arrayBuffer())
      },
      sha256,
      (name, bytes) => new File(staging, name).write(bytes),
      progress,
    )
    if (signal.aborted) return
    root().create({ idempotent: true, intermediates: true })
    removeRide(id)
    await staging.move(folder(pack))
    published = true
  } finally {
    // Directory.move also changes the URI of the Directory instance.
    if (!published && staging.exists) staging.delete()
  }
}
