import { Asset } from 'expo-asset'
import { File } from 'expo-file-system'
import tick from '../../../../public/media/spinner-wheel-tick.mp3'
import celebration from '../../../../public/media/spinner-wheel-celebration.mp3'

export type WheelSounds = { tick: string; celebration: string }

// Send only the bundled sounds to the isolated canvas. It has no file access.
async function audioData(source: number | string) {
  const asset = await Asset.fromModule(source).downloadAsync()
  if (!asset.localUri) throw Error('Wheel audio unavailable')
  return 'data:audio/mpeg;base64,' + (await new File(asset.localUri).base64())
}

let cached: Promise<WheelSounds> | undefined
export function wheelSounds() {
  return (cached ??= readSounds().catch((e) => {
    cached = undefined
    throw e
  }))
}

async function readSounds(): Promise<WheelSounds> {
  const [click, winner] = await Promise.all([audioData(tick), audioData(celebration)])
  return { tick: click, celebration: winner }
}
