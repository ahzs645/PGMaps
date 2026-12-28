import type { Shape } from '@/lib/geo/albersOverlay'
import {
  compareParcelLayers,
  historicalExhibit,
  observedParcelExtent,
  parcelArchive,
  readLiveComparison,
  type ParcelObservation,
} from '@/maps/bcassessment/bylaws/parcelComparisonCore'
import { boundsOf, extentsIntersect, type CityFeature, type Extent } from '@/maps/bcassessment/bylaws/cityLayers'
import { screenParcel, type ParcelScreen } from '@/maps/bcassessment/bylaws/screen'
import { readCivicCandidates, readParcelRecords } from '@/maps/bcassessment/bylaws/parcelRecords'
import { recordKeys, parcelEvents } from '@/maps/bcassessment/bylaws/parcelEvents'
import { reader, yieldToNavigation, type Reader } from '../maps/source'

export type Site = { geometry: Shape; pid: string | null }
export type DatedPair = Site & { from: ParcelObservation | 'exhibit'; to: ParcelObservation | 'live' }
const archive = parcelArchive(<T>(path: string, signal: AbortSignal) => reader(signal).json<T>(path), 0)
export const cityDates = (r: Reader) => archive.readParcelObservations(r.signal)
export const checkParcel = (r: Reader, input: Site) => screenParcel(input, r.signal)

/** Retain only the neighbourhood needed by the shared comparison, never two
 * complete City snapshots. Each date uses the extent of the older lots so
 * daughters beyond the selected footprint still count in a subdivision. */
async function near(rows: CityFeature[], extent: Extent, signal: AbortSignal) {
  const local: CityFeature[] = []
  for (let i = 0; i < rows.length; i++) {
    if (i % 1024 === 0) await yieldToNavigation(signal)
    if (rows[i].geometry && extentsIntersect(boundsOf(rows[i].geometry), extent)) local.push(rows[i])
  }
  return local
}
async function observation(entry: ParcelObservation, extent: Extent, signal: AbortSignal) {
  const layer = await archive.readObservation(entry, signal)
  const parcels = await near(layer.parcels, extent, signal)
  return { ...layer, parcels }
}
export async function compareDates({ signal }: Reader, { from, to, geometry, pid }: DatedPair) {
  if (from !== 'exhibit' && to !== 'live' && from.observedAt > to.observedAt) throw Error('Choose a later end date.')
  const before = from === 'exhibit' ? historicalExhibit(pid) : await observation(from, boundsOf(geometry), signal)
  if (!before) throw Error('No reviewed exhibit for this parcel.')
  const extent = observedParcelExtent(before, geometry, pid)
  const after = to === 'live' ? await readLiveComparison(extent, signal) : await observation(to, extent, signal)
  if (signal.aborted) throw Error('Cancelled')
  return compareParcelLayers(before, after, geometry, pid)
}

export async function datedRecords(
  { signal }: Reader,
  { pid, address, city }: { pid: string | null; address: string; city?: ParcelScreen['cityParcel'] },
) {
  const { addresses, legal } = recordKeys(pid, address, city)
  const [feeds, candidates] = await Promise.all([
    readParcelRecords(addresses, legal, signal),
    readCivicCandidates(addresses, signal).catch(() => null),
  ])
  return { feeds, candidates, events: parcelEvents(pid, feeds) }
}
