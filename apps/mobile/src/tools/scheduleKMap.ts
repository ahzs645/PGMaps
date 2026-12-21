import bundledScheduleK from '../../../../packages/legal-rules/spatial/prince-george-schedule-k.geojson.gz'
import { Asset } from 'expo-asset'
import { File } from 'expo-file-system'
import { strFromU8 } from 'fflate'
import { inflate } from '../maps/source'

/** The same compressed map sheets as the browser. Metro carries the binary
 * as an asset and we only decompress it after opening a parcel review. */
export async function scheduleKMap<T>(signal: AbortSignal): Promise<T> {
  const asset = Asset.fromModule(bundledScheduleK)
  if (!asset.localUri) await asset.downloadAsync()
  if (!asset.localUri || signal.aborted) throw Error('Schedule K unavailable.')
  const bytes = await new File(asset.localUri).bytes()
  return JSON.parse(strFromU8(await inflate(bytes, signal)))
}
