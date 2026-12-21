import { parcelLineage, parcelRecordConflict } from './parcelLineage'
import type { ParcelRecordFeed, LegalParcel } from './parcelRecords'

export function recordKeys(
  pid: string | null,
  address: string,
  cityParcel?: { addresses: string[]; legal: LegalParcel | null },
) {
  const legal = [cityParcel?.legal, parcelLineage(pid)?.earlierLegal].filter((item) => item != null)
  const addresses = [address, ...(cityParcel?.addresses ?? [])]
  return { legal, addresses }
}

export function parcelEvents(pid: string | null, feeds: ParcelRecordFeed[]) {
  return feeds.flatMap((feed) =>
    feed.records.flatMap((record) => {
      const conflict = parcelRecordConflict(pid, record)
      const events = record.events.length ? record.events : [{ label: 'Date unavailable', date: null }]
      const mostRecent = record.events.filter((event) => event.label !== 'Expiry listed').at(-1) ?? events[0]
      return events.map((event) => ({
        id: `${record.kind}-${record.id}-${event.label}`,
        date: event.date,
        record,
        event,
        conflict: event === mostRecent ? conflict : undefined,
      }))
    }),
  )
}
