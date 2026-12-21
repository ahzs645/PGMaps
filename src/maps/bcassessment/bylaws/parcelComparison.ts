import { fetchJson } from '@/lib/fetchJson'
import { parcelArchive } from './parcelComparisonCore'

export * from './parcelComparisonCore'
export const { readParcelObservations, readObservation } = parcelArchive(fetchJson, 4)
