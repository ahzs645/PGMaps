import { Link } from 'react-router-dom'
import { ProvisionLink } from '@/components/legal/ProvisionPreview'
import { watershedReview } from './watershedReview'
import { Button } from '@/components/ui/button'
import { CalculationTable } from '@/components/ui/calculation-results'
import { CopyButton } from '@/components/ui/copy-button'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import {
  ACTIVITIES,
  ACTIVITY_LABELS,
  BINDS_LABELS,
  groundInstrument,
  groundLayer,
  REACH_LABELS,
  type GroundInstrument,
  type ReachCell,
} from '@/lib/legal/groundInstruments'
import profile from '../../../../packages/legal-rules/forestry-profile.json'
import type { Pack } from '../../../../packages/legal-rules/src/contract'
import type { Block, Plan } from '../plan'
import type { GroundStage } from './groundRead'
import { NO_OBLIGATION_CATEGORIES, precedentSummary } from './precedent'
import {
  asOfLines,
  failedByReason,
  groundFootprint,
  groundReadCurrent,
  groundReadDate,
  groundReadFor,
  groundReadOf,
  groundReadServes,
  nearText,
  sliverLines,
  type GroundContextRead,
  type GroundRead,
  type PrecedentOpening,
} from './record'
import { groundReadAtom, type GroundReadState } from '../state/ground'
import { usePanelRead } from '@/lib/state/web/hooks'
import { documentRequests } from './requests'
import { exceptionsToRequest, wildlifeCitesText, wildlifeRows, withheldRequests } from './wildlifeMeasures'

const IDLE: GroundReadState = { status: 'idle' }

const today = () => new Date().toISOString().slice(0, 10)
const ha = (v: number) => (v > 0 && v < 0.01 ? '<0.01' : v.toFixed(2))

/** What the records say about an opening's obligation: the public signals of an exception, never why. */
function openingSignals(o: PrecedentOpening): string {
  return (
    [
      o.category && NO_OBLIGATION_CATEGORIES[o.category]
        ? `${o.category}: ${NO_OBLIGATION_CATEGORIES[o.category]}`
        : null,
      o.noRegenObligation ? 'No regeneration obligation (intermediate cut or selection, FPPR s. 44(4))' : null,
      o.variance ? 'Stocking standard under an approved variation' : null,
    ]
      .filter(Boolean)
      .join('; ') || '—'
  )
}

/** A reach cell: its state word, with the note and the provisions behind it. */
function Cell({ cell, what }: { cell: ReachCell; what: string }) {
  return (
    <InfoTip label={REACH_LABELS[cell.state]} showLabel bubbleClassName="w-80">
      <span className="block font-medium">{what}</span>
      <span className="block">{cell.note}</span>
      <span className="mt-1 block text-muted-foreground">Rests on: {wildlifeCitesText(cell.cites)}</span>
    </InfoTip>
  )
}

const stageText = (stage: GroundStage) =>
  stage.kind === 'layer'
    ? `Reading ${stage.layer.title.toLowerCase()}… (${stage.done} of ${stage.total} layers read)`
    : `Reading RESULTS precedent: ${stage.step}…`

/**
 * Step 5's "On this ground": on the reviewer's click, every instrument the catalogue lists read on
 * the block shape under review, kept with the plan (`Plan.groundReads`) with the footprint it was
 * read for. For each instrument found: what it can reach for harvest, replanting, roads and grazing,
 * how it binds, whether its terms are public, what RESULTS shows was done inside it nearby, and the
 * documents to ask for. A screen, never a legal determination; it answers no review fact.
 */
export function GroundInstruments({
  plan,
  block,
  schedule,
  library,
}: {
  plan: Plan
  block: Block
  schedule: string
  library: Pack[]
}) {
  const { state, start, cancel } = usePanelRead(groundReadAtom, IDLE)

  const read = groundReadOf(plan, block.id, schedule)
  const watershed = read ? watershedReview(plan, read) : []
  const current = Boolean(read && groundReadCurrent(plan, read))
  // The block review's legal assessment date: an earlier date is read as the ground stood then.
  const reviewDate = plan.reviews[block.id]?.date ?? profile.assessmentDate
  const readFor = groundReadFor(reviewDate, today())
  // The library holds each pack's releases; a fact a later release added is in that one only.
  const factLabel = (pack: string, fact: string) =>
    library
      .filter((p) => p.id === pack)
      .map((p) => p.facts.find((f) => f.id === fact)?.label)
      .find(Boolean)

  const found = (read?.instruments ?? []).flatMap((r) => {
    const instrument = groundInstrument(r.instrument)
    return instrument && r.features.length ? [{ read: r, instrument }] : []
  })
  const empty = (read?.instruments ?? []).filter(
    (r) => r.status !== 'failed' && !r.features.length && !r.slivers?.length,
  )
  const failed = (read?.instruments ?? []).filter((r) => r.status === 'failed')
  const truncated = (read?.instruments ?? []).filter((r) => r.status === 'truncated')
  const label = (id: string) => groundInstrument(id)?.label ?? id
  const slivers = read ? sliverLines(read, label, (id) => groundLayer(id)?.title ?? id) : []
  const requests = read
    ? [...documentRequests(read, block.name), ...withheldRequests(read, groundInstrument, block.name)]
    : []
  const exceptions = read ? exceptionsToRequest(read, groundInstrument) : []
  // A range or habitat area whose order was read answers from the order, one row per order and answer.
  const matrix = found.flatMap((r) => {
    const own = wildlifeRows(r.instrument, r.read)
    const share = (v: number) => (read && read.footprintHa > 0 ? (v / read.footprintHa) * 100 : 0)
    if (!own)
      return [
        {
          key: r.instrument.id,
          instrument: r.instrument,
          title: r.instrument.label,
          sub: r.read.near
            ? nearText(r.read.near)
            : `${ha(r.read.coveredHa)} ha · ${share(r.read.coveredHa).toFixed(1)}% of the block`,
          reach: r.instrument.reach,
          binds: r.instrument.binds,
        },
      ]
    return own.map((w) => ({
      key: w.key,
      instrument: r.instrument,
      title: `${r.instrument.label} · ${w.label}`,
      sub: `${w.features.map((f) => f.id).join(', ')} · ${ha(w.overlapHa)} ha · ${share(w.overlapHa).toFixed(1)}% of the block${w.status === 'read' ? ' · order read' : ''}`,
      reach: w.reach,
      binds: w.binds,
    }))
  })
  const precedent = read?.precedent
  const inside = (openingId: number) =>
    (precedent?.rows ?? []).filter((r) => r.openings.includes(openingId)).map((r) => label(r.instrument))

  return (
    <div className="space-y-3" data-testid="block-planning-ground">
      <p className="text-2xs text-muted-foreground">
        Reads the legal instruments DataBC maps on this block shape: Land Act reserves, withdrawals, designated use
        areas, leases, licences, rights of way, notations of interest and applications; the Agricultural Land Reserve;
        legal land use objectives (the Omineca and Robson Valley ADA orders among them) and OGMAs; ungulate winter
        ranges and wildlife habitat areas; range tenures; parks, ecological reserves and protected areas; private
        parcels; community watersheds; mineral and placer tenures; water licences near the block; woodlots, community
        forests, First Nations woodland licences and tree farm licences; recreation sites and trails; scenic areas and
        visual quality objectives; federal critical habitat; and forest stewardship plans' development units and
        identified areas. For each one found it shows what it can reach for harvest, replanting, roads and grazing, with
        the provision each answer rests on. This is a screen, never a legal determination: it decides no fact, and an
        instrument that is not mapped can still apply.
      </p>
      {state.status === 'reading' ? (
        <div className="flex items-center gap-2">
          <InlineAlert loading>{state.stage ? stageText(state.stage) : 'Starting the read…'}</InlineAlert>
          <Button size="sm" variant="outline" onClick={cancel}>
            Cancel
          </Button>
        </div>
      ) : (
        <Button size="sm" variant="outline" onClick={() => start({ plan, block, schedule, asOf: readFor })}>
          {read ? 'Read this ground again' : 'Read the instruments on this ground'}
        </Button>
      )}
      {readFor && (
        <p className="text-2xs text-muted-foreground" data-testid="block-planning-ground-as-of">
          The review is dated {readFor}, before today, so the ground is read as it stood then where each layer&rsquo;s
          dates allow; a layer that keeps no dates is read as today&rsquo;s map, and the read says which.
        </p>
      )}
      {state.status === 'failed' && <InlineAlert tone="error">{state.error}</InlineAlert>}
      {read && !current && (
        <InlineAlert tone="warning">
          The block shape changed since this read ({read.readOn}). Read it again before relying on it.
        </InlineAlert>
      )}
      {read && current && !groundReadServes(read, reviewDate) && (
        <InlineAlert tone="warning">
          This read shows the ground on {groundReadDate(read)}; the review is dated {reviewDate}. Read it again for the
          review&rsquo;s date before relying on it.
        </InlineAlert>
      )}
      {read && (
        <>
          {watershed.length > 0 && (
            <section className="space-y-3 rounded-md border p-3 text-xs" aria-label="Watershed checks">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-semibold">Watershed checks</h4>
                <Button size="sm" variant="outline" asChild>
                  <Link
                    to="/dev/forestry/eca/"
                    state={{
                      kind: 'block',
                      name: block.name,
                      geometry: groundFootprint(plan, block, schedule).shape.geometry,
                    }}
                  >
                    Check watershed ECA
                  </Link>
                </Button>
              </div>
              <p className="text-muted-foreground">
                Check the legal map, cumulative disturbance, access and plan terms before setting block boundaries.
                Overlap measures the block only. Each ECA limit uses its own full reporting area.
              </p>
              {watershed.map((item, i) => (
                <div key={i} className="space-y-1.5 border-t pt-2">
                  <p className="font-medium">{item.title}</p>
                  {item.limits.length > 0 && <p className="font-medium">ECA · {item.limits.join(' · ')}</p>}
                  <ul className="list-disc space-y-1 pl-4">
                    {item.reminders.map((text) => (
                      <li key={text}>{text}</li>
                    ))}
                  </ul>
                  {item.citation ? (
                    <ProvisionLink citation={item.citation}>Read {item.citation.provision}</ProvisionLink>
                  ) : (
                    <a href={item.url} className="underline" target="_blank" rel="noreferrer">
                      Open source
                    </a>
                  )}
                </div>
              ))}
            </section>
          )}
          {found.length ? (
            <CalculationTable
              caption={`What each instrument can reach · read ${read.readOn}${read.asOf ? ` for ${read.asOf.date}` : ''} · ${ha(read.footprintHa)} ha footprint`}
              rows={matrix}
              rowKey={(r) => r.key}
              columns={[
                {
                  label: 'Instrument',
                  render: (r) => (
                    <>
                      <span className="block">{r.title}</span>
                      <span className="block font-normal text-muted-foreground">{r.sub}</span>
                    </>
                  ),
                },
                ...ACTIVITIES.map((a) => ({
                  label: ACTIVITY_LABELS[a],
                  render: (r: (typeof matrix)[number]) => (
                    <Cell cell={r.reach[a]} what={`${r.title}: ${ACTIVITY_LABELS[a]}`} />
                  ),
                })),
                {
                  label: 'Binds',
                  render: (r) => (
                    <InfoTip label={BINDS_LABELS[r.binds.kind]} showLabel bubbleClassName="w-80">
                      <span className="block">{r.binds.note}</span>
                      <span className="mt-1 block text-muted-foreground">
                        Rests on: {wildlifeCitesText(r.binds.cites)}
                      </span>
                    </InfoTip>
                  ),
                },
                {
                  label: 'Terms public',
                  render: (r) => (
                    <InfoTip label={r.instrument.terms.public ? 'Yes' : 'No'} showLabel>
                      {r.instrument.terms.where}.
                    </InfoTip>
                  ),
                },
              ]}
            />
          ) : (
            <p className="text-xs">
              None of the instruments read is mapped on this footprint
              {failed.length ? ', but some layers were not read (below)' : ''}. That is what the layers hold, not
              evidence that nothing applies.
            </p>
          )}
          {found.some((r) => r.instrument.note) && (
            <p className="text-2xs text-muted-foreground">
              {found.flatMap((r) => (r.instrument.note ? [r.instrument.note] : [])).join(' ')}
            </p>
          )}
          {failedByReason(failed).map(({ reason, ids }) => (
            <InlineAlert key={reason} tone="warning">
              <span className="[overflow-wrap:anywhere]">
                Not read: {ids.map(label).join(', ')}. {reason}
              </span>
            </InlineAlert>
          ))}
          {truncated.length > 0 && (
            <InlineAlert tone="warning">
              Incomplete: {truncated.map((r) => label(r.instrument)).join(', ')}. {truncated[0].message}
            </InlineAlert>
          )}
          {empty.length > 0 && (
            <p className="text-2xs text-muted-foreground">
              Read, nothing mapped on the footprint: {empty.map((r) => label(r.instrument)).join(', ')}.
            </p>
          )}
          {slivers.length > 0 && (
            <ul className="space-y-0.5 text-2xs text-muted-foreground" data-testid="block-planning-ground-slivers">
              {slivers.map((line) => (
                <li key={line} className="[overflow-wrap:anywhere]">
                  {line}.
                </li>
              ))}
            </ul>
          )}
          {read.asOf && (
            <ul className="space-y-0.5 text-2xs text-muted-foreground" data-testid="block-planning-ground-dated">
              {asOfLines(read, (id) => groundLayer(id)?.title ?? id).map((line) => (
                <li key={line} className="[overflow-wrap:anywhere]">
                  {line}.
                </li>
              ))}
            </ul>
          )}
          {read.context && read.context.length > 0 && <ContextLayers context={read.context} />}
          {found.length > 0 && (
            <CalculationTable
              caption="Mapped on the block, as DataBC names it"
              rows={found.flatMap((r) => r.read.features.map((f) => ({ f, instrument: r.instrument })))}
              rowKey={(x) => `${x.instrument.id}:${x.f.id}:${x.f.name}`}
              columns={[
                { label: 'Feature', render: (x) => x.f.id },
                { label: 'Instrument', render: (x) => x.instrument.label },
                { label: 'As DataBC names it', render: (x) => x.f.name },
                {
                  label: 'Overlap',
                  render: (x) =>
                    x.f.near ? nearText(x.f.near) : `${ha(x.f.overlapHa)} ha · ${x.f.sharePercent.toFixed(1)}%`,
                },
                { label: 'Details', render: (x) => x.f.details.join(' · ') },
              ]}
            />
          )}
          {found.length > 0 && <Precedent read={read} found={found} inside={inside} />}
          {requests.length > 0 && (
            <div className="space-y-2" data-testid="block-planning-ground-requests">
              <p className="text-xs font-medium">Documents to request</p>
              <p className="text-2xs text-muted-foreground">
                Drafts for the instruments whose terms are not public. Nothing is sent from here, and no holder is
                named: ask through the channel each one gives.
              </p>
              {requests.map((r) => (
                <div key={r.instrument} className="space-y-1 rounded-md border p-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium">{r.label}</p>
                    <CopyButton
                      text={r.text}
                      title="Copy the request"
                      className="shrink-0 rounded border border-input bg-background px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                    >
                      Copy
                    </CopyButton>
                  </div>
                  <p className="text-2xs text-muted-foreground">
                    {r.holder} · {r.channel}
                  </p>
                  <pre className="whitespace-pre-wrap break-words font-sans text-2xs">{r.text}</pre>
                </div>
              ))}
            </div>
          )}
          {exceptions.length > 0 && (
            <div className="space-y-2" data-testid="block-planning-ground-exceptions">
              <p className="text-xs font-medium">Exceptions the wildlife orders provide</p>
              <p className="text-2xs text-muted-foreground">
                What each order read here says may proceed, or may be approved, despite its measures, and who decides.
                Listed so the reviewer can see what to ask for; nothing here says an exception applies or would be
                granted.
              </p>
              {exceptions.map((x) => (
                <div key={x.order.id} className="space-y-1 rounded-md border p-2 text-xs">
                  <p className="font-medium">
                    {x.order.title} ·{' '}
                    <a className="underline" href={x.order.url} target="_blank" rel="noreferrer">
                      the order
                    </a>
                  </p>
                  <p className="text-2xs text-muted-foreground">On the block: {x.units.join(', ')}</p>
                  {x.clauses.length ? (
                    <ul className="list-disc space-y-1 pl-4">
                      {x.clauses.map((c) => (
                        <li key={c.ref}>
                          <span className="font-medium">{c.ref}</span>
                          {c.inOrder ? '' : ' (guidance, not part of the order)'}: {c.says} “{c.quote}” Decides: {c.by}.
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>The order states no exception or approval of its own.</p>
                  )}
                  <p className="text-2xs text-muted-foreground">
                    {x.route.text} ({wildlifeCitesText(x.route.cites)})
                  </p>
                </div>
              ))}
            </div>
          )}
          <FactsInformed found={found} factLabel={factLabel} />
        </>
      )}
    </div>
  )
}

/** Why some layers' precedent counts every date: each layer without one says where the date is. */
/**
 * What the context layers hold under the block: no instrument, no reach cell, read so the land
 * status review can offer them. A layer not read says so, never none.
 */
function ContextLayers({ context }: { context: GroundContextRead[] }) {
  return (
    <div className="space-y-1" data-testid="block-planning-ground-context">
      <p className="text-2xs font-medium">Also under the block, with no reach given</p>
      <ul className="space-y-0.5 text-2xs">
        {context.map((c) => {
          const title = groundLayer(c.layer)?.title ?? c.layer
          return (
            <li key={c.layer} className="[overflow-wrap:anywhere]">
              {title}:{' '}
              {c.status === 'failed'
                ? `Not read. ${c.message ?? ''}`
                : c.features.length
                  ? c.features
                      .map((f) => `${f.name} (${f.id}), ${f.sharePercent.toFixed(1)}% of the footprint`)
                      .join('; ')
                  : c.slivers?.length
                    ? 'only a sliver at the boundary, listed above'
                    : 'none mapped on the footprint'}
              {c.status === 'truncated' ? ` ${c.message ?? ''}` : ''}
            </li>
          )
        })}
      </ul>
      <p className="text-2xs text-muted-foreground">
        The final agreements, the Acts that bring them into effect, the Indian Act and the federal reserve records were
        not read for the catalogue, so these layers have no reach cells. The land status review offers what they hold as
        a candidate answer.
      </p>
    </div>
  )
}

function undatedNotes(found: { instrument: GroundInstrument }[]) {
  const layers = [...new Set(found.map(({ instrument }) => instrument.layer))].map((id) => groundLayer(id))
  return layers.flatMap((l) => (l && !l.date && l.dateNote ? [l.dateNote] : []))
}

function Precedent({
  read,
  found,
  inside,
}: {
  read: GroundRead
  found: { instrument: GroundInstrument }[]
  inside: (openingId: number) => string[]
}) {
  const precedent = read.precedent
  if (!precedent) return null
  const notRead = (
    ['standards', 'planting', 'activities', 'exemptBlocks', 'alrApplications', 'alrNotices'] as const
  ).filter((j) => precedent.joins[j] === 'failed')
  const exempt = precedent.exemptBlocks ?? []
  const alr = precedent.alrApplications ?? []
  const insideBlock = (key: number) =>
    precedent.rows
      .filter((r) => r.exemptBlocks?.includes(key))
      .map((r) => groundInstrument(r.instrument)?.label ?? r.instrument)
  return (
    <div className="space-y-2" data-testid="block-planning-ground-precedent">
      <p className="text-xs font-medium">Precedent: what RESULTS records inside each instrument nearby</p>
      <p className="text-2xs text-muted-foreground">
        Openings inside each instrument and within {precedent.radiusM / 1000} km of the block, harvested on or after its
        date where the layer gives one, with the public signals of an exception: openings RESULTS records with no
        obligation to reforest (SPEX), standards units with no regeneration obligation or under an approved variation,
        cut blocks marked exempt from a silviculture prescription, and, for the Agricultural Land Reserve, the
        Commission&apos;s applications and notices of intent. A signal says what the record says, never why. Evidence of
        what was allowed and done nearby, not a finding that this block may be cut or reforested.
      </p>
      <ul className="space-y-1 text-xs">
        {/* A line or a point holds no openings: precedent is read inside area instruments only. */}
        {found
          .filter(({ instrument }) => (groundLayer(instrument.layer)?.geometry ?? 'area') === 'area')
          .map(({ instrument }) => (
            <li key={instrument.id}>
              <span className="font-medium">{instrument.label}:</span> {precedentSummary(precedent, instrument.id)}
            </li>
          ))}
      </ul>
      {undatedNotes(found).length > 0 && (
        <p className="text-2xs text-muted-foreground">{undatedNotes(found).join(' ')}</p>
      )}
      {notRead.length > 0 && precedent.status !== 'failed' && (
        <InlineAlert tone="warning">
          Not read:{' '}
          {notRead
            .map(
              (j) =>
                ({
                  standards: 'standards units',
                  planting: 'planting results',
                  activities: 'activities',
                  exemptBlocks: 'cut blocks exempt from a silviculture prescription',
                  alrApplications: 'ALR applications',
                  alrNotices: 'ALR notices of intent',
                })[j],
            )
            .join(', ')}
          .
        </InlineAlert>
      )}
      {precedent.openings.length > 0 && (
        <CalculationTable
          caption={`Openings (${precedent.openings.length})`}
          rows={precedent.openings}
          rowKey={(o) => o.openingId}
          columns={[
            {
              label: 'Opening',
              render: (o) => `${o.openingId}${o.mapLabel ? ` (${o.mapLabel})` : ''}`,
            },
            {
              label: 'Licence',
              render: (o) =>
                [
                  o.forestFileId,
                  o.fileType,
                  o.cuttingPermit && `CP ${o.cuttingPermit}`,
                  o.cutBlock && `block ${o.cutBlock}`,
                ]
                  .filter(Boolean)
                  .join(' · ') || '—',
            },
            {
              label: 'Harvested',
              render: (o) =>
                [
                  o.harvested ?? 'not recorded',
                  ...o.denudation,
                  o.category,
                  o.grossHa !== undefined && `${o.grossHa} ha`,
                ]
                  .filter(Boolean)
                  .join(' · '),
            },
            {
              label: 'Site preparation',
              render: (o) =>
                o.sitePrep.length
                  ? o.sitePrep.join('; ')
                  : precedent.joins.activities === 'read'
                    ? 'None recorded'
                    : 'Not read',
            },
            {
              label: 'Planting',
              render: (o) =>
                o.planting.length ? o.planting.join('; ') : o.planted === false ? 'None recorded' : 'Not read',
            },
            {
              label: 'Standards',
              render: (o) =>
                o.standards.length
                  ? o.standards.join('; ')
                  : precedent.joins.standards === 'read'
                    ? 'None recorded'
                    : 'Not read',
            },
            { label: 'Signals', render: openingSignals },
            { label: 'Inside', render: (o) => inside(o.openingId).join(', ') },
          ]}
        />
      )}
      {exempt.length > 0 && (
        <CalculationTable
          caption={`Cut blocks marked exempt from a silviculture prescription (${exempt.length})`}
          rows={exempt}
          rowKey={(b) => b.key}
          columns={[
            {
              label: 'Cut block',
              render: (b) =>
                [b.forestFileId, b.cuttingPermit && `CP ${b.cuttingPermit}`, b.cutBlock && `block ${b.cutBlock}`]
                  .filter(Boolean)
                  .join(' · ') || String(b.key),
            },
            { label: 'Timber mark', render: (b) => b.timberMark ?? '—' },
            { label: 'Harvest started', render: (b) => b.harvested ?? 'not recorded' },
            {
              label: 'Status',
              render: (b) =>
                [b.status, b.lifeCycle, b.grossHa !== undefined && `${b.grossHa} ha`].filter(Boolean).join(' · '),
            },
            { label: 'Opening', render: (b) => (b.openingId !== undefined ? String(b.openingId) : '—') },
            { label: 'Inside', render: (b) => insideBlock(b.key).join(', ') },
          ]}
        />
      )}
      {alr.length > 0 && (
        <CalculationTable
          caption={`ALR applications and notices of intent (${alr.length}) · decisions are the Commission's, not in the layer`}
          rows={alr}
          rowKey={(a) => `${a.kind}:${a.id}`}
          columns={[
            { label: 'Application', render: (a) => String(a.id) },
            { label: 'Kind', render: (a) => a.kind },
            { label: 'Received', render: (a) => a.received ?? 'not recorded' },
            { label: 'Proposal', render: (a) => [a.applicationClass, a.components].filter(Boolean).join(' · ') },
            { label: 'Local government', render: (a) => a.localGovernment ?? '—' },
          ]}
        />
      )}
    </div>
  )
}

function FactsInformed({
  found,
  factLabel,
}: {
  found: { instrument: GroundInstrument }[]
  factLabel: (pack: string, fact: string) => string | undefined
}) {
  const rows = found.filter(({ instrument }) => instrument.facts.length)
  if (!rows.length) return null
  return (
    <div className="space-y-1" data-testid="block-planning-ground-facts">
      <p className="text-xs font-medium">Review facts these inform</p>
      <p className="text-2xs text-muted-foreground">
        Weigh what was read when answering them below and in the landscape review; nothing here answers them.
      </p>
      <ul className="space-y-1 text-xs">
        {rows.map(({ instrument }) => (
          <li key={instrument.id}>
            <span className="font-medium">{instrument.label}:</span>{' '}
            {instrument.facts.map((f) => `“${factLabel(f.pack, f.fact) ?? f.fact}”`).join('; ')}
          </li>
        ))}
      </ul>
    </div>
  )
}
