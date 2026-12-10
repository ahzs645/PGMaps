import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ZONING_EXHIBITS } from './zoningExhibits'

type ReviewRow = {
  number: string
  subject: string
  adopted: string
  status: string
  attachments: { id: string; meetingDate: string }[]
}

const missing: Record<string, string> = {
  'native map candidate': 'Confirm which map features are the adopted change.',
  'scan or ambiguous map': 'Register the exhibit and verify its scope against a historical legal parcel.',
  'bylaw attachment located': 'Find a usable appendix in an alternate copy or the meeting packet.',
  'no original bylaw attachment found': 'Find the original adopted bylaw and exhibit.',
}
const unresolvedStatuses = new Set(Object.keys(missing))
const nativeReview: Record<string, string> = {
  '9564':
    'Identify the exact 4.7 ha RM3 and 0.8 ha RS2 areas. The native layers expose basemap linework, and the exhibit shows several detached pieces.',
  '9552':
    'Separate three changed hatch groups from the retained areas. The native layers expose parcel linework and the full map frame.',
  '9519':
    'Identify the RM9 and AG change fills across several former zones. The embedded layer mixes the changed fills with retained-area fills and hatch geometry.',
}

export function AmendmentReviewList({ year }: { year: string }) {
  const [data, setData] = useState<ReviewRow[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [find, setFind] = useState('')
  const [limit, setLimit] = useState(20)
  const years = (data ?? []).filter(
    (row) =>
      (year === 'all' || row.adopted.startsWith(year)) &&
      `${row.number} ${row.subject}`.toUpperCase().includes(find.trim().toUpperCase()),
  )
  return (
    <details
      onToggle={({ currentTarget }) => {
        if (currentTarget.open && !data) {
          void import('../../../../docs/research/prince-george-bylaws/zoning-exhibits-audit.json')
            .then(({ inventory }) =>
              setData(
                inventory
                  .filter(({ status }) => unresolvedStatuses.has(status))
                  .sort(
                    (a, b) => Number(b.status === 'native map candidate') - Number(a.status === 'native map candidate'),
                  ),
              ),
            )
            .catch(() => setFailed(true))
        }
      }}
    >
      <summary className="cursor-pointer font-semibold">Amendment map review list</summary>
      {failed && (
        <p>
          Review list unavailable.{' '}
          <a
            className="text-primary underline"
            href="https://github.com/ahzs645/PGMaps/blob/main/docs/research/prince-george-bylaws/zoning-exhibits-audit.json"
          >
            Source inventory
          </a>
        </p>
      )}
      {!failed && !data && <p role="status">Loading review list…</p>}
      {data && (
        <div className="mt-2 space-y-2">
          <p>
            {years.length} unresolved amendments in this selection.{' '}
            {new Set(ZONING_EXHIBITS.map(({ number }) => number)).size} bylaws have compared footprints.
          </p>
          <p>
            City GIS baseline checked December 9, 2026 · November 30, 2026 zoning consolidation.{' '}
            <a
              className="text-primary underline"
              href="https://github.com/ahzs645/PGMaps/actions/workflows/checks.yml?query=event%3Aschedule"
              target="_blank"
              rel="noreferrer"
            >
              Scheduled source checks
            </a>
          </p>
          <label className="flex flex-wrap items-center gap-2">
            Bylaw number or address
            <input
              value={find}
              className="rounded border bg-background px-2 py-1"
              onChange={({ target }) => {
                setFind(target.value)
                setLimit(20)
              }}
            />
          </label>
          <ul className="space-y-2">
            {years.slice(0, limit).map((row) => {
              const attachment =
                row.attachments.find(({ meetingDate }) => meetingDate === row.adopted) ?? row.attachments.at(-1)
              return (
                <li key={row.number} className="border-t pt-1">
                  <p className="font-medium">
                    Bylaw {row.number} · {row.subject || row.adopted}
                  </p>
                  <p>{nativeReview[row.number] ?? missing[row.status]}</p>
                  {attachment && (
                    <a
                      className="text-primary underline"
                      href={`https://pub-princegeorge.escribemeetings.com/filestream.ashx?DocumentId=${attachment.id}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Council attachment
                    </a>
                  )}
                </li>
              )
            })}
          </ul>
          {years.length > limit && (
            <Button variant="outline" size="sm" onClick={() => setLimit((value) => value + 20)}>
              Show more
            </Button>
          )}
        </div>
      )}
    </details>
  )
}
