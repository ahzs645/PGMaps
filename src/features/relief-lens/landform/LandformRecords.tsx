/** The public records near a point, a group per source: what each lists, its date, and how far off it is. */
import { Loader2 } from 'lucide-react'
import { ExternalLink } from '@/components/ui/text-button'
import { InlineAlert } from '@/components/ui/map-panels'
import { InfoTip } from '@/components/ui/info-tip'
import { LANDFORM_RECORD_SOURCES, type LandformRecord, type LandformRecordRead } from './records'

const distanceText = ({ distanceMeters, side }: LandformRecord) =>
  distanceMeters < 1 ? 'here' : `${Math.round(distanceMeters).toLocaleString('en-CA')} m${side ? ` ${side}` : ''}`

const reachText = (meters: number) => (meters >= 1000 ? `${meters / 1000} km` : `${meters} m`)

export function LandformRecords({
  reads,
  covered = true,
}: {
  /** The sources read so far; one not among them is still being read. */
  reads: readonly LandformRecordRead[]
  /** False where the records do not reach (`landformRecordsCover`). */
  covered?: boolean
}) {
  if (!covered) return <InlineAlert>Public records are only read inside British Columbia.</InlineAlert>
  return (
    <section aria-label="Public records nearby" className="space-y-1.5 border-t pt-2" data-testid="landform-records">
      <h4 className="flex items-center gap-1 text-xs font-semibold">
        Public records nearby
        <InfoTip label="About these records">
          What the province has on file close to this point. A record nearby does not mean it is what you are looking
          at. Archaeological sites are never listed: their locations are protected in British Columbia. If you think you
          have found one, leave it as it is and tell the Archaeology Branch.
        </InfoTip>
      </h4>
      <ul className="space-y-1.5">
        {LANDFORM_RECORD_SOURCES.map((source) => {
          const read = reads.find((entry) => entry.source.id === source.id)
          return (
            <li key={source.id}>
              <div className="flex items-center gap-1 text-2xs text-muted-foreground">
                <span className="font-medium">{source.label}</span>
                <InfoTip label={`About ${source.label.toLowerCase()}`}>
                  Searched within {reachText(source.reachMeters)}. {source.note} {source.credit}.{' '}
                  <ExternalLink href={source.page}>About the data</ExternalLink>
                </InfoTip>
                <Standing read={read} reachMeters={source.reachMeters} />
              </div>
              {read?.status === 'ready' && read.records.length > 0 && <Found read={read} />}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** What there is to say of a source with nothing to list, on the end of its own line. */
function Standing({ read, reachMeters }: { read: LandformRecordRead | undefined; reachMeters: number }) {
  if (!read)
    return (
      <span role="status" className="ml-auto flex items-center gap-1">
        <Loader2 className="size-3 animate-spin" aria-hidden /> Looking…
      </span>
    )
  if (read.status === 'failed')
    return (
      <span className="ml-auto shrink-0 text-warning">
        {read.reason === 'timeout' ? 'No answer in time' : 'Could not be read'}
      </span>
    )
  if (read.records.length) return null
  return <span className="ml-auto shrink-0">none within {reachText(reachMeters)}</span>
}

function Found({ read }: { read: Extract<LandformRecordRead, { status: 'ready' }> }) {
  return (
    <ul className="space-y-1">
      {read.records.map((record) => (
        <li key={record.title} className="leading-4">
          <div className="flex items-baseline justify-between gap-2">
            {record.url ? (
              <ExternalLink href={record.url} className="min-w-0 break-words">
                {record.title}
              </ExternalLink>
            ) : (
              <span className="min-w-0 break-words">{record.title}</span>
            )}
            <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">{distanceText(record)}</span>
          </div>
          {(record.detail || record.dated) && (
            <p className="text-2xs text-muted-foreground">
              {[record.detail, record.dated].filter(Boolean).join(' · ')}
            </p>
          )}
        </li>
      ))}
      {read.more > 0 && <li className="text-2xs text-muted-foreground">and {read.more} more a little further off</li>}
    </ul>
  )
}
