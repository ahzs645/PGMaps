import { lazy, Suspense, useState, type ReactNode } from 'react'
import { DisclosureCard, DisclosureRow } from '@/components/ui/disclosure'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { FormField, StyledSelect } from '@/components/ui/form-field'
import { TableFrame } from '@/components/ui/table-frame'
import {
  fspDocumentOf,
  fspPageUrl,
  fspProvisionFor,
  fspRevisionName,
  fspStatedText,
  fspUnitLabel,
  fspUnitOf,
  stockingRowsFor,
  stockingVariants,
  type FspCard,
  type FspCardPart,
  type FspRevision,
  type FspStockingTable,
  type FspText,
} from '@/lib/legal/fspText'
import { catalogueSource } from '@/lib/legal/lawLibrary'
import { mappedFspAmendment, shareText, type FspUnit } from '@/lib/legal/ground/fspUnits'
import { fspCatalogued, useFspTexts } from './useFspTexts'

/** Where a card stands in a plan's text. */
export interface FspCardPlace {
  fspId: string
  amendment: number
  provision: string
}
/**
 * The reviewer's own record of a card, where a tool keeps one (the block planner's
 * `Plan.acquisition.cards`): its state for the row's summary and its form. Without it a card is read only.
 */
export interface FspCardRecords {
  summary: (card: FspCard, place: FspCardPlace) => string
  form: (card: FspCard, place: FspCardPlace) => ReactNode
}

const ProvisionLink = lazy(() => import('./ProvisionPreview').then((m) => ({ default: m.ProvisionLink })))

const DATE_KINDS = { decision: 'decided', start: 'starts', approval: 'approval recorded', end: 'term ends' } as const

function dates(r: FspRevision) {
  return r.dates.map((d) => `${DATE_KINDS[d.kind]} ${d.value} (${d.source})`).join('; ')
}

/**
 * The plans' units a read maps over a shape, by how much of it each covers: where the units lie, never
 * which plan a permit relied on. A unit touching the shape by a sliver is named as the boundaries meeting.
 */
export function FspUnitList({
  units,
  shape = 'block',
  link,
}: {
  units: FspUnit[]
  shape?: string
  /** A page for a plan, where a tool knows one (the planner's BC Timber Sales plan pages). */
  link?: (fspId: string) => { label: string; url: string } | undefined
}) {
  return (
    <ul className="space-y-0.5" data-testid="fsp-units">
      {units.map((u) => {
        const page = link?.(u.fspId)
        return (
          <li key={`${u.fspId}|${u.fduId}|${u.status}|${u.amendment}`}>
            FSP {u.fspId}
            {u.fduId ? ` · FDU ${u.fduId}` : ''}
            {u.amendment ? ` · amendment ${u.amendment}` : ''}
            {u.status ? ` · ${u.status.toLowerCase()}` : ''}
            {u.overlapHa !== undefined &&
              (u.sliver
                ? ` · touches the ${shape} by ${Math.max(1, Math.round(u.overlapHa * 10_000))} m²: the boundaries meeting`
                : ` · ${shareText(u.sharePercent ?? 0)} of the ${shape}`)}
            {page && (
              <>
                {' · '}
                <a className="underline" href={page.url} target="_blank" rel="noreferrer">
                  {page.label}
                </a>
              </>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/**
 * What a plan's catalogued text says (`catalogue/fsp/`), beside the units the layer maps over a shape:
 * its amendments as the file dates them, and the provisions of a catalogued amendment for the shape's
 * units, each quoted with its page. Which amendment a permit relied on stays the reviewer's statement.
 * Shared by the block planner's plan panel and the legal review tool.
 */
export function FspPlanText({
  fspIds,
  units,
  stated,
  cards,
  shape = 'block',
}: {
  fspIds: string[]
  units: FspUnit[] | null
  stated?: { id: string; amendment?: string }
  cards?: FspCardRecords
  /** What the shape is called in the wording: the planner's block, the legal review tool's shape. */
  shape?: string
}) {
  const catalogued = fspIds.filter(fspCatalogued)
  const texts = useFspTexts(catalogued)
  if (!catalogued.length) return null
  return (
    <div className="space-y-1.5" data-testid="fsp-plan-text">
      <p className="font-medium">What the plan says</p>
      {catalogued.map((id) => {
        const t = texts[id]
        if (t === undefined) return <p key={id}>Loading FSP {id}…</p>
        if (typeof t === 'string')
          return (
            <p key={id} className="text-destructive">
              FSP {id}: {t}
            </p>
          )
        return (
          <PlanText
            key={id}
            text={t}
            units={units}
            stated={stated?.id === id ? stated.amendment : undefined}
            cards={cards}
            shape={shape}
          />
        )
      })}
    </div>
  )
}

function PlanText({
  text,
  units,
  stated,
  cards,
  shape,
}: {
  text: FspText
  units: FspUnit[] | null
  stated?: string
  cards?: FspCardRecords
  shape: string
}) {
  const mapped = mappedFspAmendment(units, text.fspId)
  const recorded = stated?.trim()
  const selected = fspStatedText(text, recorded || mapped?.number)
  const shownRevision =
    selected.state === 'catalogued'
      ? text.revisions.find((r) => !r.label && r.amendment === selected.amendment)
      : undefined
  const onBlock = [
    ...new Set(
      (units ?? [])
        .filter(
          (u) =>
            u.fspId === text.fspId &&
            !u.sliver &&
            mapped &&
            u.amendment === mapped.number &&
            Number(mapped.number) === shownRevision?.amendment &&
            (u.status === 'APPROVED' || u.status === 'PREVIOUS'),
        )
        .map((u) => fspUnitOf(text, u.fduId))
        .filter((n): n is number => n !== undefined),
    ),
  ].sort((a, b) => a - b)
  const fppr = catalogueSource('bc.fppr')
  return (
    <DisclosureCard title={`FSP ${text.fspId}: ${text.title}`} defaultOpen>
      <ul className="space-y-0.5">
        {[...text.revisions].reverse().map((r) => (
          <li key={r.amendment}>
            {fspRevisionName(r)}:{' '}
            {r.text === 'catalogued' ? (
              <a className="underline" href={r.document.url} target="_blank" rel="noreferrer">
                {r === shownRevision ? 'Selected PDF' : 'Reference PDF only'}
              </a>
            ) : (
              'text not catalogued'
            )}
            {r.dates.length ? ` · ${dates(r)}` : ''}
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground" data-testid="fsp-plan-text-state">
        {recorded
          ? 'You stated amendment ' + recorded + '. '
          : mapped
            ? (mapped.previous ? 'Dated map' : 'Approved map') +
              ' · amendment ' +
              mapped.number +
              '. Confirm the permit record. '
            : 'No single approved or dated amendment identified. Check the map and permit record. '}
        {recorded && mapped && recorded !== mapped.number && 'The map shows amendment ' + mapped.number + '. '}
        {!shownRevision &&
          selected.state !== 'unstated' &&
          'No verified plan text here for amendment ' +
            selected.amendment +
            '. Obtain the consolidated version from the holder or district. Other editions are for reference only.'}
      </p>
      {shownRevision?.text === 'catalogued' && (
        <>
          <p>
            {fspRevisionName(shownRevision)}
            {onBlock.length
              ? `, for ${onBlock.map((n) => fspUnitLabel(text, n)).join(', ')} (where the layer maps the ${shape}): `
              : ', all units (no matching unit confirmed for this edition): '}
            {shownRevision.provisions.filter((p) => fspProvisionFor(p, onBlock)).length} provisions.
          </p>
          <ul className="space-y-2">
            {shownRevision.provisions
              .filter((p) => fspProvisionFor(p, onBlock))
              .map((p) => (
                <li key={p.id} className="space-y-0.5" data-testid={`fsp-provision-${p.id}`}>
                  <p>
                    <span className="font-medium">
                      {p.id === 'Approval' ? '' : '§'}
                      {p.id}
                    </span>{' '}
                    {p.heading} ·{' '}
                    <a
                      className="underline"
                      href={fspPageUrl(fspDocumentOf(shownRevision, p), p.page)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      PDF p. {p.page}
                    </a>
                    {p.implements && fppr && p.implements.source === 'bc.fppr' ? (
                      <>
                        {' · answers '}
                        <Suspense fallback={<span>FPPR {p.implements.provision}</span>}>
                          <ProvisionLink
                            citation={{
                              sourceUrl: fppr.url,
                              sourceTitle: fppr.title,
                              provision: p.implements.provision,
                            }}
                          />
                        </Suspense>
                      </>
                    ) : null}
                  </p>
                  {p.quotes.map((q) => (
                    <p key={q} className="border-l-2 pl-2 text-muted-foreground">
                      “{q}”
                    </p>
                  ))}
                  {p.cards?.map((c) => (
                    <CardView
                      key={c.id}
                      card={c}
                      records={cards}
                      place={{ fspId: text.fspId, amendment: shownRevision.amendment, provision: p.id }}
                    />
                  ))}
                  {p.table && <StockingTableView table={p.table} />}
                </li>
              ))}
          </ul>
          <p className="text-2xs text-muted-foreground">
            Short quotes transcribed word for word from the published PDF, which is the authority. The plan’s text says
            what the plan requires of its holders; nothing here says which plan the permit relied on or that the work
            followed it.
          </p>
        </>
      )}
    </DisclosureCard>
  )
}

function Part({ label, part }: { label: string; part: FspCardPart }) {
  return (
    <p>
      <span className="font-medium">{label}:</span> {part.text}
      {part.quote && (
        <span className="block border-l-2 pl-2 text-muted-foreground">
          The plan{part.from ? ` (§${part.from})` : ''}: “{part.quote}”
        </span>
      )}
    </p>
  )
}

/**
 * One step of a measure: PGMaps' reading of who does what, when and unless what, each with the
 * plan's quote, the records that would show it, and (where a tool keeps one) the reviewer's own record.
 */
function CardView({ card, records, place }: { card: FspCard; records?: FspCardRecords; place: FspCardPlace }) {
  return (
    <DisclosureRow title={card.title} summary={records?.summary(card, place) ?? 'A step of the plan'} className="ml-2">
      <div className="space-y-1" data-testid={`fsp-card-${place.provision}-${card.id}`}>
        <Part label="When" part={card.trigger} />
        <Part label="Who" part={card.actor} />
        <Part label="What" part={card.action} />
        <Part label="By when" part={card.timing} />
        {card.exceptions.map((x, i) => (
          <Part key={i} label="Unless" part={x} />
        ))}
        <p className="font-medium">Records that would show it</p>
        <ul className="list-disc pl-4">
          {card.evidence.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
        {records?.form(card, place)}
      </div>
    </DisclosureRow>
  )
}

/** A stocking table's rows for one variant: candidates the site plan chooses among, never a block's standard. */
export function StockingTableView({ table }: { table: FspStockingTable }) {
  const variants = stockingVariants(table)
  const [variant, setVariant] = useState(variants[0] ?? '')
  const [zone, ...rest] = variant.split(' ')
  const rows = stockingRowsFor(table, zone, rest.join(' '))
  const species = (list: [string, string][]) => list.map(([s, h]) => `${s} ${h}`).join(', ')
  return (
    <div className="space-y-1.5 pt-1" data-testid="fsp-stocking-table">
      <FormField label="Biogeoclimatic variant" group>
        <StyledSelect
          aria-label={`${table.title}: variant`}
          value={variant}
          options={variants.map((v) => ({ value: v, label: v }))}
          onValueChange={setVariant}
        />
      </FormField>
      <TableFrame label={table.title}>
        <EngineeringTable variant="text" className="text-2xs">
          <thead>
            <tr>
              <ColumnHeader label="Site series" />
              <ColumnHeader label="Preferred" unit="min. FG height, m" />
              <ColumnHeader label="Acceptable" />
              <ColumnHeader label="Target" className="text-right" />
              <ColumnHeader label="Min. p+a" className="text-right" />
              <ColumnHeader label="Min. p" className="text-right" />
              <ColumnHeader label="MITD" unit="m" className="text-right" />
              {table.hasHeightOverBrush && <ColumnHeader label="Height over brush" unit="%" className="text-right" />}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>{r.siteSeries.join(', ')}</td>
                <td>{species(r.preferred)}</td>
                <td>{species(r.acceptable) || '–'}</td>
                <td className="text-right tabular-nums">{r.tss}</td>
                <td className="text-right tabular-nums">{r.mssPa}</td>
                <td className="text-right tabular-nums">{r.mssP}</td>
                <td className="text-right tabular-nums">{r.mitd}</td>
                {table.hasHeightOverBrush && <td className="text-right tabular-nums">{r.htOverBrushPct}</td>}
              </tr>
            ))}
          </tbody>
        </EngineeringTable>
      </TableFrame>
      <p className="text-2xs text-muted-foreground">
        Stocking in well-spaced stems per hectare, as the table prints them (PDF p. {rows[0]?.page ?? table.pages[0]}).
        The site plan chooses the standards unit&apos;s row and the opening&apos;s standards regime records it; these
        are the table&apos;s rows for the variant you pick, not the standard on the ground.
      </p>
    </div>
  )
}
