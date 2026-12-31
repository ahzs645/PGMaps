import { useRead } from '@/lib/state/web/hooks'
import type { ArchiveFrame } from '..'
import { buildingArchiveRead, noBuildingArchive } from './archive'
import { corridorData } from '../../../corridorData'

const url = corridorData('city-8km/history/odb-v3.json')

/** Only mount the data read while the earlier building edition is requested. */
export function useBuildingArchive(enabled: boolean, { origin, bounds }: ArchiveFrame) {
  return useRead(enabled ? buildingArchiveRead({ url, origin, bounds }) : noBuildingArchive)
}
