import { Asset } from 'expo-asset'
import { File } from 'expo-file-system'
import { readCoverBox, readTreeInstances, ROOM_PER_TREE } from '@/pages/dev-ski-hills/forest'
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
export async function standingForest(id: SkiId, dark: boolean) {
  const [bytes, atlas] = await Promise.all([
    hillBytes(id, 'trees'),
    localUri(dark ? require('../../assets/standing-trees-night.png') : require('../../assets/standing-trees.png')).then(
      (uri) => new File(uri).bytes(),
    ),
  ])
  const { instances, origin, perSquareMetre } = readTreeInstances(bytes)
  return {
    below: 'ski-boundary',
    origin: [...origin],
    density: perSquareMetre * ROOM_PER_TREE,
    instances: new Uint8Array(instances.buffer),
    atlas,
  }
}

const covers: Record<SkiId, { day: number; night: number }> = {
  troll: {
    day: require('../../assets/ski/cover-troll.webp'),
    night: require('../../assets/ski/cover-troll-night.webp'),
  },
  hart: { day: require('../../assets/ski/cover-hart.webp'), night: require('../../assets/ski/cover-hart-night.webp') },
  revelstoke: {
    day: require('../../assets/ski/cover-revelstoke.webp'),
    night: require('../../assets/ski/cover-revelstoke-night.webp'),
  },
}
/** The snow and woods of the hill as one picture, so the cut runs show as cuts (`scripts/ski-hills/field-map-images.mjs`). */
export async function hillCover(id: SkiId) {
  const [bytes, day, night] = await Promise.all([
    hillBytes(id, 'trees'),
    localUri(covers[id].day),
    localUri(covers[id].night),
  ])
  const [west, south, east, north] = readCoverBox(bytes)
  const coordinates: [[number, number], [number, number], [number, number], [number, number]] = [
    [west, north],
    [east, north],
    [east, south],
    [west, south],
  ]
  return { coordinates, day, night }
}

/** The pictures the trail layers name, drawn by the website's code (`mapSigns.ts`). */
export const mapSigns = {
  'ski-easy': require('../../assets/ski/ski-easy.png'),
  'ski-intermediate': require('../../assets/ski/ski-intermediate.png'),
  'ski-advanced': require('../../assets/ski/ski-advanced.png'),
  'ski-expert': require('../../assets/ski/ski-expert.png'),
  'ski-none': require('../../assets/ski/ski-none.png'),
  'ski-closed-easy': require('../../assets/ski/ski-closed-easy.png'),
  'ski-closed-intermediate': require('../../assets/ski/ski-closed-intermediate.png'),
  'ski-closed-advanced': require('../../assets/ski/ski-closed-advanced.png'),
  'ski-closed-expert': require('../../assets/ski/ski-closed-expert.png'),
  'ski-closed-none': require('../../assets/ski/ski-closed-none.png'),
  'ski-boundary-plain': require('../../assets/ski/ski-boundary-plain.png'),
  'ski-boundary-not-patrolled': require('../../assets/ski/ski-boundary-not-patrolled.png'),
  'ski-arrow': require('../../assets/ski/ski-arrow.png'),
  'ski-lift-bar': require('../../assets/ski/ski-lift-bar.png'),
  'ski-station-on': require('../../assets/ski/ski-station-on.png'),
  'ski-station-off': require('../../assets/ski/ski-station-off.png'),
} as Record<string, number>
