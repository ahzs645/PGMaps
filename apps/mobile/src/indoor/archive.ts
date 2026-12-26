import { Asset } from 'expo-asset'
import { File } from 'expo-file-system'
import { CryptoDigestAlgorithm, digest } from 'expo-crypto'
import { fromByteArray } from 'base64-js'
import type { Floor } from '@/pages/dev-indoor-maps/campus'
import basement from '@/pages/dev-indoor-maps/floor-details-B.bin'
import first from '@/pages/dev-indoor-maps/floor-details-1.bin'
import second from '@/pages/dev-indoor-maps/floor-details-2.bin'
import third from '@/pages/dev-indoor-maps/floor-details-3.bin'
import fourth from '@/pages/dev-indoor-maps/floor-details-4.bin'
import ground from '@/pages/dev-indoor-maps/campus-ground.bin'
import statistics from '@/pages/dev-indoor-maps/campus-stats.bin'
import pin from '@/pages/dev-indoor-maps/visitor.json'
import archive from '../../../../scripts/indoor-maps/visitor.zip'

// This is a bundled, version-pinned application asset, never a user import.
// Check the same bytes that cross into the isolated renderer.
async function bundled(id: number) {
  const asset = await Asset.fromModule(id).downloadAsync()
  if (!asset.localUri) throw Error('Campus drawings unavailable.')
  return new File(asset.localUri).bytes()
}

const details = { B: basement, '1': first, '2': second, '3': third, '4': fourth }

export async function loadDetails(floor: Floor) {
  return fromByteArray(await bundled(details[floor]))
}

export async function loadGround() {
  return fromByteArray(await bundled(ground))
}

/** What lies round each hallway, for the plain steps. */
export async function loadSteps() {
  return fromByteArray(await bundled(statistics))
}

export async function loadVisitor() {
  const bytes = await bundled(archive)
  const hash = new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, bytes))
  if (Array.from(hash, (n) => n.toString(16).padStart(2, '0')).join('') !== pin.sha256)
    throw Error('The UNBC visitor package does not match this app.')
  return fromByteArray(bytes)
}
