import { lazy, Suspense, useEffect, useState } from 'react'
import { DisclosureCard, DisclosureRow } from '@/components/ui/disclosure'
import { FORM_INPUT_CLASS, FormField, StyledSelect } from '@/components/ui/form-field'
import {
  fspDocumentOf,
  fspPageUrl,
  fspProvisionFor,
  fspRevisionName,
  fspStatedText,
  fspUnitLabel,
  fspUnitOf,
  parseFspText,
  stockingRowsFor,
  stockingVariants,
  type FspCard,
  type FspCardPart,
  type FspRevision,
  type FspStockingTable,
  type FspText,
} from '@/lib/legal/fspText'
import { setFspCardRecord } from '../edits'
import type { Plan } from '../plan'
import { citedSource } from './channels'
import type { FspUnit } from './fsp'
import { CARD_STATE_LABELS, CARD_STATES, fspCardKey, type CardState, type FspCardRecord } from './record'
import { localToday } from './RecordsSection'

type Edit = (change: (plan: Plan) => Plan) => void
/** Where a card's record is kept and how it is changed. */
interface CardContext {
  plan: Plan
  edit: Edit
  block: string
}

const ProvisionLink = lazy(() =>
  import('../../legal-workbench/ProvisionPreview').then((m) => ({ default: m.ProvisionLink })),
)

/** The catalogued plan texts, loaded by plan only when the panel names that plan. */
const TEXTS = import.meta.glob<unknown>('../../../../packages/legal-rules/catalogue/fsp/*.json', { import: 'default' })
const loaderOf = (fspId: string) => Object.entries(TEXTS).find(([path]) => path.endsWith(`/bc.fsp.${fspId}.json`))?.[1]

const DATE_KINDS = { decision: 'decided', start: 'starts', approval: 'approval recorded' } as const

function dates(r: FspRevision) {
  return r.dates.map((d) => `${DATE_KINDS[d.kind]} ${d.value} (${d.source})`).join('; ')
}

/**
 * What a plan's catalogued text says, beside the units the layer maps over the block: its amendments
 * as the file dates them, and the provisions of a catalogued amendment for the block's units, each
 * quoted with its page. Which amendment the permit relied on stays the reviewer's statement below.
 */
export function FspPlanText({
  fspIds,
  units,
  stated,
  plan,
  edit,
  block,
}: {
  fspIds: string[]
  units: FspUnit[] | null
  stated?: { id: string; amendment?: string }
} & CardContext) {
  const catalogued = fspIds.filter((id) => loaderOf(id))
  const [texts, setTexts] = useState<Record<string, FspText | string>>({})
  const wanted = catalogued.join(',')
  useEffect(() => {
    let live = true
    for (const id of wanted ? wanted.split(',') : [])
      loaderOf(id)!()
        .then((raw) => live && setTexts((t) => ({ ...t, [id]: parseFspText(raw) })))
        .catch((e: unknown) => live && setTexts((t) => ({ ...t, [id]: e instanceof Error ? e.message : 'Not read.' })))
    return () => {
      live = false
    }
  }, [wanted])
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
            cards={{ plan, edit, block }}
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
}: {
  text: FspText
  units: FspUnit[] | null
  stated?: string
  cards: CardContext
}) {
  const onBlock = [
    ...new Set(
      (units ?? [])
        .filter((u) => u.fspId === text.fspId && !u.sliver)
        .map((u) => fspUnitOf(text, u.fduId))
        .filter((n): n is number => n !== undefined),
    ),
  ].sort((a, b) => a - b)
  const said = fspStatedText(text, stated)
  const shownRevision =
    (said.state === 'catalogued' && text.revisions.find((r) => r.amendment === said.amendment)) ||
    [...text.revisions].reverse().find((r) => r.text === 'catalogued')
  const fppr = citedSource('bc.fppr')
  return (
    <DisclosureCard title={`FSP ${text.fspId}: ${text.title}`} defaultOpen>
      <ul className="space-y-0.5">
        {text.revisions.map((r) => (
          <li key={r.amendment}>
            {fspRevisionName(r)}:{' '}
            {r.text === 'catalogued' ? (
              <a className="underline" href={r.document.url} target="_blank" rel="noreferrer">
                text catalogued
              </a>
            ) : (
              'text not catalogued'
            )}
            {r.dates.length ? ` · ${dates(r)}` : ''}
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground" data-testid="fsp-plan-text-state">
        {said.state === 'unstated'
          ? 'No amendment is stated for this block, so the text below is the plan’s, not necessarily the one the permit relied on.'
          : said.state === 'catalogued'
            ? `You stated amendment ${said.amendment}: the text below is that amendment’s.`
            : said.state === 'not-catalogued'
              ? `You stated amendment ${said.amendment}, whose text is not catalogued here; the plan’s holder or the district holds it. The text below is another amendment’s and may differ.`
              : `The layer lists no amendment ${said.amendment} of this plan. Check the statement; the text below is another amendment’s.`}
      </p>
      {shownRevision?.text === 'catalogued' && (
        <>
          <p>
            {fspRevisionName(shownRevision)}
            {onBlock.length
              ? `, for ${onBlock.map((n) => fspUnitLabel(text, n)).join(', ')} (where the layer maps the block): `
              : ', every unit (the layer maps none of this plan’s units over the block in the units read): '}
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
                      ctx={cards}
                      where={{ fspId: text.fspId, amendment: shownRevision.amendment, provision: p.id }}
                    />
                  ))}
                  {p.table && <StockingTableView table={p.table} />}
                </li>
              ))}
          </ul>
          <p className="text-2xs text-muted-foreground">
            Short quotes transcribed word for word from the published PDF, which is the authority. The plan’s text says
            what the plan requires of its holders; nothing here says which plan the permit relied on or that the block’s
            work followed it.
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
 * plan's quote, the records that would show it, and the reviewer's own record of it on this block.
 */
function CardView({
  card,
  ctx,
  where,
}: {
  card: FspCard
  ctx: CardContext
  where: { fspId: string; amendment: number; provision: string }
}) {
  const key = { block: ctx.block, ...where, card: card.id }
  const record = ctx.plan.acquisition?.cards?.find((r) => fspCardKey(r) === fspCardKey(key))
  const received = (ctx.plan.acquisition?.received ?? []).filter((r) => r.block === ctx.block)
  const [note, setNote] = useState(record?.note ?? '')
  const save = (change: Partial<Pick<FspCardRecord, 'state' | 'note' | 'received'>>) =>
    ctx.edit((p) =>
      setFspCardRecord(p, {
        ...key,
        state: record?.state ?? 'open',
        note: record?.note,
        received: record?.received,
        ...change,
        on: localToday(),
      }),
    )
  return (
    <DisclosureRow
      title={card.title}
      summary={record ? CARD_STATE_LABELS[record.state] : CARD_STATE_LABELS.open}
      className="ml-2"
    >
      <div className="space-y-1" data-testid={`fsp-card-${where.provision}-${card.id}`}>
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
        <div className="grid grid-cols-2 gap-2 pt-1">
          <FormField label="Your record" group>
            <StyledSelect
              aria-label={`Your record: ${card.title}`}
              value={record?.state ?? 'open'}
              options={CARD_STATES.map((s) => ({ value: s, label: CARD_STATE_LABELS[s] }))}
              onValueChange={(state) => save({ state: state as CardState })}
            />
          </FormField>
          <FormField label="Evidence received" group>
            <StyledSelect
              aria-label={`Evidence received: ${card.title}`}
              value={record?.received ?? ''}
              options={[{ value: '', label: 'None linked' }, ...received.map((r) => ({ value: r.id, label: r.title }))]}
              onValueChange={(id) => save({ received: id || undefined })}
            />
          </FormField>
          <FormField label="Note" className="col-span-2">
            <input
              className={FORM_INPUT_CLASS}
              aria-label={`Note: ${card.title}`}
              maxLength={2000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onBlur={() => note !== (record?.note ?? '') && save({ note })}
            />
          </FormField>
        </div>
        <p className="text-2xs text-muted-foreground">
          Your record of this step on the block: it is not a finding, and nothing PGMaps calculates or raises reads it.
        </p>
      </div>
    </DisclosureRow>
  )
}

/** A stocking table's rows for one variant: candidates the site plan chooses among, never the block's standard. */
function StockingTableView({ table }: { table: FspStockingTable }) {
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
      <div className="overflow-x-auto">
        <table className="w-full text-left text-2xs tabular-nums">
          <thead>
            <tr className="border-b">
              <th className="py-1 pr-2">Site series</th>
              <th className="pr-2">Preferred (min. FG height, m)</th>
              <th className="pr-2">Acceptable</th>
              <th className="pr-2">Target</th>
              <th className="pr-2">Min. p+a</th>
              <th className="pr-2">Min. p</th>
              <th className="pr-2">MITD (m)</th>
              {table.hasHeightOverBrush && <th>Height over brush (%)</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-b align-top">
                <td className="py-1 pr-2">{r.siteSeries.join(', ')}</td>
                <td className="pr-2">{species(r.preferred)}</td>
                <td className="pr-2">{species(r.acceptable) || '–'}</td>
                <td className="pr-2">{r.tss}</td>
                <td className="pr-2">{r.mssPa}</td>
                <td className="pr-2">{r.mssP}</td>
                <td className="pr-2">{r.mitd}</td>
                {table.hasHeightOverBrush && <td>{r.htOverBrushPct}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-2xs text-muted-foreground">
        Stocking in well-spaced stems per hectare, as the table prints them (PDF p. {rows[0]?.page ?? table.pages[0]}).
        The site plan chooses the standards unit&apos;s row and the opening&apos;s standards regime records it; these
        are the table&apos;s rows for the variant you pick, not the block&apos;s standard.
      </p>
    </div>
  )
}
