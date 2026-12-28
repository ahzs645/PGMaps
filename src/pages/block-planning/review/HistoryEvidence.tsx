import { EvidencePanel } from './EvidencePanel'
import { BookOpen, MapPinned } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { LAYER_DATING_LABELS } from '@/lib/legal/groundAsOf'
import { instrumentOf } from '@/lib/legal/review/caseEdits'
import { dateCoverage, dateCoverageText, moveToRelease } from '@/lib/legal/review/releaseHistory'
import { REVIEW_SCOPES } from '@/lib/legal/review/scopes'
import { usePanelRead } from '@/lib/state/web/hooks'
import { releaseKey, type Pack } from '../../../../packages/legal-rules/src/contract'
import { groundReadCurrent, groundReadFor, type GroundRead } from '../ground/record'
import type { Block, Plan } from '../plan'
import { historyGroundAtom, type GroundReadState } from '../state/ground'
import { currentBlockRead } from './LandOffers'
import type { HistoryEntry } from './history'
import { historyCatalogue, matchesEvent } from './historyGround'
import { localDayOf } from '@/lib/localDay'

const idle: GroundReadState = { status: 'idle' }

function MapResults({ read }: { read: GroundRead }) {
  return (
    <div className="space-y-2" data-testid="history-map-results">
      <p>
        DataBC read on {read.readOn} · {read.footprintHa.toFixed(2)} ha. Cancelled titles and older ownership may be
        missing. An empty result cannot establish historical absence.
      </p>
      <ul className="divide-y divide-border rounded-lg border border-border bg-background px-3">
        {historyCatalogue.layers.map((layer) => {
          const timing = read.asOf?.layers.find((l) => l.layer === layer.id)
          const instruments = historyCatalogue.instruments.filter((i) => i.layer === layer.id)
          const rows = instruments.length
            ? instruments.map((i) => read.instruments.find((r) => r.instrument === i.id))
            : [read.context?.find((r) => r.layer === layer.id)]
          const incomplete = rows.some((r) => r?.status !== 'read')
          const hits = rows.flatMap((r, i) =>
            r && r.status === 'read' && r.coveredHa > 0 ? [{ row: r, label: instruments[i]?.label }] : [],
          )
          const slivers = rows.reduce((n, r) => n + (r?.slivers?.length ?? 0), 0)
          return (
            <li className="space-y-1 py-2" key={layer.id}>
              <p className="font-medium text-foreground">{layer.title}</p>
              <p className="text-info-foreground">{timing ? LAYER_DATING_LABELS[timing.dating] : 'Current map only'}</p>
              {incomplete && <p className="text-warning-foreground">Incomplete layer · verify separately</p>}
              {!incomplete && !hits.length && <p>No mapped overlap</p>}
              {hits.map(({ row, label }) => (
                <EvidencePanel
                  key={label ?? layer.id}
                  title={
                    <>
                      {label ?? 'Overlap'} · {row.coveredHa.toFixed(2)} ha
                    </>
                  }
                >
                  <ul className="max-h-36 overflow-auto break-words pl-3">
                    {row.features.map((feature, i) => (
                      <li key={i}>
                        {feature.id} · {feature.name} · {feature.overlapHa.toFixed(2)} ha
                      </li>
                    ))}
                  </ul>
                </EvidencePanel>
              ))}
              {!!slivers && <p>Boundary touches excluded · {slivers}</p>}
              {!!timing?.later.length && <p>Records starting after this date excluded · {timing.later.length}</p>}
              {!!timing?.ended && <p>Earlier expired records excluded · {timing.ended}</p>}
              {!!timing?.undated && <p className="text-warning-foreground">Records without dates · {timing.undated}</p>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function MapEvidence({ plan, block, entry }: { plan: Plan; block: Block; entry: HistoryEntry }) {
  const { state, start, cancel } = usePanelRead(historyGroundAtom, idle)
  const date = entry.review.date
  const read =
    entry.ground && matchesEvent(entry, entry.ground) && groundReadCurrent(plan, entry.ground)
      ? entry.ground
      : currentBlockRead({ plan, ...entry })
  return (
    <EvidencePanel
      icon={<MapPinned className="size-4 shrink-0 text-info" />}
      title={
        <span className="flex flex-col gap-0.5 text-left sm:flex-row sm:items-center sm:gap-2">
          <strong>Map evidence</strong>
          <span className="font-normal text-foreground/75">
            {read ? 'Leads read ' + read.readOn : 'Land, licences and mineral titles'}
          </span>
        </span>
      }
    >
      <div className="space-y-2">
        <p>
          Check this footprint against seven DataBC layers for {date}. A layer may only show current records. These
          leads leave the legal answers unchanged.
        </p>
        {state.status === 'reading' ? (
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={cancel}>
              Cancel
            </Button>
            <span role="status">
              {state.stage?.kind === 'layer'
                ? `Reading layers · ${state.stage.done} of ${state.stage.total}`
                : 'Reading layers…'}
            </span>
          </div>
        ) : (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              start({
                plan,
                block,
                schedule: entry.schedule,
                event: entry,
                asOf: groundReadFor(date, localDayOf()),
              })
            }
          >
            <MapPinned className="size-4" />
            {read ? 'Refresh map evidence' : 'Read map evidence'}
          </Button>
        )}
        {state.status === 'failed' && (
          <p role="alert" className="text-warning-foreground">
            {state.error}
          </p>
        )}
        {read && <MapResults read={read} />}
        <p>
          <strong>Check the records.</strong> Confirm title, the licence holder and woodlot plan, and any mine permit or
          timber authority in force on this date.
        </p>
        <p>
          <strong>Forest operations plans.</strong> Check the designated forest landscape area, approved plan,
          amendments and annual schedule. These layers cannot establish plan approval.
        </p>
      </div>
    </EvidencePanel>
  )
}

/** Out-of-window saved selections and genuinely missing law need different remedies. */
export function HistoryEvidence({
  plan,
  block,
  entry,
  library,
  save,
}: {
  plan: Plan
  block: Block
  entry: HistoryEntry
  library: Pack[]
  save: (entry: HistoryEntry) => void
}) {
  const { review } = entry
  const issues = review.selected.flatMap((key) => {
    const status = dateCoverage(review.date, instrumentOf(key), key, REVIEW_SCOPES.block.releases, library)
    return status.kind === 'covered'
      ? []
      : [{ key, status, label: library.find((p) => releaseKey(p) === key)?.title ?? key }]
  })
  const available = issues.flatMap(({ status }) => (status.kind === 'other' ? [status.holds] : []))
  const missing = issues.length - available.length
  return (
    <>
      {issues.length ? (
        <EvidencePanel
          icon={<BookOpen className="size-4 shrink-0 text-info" />}
          title={
            <>
              {missing > 0 && (
                <Badge tone="warning">
                  {missing} {missing === 1 ? 'gap' : 'gaps'} in dated law
                </Badge>
              )}
              {available.length > 0 && (
                <Badge tone="info">
                  {available.length} dated {available.length === 1 ? 'release' : 'releases'} available
                </Badge>
              )}
            </>
          }
        >
          <p>
            These rules are unassessed for {review.date}. Date coverage tells you which legal texts are on file.
            Applicability depends on the block and its records.
          </p>
          <ul className="space-y-2">
            {issues.map(({ key, status, label }) => (
              <li key={key}>
                <strong className="block">{label}</strong>
                {status.kind === 'unused'
                  ? 'Selected release missing from the library.'
                  : status.kind === 'other'
                    ? `Release ${status.holds.version} covers this date.`
                    : dateCoverageText(status, review.date)}
              </li>
            ))}
          </ul>
          {available.length > 0 && (
            <>
              <p>Switch this event only. Equivalent answers carry over. Review the claims again.</p>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  save({ ...entry, review: available.reduce((r, pack) => moveToRelease(r, pack, library), review) })
                }
              >
                Use dated releases
              </Button>
            </>
          )}
        </EvidencePanel>
      ) : (
        <Badge tone="info">
          {review.selected.length ? 'Selected releases cover this date' : 'No releases selected'}
        </Badge>
      )}
      <MapEvidence plan={plan} block={block} entry={entry} />
    </>
  )
}
