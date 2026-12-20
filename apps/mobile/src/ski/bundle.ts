import { Asset } from 'expo-asset'
import { File } from 'expo-file-system'
import { fillTreeInstances, readForest, ROOM_PER_TREE, TREE_FLOATS } from '@/pages/dev-ski-hills/forest'
import type { SkiId } from './catalogue'

// Metro resolves this generated index to asset references. Release builds
// carry the bytes inside the app. In development Metro supplies them.
const assets = () => require('pgmaps-ski-assets') as Record<SkiId, Record<string, number>>
async function localUri(module: number) {
  const asset = Asset.fromModule(module)
  if (!asset.localUri) await asset.downloadAsync()
  if (!asset.localUri) throw Error('Missing bundled hill data.')
  return asset.localUri
}
export const elevationUri = (id: SkiId) => localUri(assets()[id].elevation)
export async function hillBytes(id: SkiId, name: string) {
  return new File(await localUri(assets()[id][name])).bytes()
}
export async function standingForest(id: SkiId) {
  const [bytes, atlas] = await Promise.all([
    hillBytes(id, 'trees'),
    localUri(require('../../assets/standing-trees.png')).then((uri) => new File(uri).bytes()),
  ])
  const forest = readForest(bytes.slice().buffer)
  const instances = new Float32Array(forest.count * TREE_FLOATS)
  fillTreeInstances(forest, instances)
  return {
    below: 'ski-boundary',
    origin: [...forest.origin],
    density: forest.perSquareMetre * ROOM_PER_TREE,
    instances: new Uint8Array(instances.buffer),
    atlas,
  }
}
