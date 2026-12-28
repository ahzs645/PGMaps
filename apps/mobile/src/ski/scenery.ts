import { Asset } from 'expo-asset'
import { File } from 'expo-file-system'
import { readCoverBox, readTreeInstances, ROOM_PER_TREE } from '@/pages/dev-ski-hills/forest'
import type { OpenHillFiles } from './storage'

/** The single trees in 3D, with the picture they are drawn from, which ships with the app. */
export async function standingForest(files: OpenHillFiles, dark: boolean) {
  const [bytes, atlas] = await Promise.all([files.bytes('trees.bin'), treePicture(dark)])
  const { instances, origin, perSquareMetre } = readTreeInstances(bytes)
  return {
    below: 'ski-boundary',
    origin: [...origin],
    density: perSquareMetre * ROOM_PER_TREE,
    instances: new Uint8Array(instances.buffer),
    atlas,
  }
}
async function treePicture(dark: boolean) {
  const asset = Asset.fromModule(
    dark ? require('../../assets/standing-trees-night.png') : require('../../assets/standing-trees.png'),
  )
  if (!asset.localUri) await asset.downloadAsync()
  if (!asset.localUri) throw Error('Missing the tree picture.')
  return new File(asset.localUri).bytes()
}

/** The snow and woods of the hill as one picture, so the cut runs show as cuts (`scripts/ski-hills/field-map-images.mjs`). */
export async function hillCover(files: OpenHillFiles) {
  const [bytes, day, night] = await Promise.all([
    files.bytes('trees.bin'),
    files.uri('cover-day.webp'),
    files.uri('cover-night.webp'),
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
