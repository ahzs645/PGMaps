import { useEffect, useState, type ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { parcelLineage, parcelRecordConflict } from './parcelLineage'
import {
  readCivicCandidates,
  readParcelRecords,
  type CivicParcelCandidate,
  type LegalParcel,
  type ParcelRecordFeed,
} from './parcelRecords'

const displayDate = new Intl.DateTimeFormat('en-CA', { dateStyle: 'medium', timeZone: 'UTC' })
const sourceDate = new Intl.DateTimeFormat('en-CA', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/Vancouver',
})
const pidLabel = (pid: string) => pid.replace(/^(\d{3})(\d{3})(\d{3})$/, '$1-$2-$3')

export type DatedTimelineItem = { id: string; date: string | null; content: ReactNode }

export function ParcelTimeline({
  enabled,
  pid,
  address,
  cityParcel,
  amendments,
}: {
  enabled: boolean
  pid: string | null
  address: string
  cityParcel?: { addresses: string[]; legal: LegalParcel | null }
  amendments: DatedTimelineItem[]
}) {
  const lineage = parcelLineage(pid)
  const [feeds, setFeeds] = useState<ParcelRecordFeed[]>([])
  const [retry, setRetry] = useState(0)
  const [civic, setCivic] = useState<CivicParcelCandidate[] | 'unavailable' | null>(null)

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const legal = [cityParcel?.legal, parcelLineage(pid)?.earlierLegal].filter((item) => item != null)
    const addresses = [address, ...(cityParcel?.addresses ?? [])]
    void readCivicCandidates(addresses, controller.signal).then(
      (candidates) => {
        if (!controller.signal.aborted) setCivic(candidates)
      },
      () => {
        if (!controller.signal.aborted) setCivic('unavailable')
      },
    )
    void readParcelRecords(addresses, legal, controller.signal).then((result) => {
      if (!controller.signal.aborted) setFeeds(result)
    })
    return () => controller.abort()
  }, [address, cityParcel, enabled, pid, retry])

  const cityRecords = feeds.flatMap((feed) =>
    feed.records.flatMap((record): DatedTimelineItem[] => {
      const conflict = parcelRecordConflict(pid, record)
      const events = record.events.length ? record.events : [{ label: 'Date unavailable', date: null }]
      const mostRecent = record.events.filter((event) => event.label !== 'Expiry listed').at(-1) ?? events[0]
      return events.map(
        (event): DatedTimelineItem => ({
          id: `${record.kind}-${record.id}-${event.label}`,
          date: event.date,
          content: (
            <>
              <p>
                <span className="font-medium">{record.id}</span> · {record.type}
                {record.status && ` · ${record.status}`}
              </p>
              <p>
                {record.basis === 'legal-description'
                  ? 'Legal description match'
                  : 'Civic address match · verify parcel'}
                {record.address && ` · ${record.address}`}
              </p>
              <p>
                {event.label}
                {event.date && ` ${displayDate.format(new Date(event.date))}`}
              </p>
              <a className="text-primary underline" href={record.source.url} target="_blank" rel="noreferrer">
                {record.source.label}
              </a>
              {conflict && event === mostRecent && (
                <div className="space-y-1">
                  <Badge tone="warning">Review required</Badge>
                  <p>{conflict.detail}</p>
                  <a className="text-primary underline" href={conflict.source.url} target="_blank" rel="noreferrer">
                    {conflict.source.label}
                  </a>
                </div>
              )}
            </>
          ),
        }),
      )
    }),
  )
  const items = [...amendments, ...cityRecords].sort(
    (a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.id.localeCompare(b.id),
  )
  return (
    <section aria-label="Dated parcel timeline" className="space-y-2">
      {lineage && (
        <div className="space-y-1 rounded border p-2">
          <p className="font-semibold">Earlier lot and current parcels</p>
          <p>{lineage.earlier}</p>
          <p>Current PIDs · {lineage.current.map(pidLabel).join(', ')}</p>
          <p>{lineage.finding}</p>
          <p className="flex flex-wrap gap-x-3">
            {lineage.sources.map(({ label, url }) => (
              <a key={url} className="text-primary underline" href={url} target="_blank" rel="noreferrer">
                {label}
              </a>
            ))}
          </p>
        </div>
      )}
      <h4 className="font-semibold">Parcel timeline</h4>
      {civic === 'unavailable' && <p>City civic parcel lookup unavailable.</p>}
      {Array.isArray(civic) && civic.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium">
            City civic matches · {civic.length} {civic.length === 1 ? 'parcel' : 'candidate parcels'}
          </summary>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            {civic.map(({ pid: candidate, aliases, match }) => (
              <li key={candidate}>
                {pidLabel(candidate)} · {match} · {aliases.join(', ')}
              </li>
            ))}
          </ul>
          {civic.length > 1 && <p>Review required · verify the permit’s PID or legal description.</p>}
        </details>
      )}
      {enabled && !feeds.length && <p role="status">Reading City permit, planning and subdivision records…</p>}
      {!!feeds.length && (
        <div className="space-y-1">
          {feeds.map(({ kind, label, source, status, version, readAt, records }) => (
            <p key={kind}>
              <a className="text-primary underline" href={source} target="_blank" rel="noreferrer">
                {label}
              </a>
              {' · '}
              {status === 'read'
                ? `${records.length} matched · checked ${sourceDate.format(new Date(readAt))}`
                : status === 'no-key'
                  ? 'No usable parcel search key'
                  : 'Source unavailable'}
              {status === 'read' &&
                (version ? ` · source edit ${sourceDate.format(new Date(version))}` : ' · source version unavailable')}
            </p>
          ))}
          {feeds.some(({ status }) => status === 'unavailable') && (
            <button
              type="button"
              className="text-primary underline"
              onClick={() => {
                setFeeds([])
                setRetry((value) => value + 1)
              }}
            >
              Retry City records
            </button>
          )}
        </div>
      )}
      {!!items.length && (
        <ol className="space-y-2">
          {items.map(({ id, content }) => (
            <li key={id} className="space-y-1 border-t pt-2">
              {content}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
