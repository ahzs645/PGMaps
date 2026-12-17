import { Asset } from 'expo-asset'
import { File } from 'expo-file-system'
import { CryptoDigestAlgorithm, digest } from 'expo-crypto'
import { fromByteArray } from 'base64-js'
import pin from '@/pages/dev-indoor-maps/visitor.json'
import archive from '../../../../scripts/indoor-maps/visitor.zip'

// This is a bundled, version-pinned application asset, never a user import.
// Check the same bytes that cross into the isolated renderer.
export async function loadVisitor() {
  const asset = await Asset.fromModule(archive).downloadAsync()
  if (!asset.localUri) throw Error('Campus drawings unavailable.')
  const bytes = await new File(asset.localUri).bytes()
  const hash = new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, bytes))
  if (Array.from(hash, (n) => n.toString(16).padStart(2, '0')).join('') !== pin.sha256)
    throw Error('The UNBC visitor package does not match this app.')
  return fromByteArray(bytes)
}
