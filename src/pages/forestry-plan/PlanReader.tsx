import { useState } from 'react'
import { StockingTableView } from '@/components/legal/FspPlanText'
import { CATALOGUED_FSPS, fspCatalogued, useFspTexts } from '@/components/legal/useFspTexts'
import { Badge } from '@/components/ui/badge'
import { FORM_ROW_INPUT_CLASS, SelectField } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import { TabBar } from '@/components/ui/tab-bar'
import {
  fspDocumentOf,
  fspPageUrl,
  fspProvisionFor,
  type FspProvision,
  type FspProvisionKind,
  type FspText,
} from '@/lib/legal/fspText'
import type { FspUnit } from '@/lib/legal/ground/fspUnits'
import type { GroundRead } from '@/lib/legal/ground/groundRecord'
import { AmendmentTimeline } from './AmendmentTimeline'
import type { Given } from './answers'
import { commitmentsOf, heldText, textIdFor, unitNumbers } from './commitments'
import { TONES, VERDICTS } from './rulings'
import { pct, sentence } from './wording'

const PARTS = [
  { value: 'commitments', label: 'Commitments', kinds: ['result-or-strategy'] },
  { value: 'measures', label: 'Measures', kinds: ['measure'] },
  { value: 'stocking', label: 'Reforestation', kinds: ['stocking'] },
  { value: 'amendments', label: 'Amendments', kinds: [] },
  { value: 'about', label: 'About', kinds: ['term', 'application', 'unit', 'decision'] },
] as const satisfies readonly { value: string; label: string; kinds: readonly FspProvisionKind[] }[]
type PartId = (typeof PARTS)[number]['value']

interface OnBlock {
  units: readonly FspUnit[]
  answers: readonly Given[]
  ground?: GroundRead
}

/** The amendment to read: the one held for the plan in force, or else the latest PGMaps has. */
const revisionOf = (text: FspText, amendment: string | undefined, planId: string) =>
  heldText(text, amendment, planId) ?? text.revisions.flatMap((r) => (r.text === 'catalogued' ? [r] : [])).at(-1)
type Revision = NonNullable<ReturnType<typeof revisionOf>>

/**
 * One plan's catalogued text by what it is for, each commitment with where the block stands on it, and its
 * amendments over time. A plan PGMaps has no text of has its amendments alone.
 */
function PlanText({
  planId,
  text,
  revision,
  current,
  on,
}: {
  /** The plan being read. Its text can be another's (`textIdFor`). */
  planId: string
  text: FspText
  revision?: Revision
  current?: string
  on: OnBlock
}) {
  const [wanted, setPart] = useState<PartId>('commitments')
  const mine = on.units.filter((u) => u.fspId === planId)
  const numbers = unitNumbers(text, mine, planId)
  const provisions = (revision?.provisions ?? []).filter((p) => fspProvisionFor(p, numbers))
  const parts = PARTS.flatMap(({ kinds, ...part }) => {
    const list = provisions.filter((p) => (kinds as readonly string[]).includes(p.kind))
    const badge = part.value !== 'amendments' ? list.length : planId === text.fspId ? text.revisions.length : 0
    return badge ? [{ ...part, list, badge }] : []
  })
  const shown = parts.find((p) => p.value === wanted) ?? parts[0]
  const stands = new Map(
    mine.length && revision
      ? commitmentsOf(text, String(revision.amendment), mine, on, planId).list.map((c) => [c.id, c])
      : [],
  )
  return (
    <>
      <TabBar
        label="Parts of the plan"
        variant="underline"
        idPrefix="fsp"
        className="mt-2"
        value={shown.value}
        options={parts}
        onChange={setPart}
      />
      <div role="tabpanel" id={'fsp-panel-' + shown.value} aria-labelledby={'fsp-tab-' + shown.value}>
        {shown.value === 'amendments' ? (
          <AmendmentTimeline text={text} current={current} shown={revision?.amendment} />
        ) : (
          <ul className="divide-y">
            {revision &&
              shown.list.map((p) => (
                <Provision
                  key={p.id}
                  provision={p}
                  url={fspPageUrl(fspDocumentOf(revision, p), p.page)}
                  on={stands.get(p.id)}
                />
              ))}
          </ul>
        )}
      </div>
    </>
  )
}

/** The plan's own words, behind an (i). */
const Quotes = ({ of, quotes }: { of: string; quotes: readonly string[] }) =>
  quotes.length > 0 && (
    <InfoTip label={'What the plan says on ' + of}>
      <span className="block space-y-1.5">
        {quotes.map((q) => (
          <span key={q} className="block">
            “{q}”
          </span>
        ))}
      </span>
    </InfoTip>
  )

/** One part of the plan: what it asks, with the rest of what it says behind an (i) and its page a press away. */
function Provision({
  provision: p,
  url,
  on,
}: {
  provision: FspProvision
  url: string
  on?: ReturnType<typeof commitmentsOf>['list'][number]
}) {
  // With no reading of its own, the first of the plan's words stands for it.
  const plain = !on && !p.table && !p.cards?.length
  return (
    <li className="py-2.5">
      <div className="flex items-start gap-2">
        <h4 className="min-w-0 flex-1 font-medium">
          {p.heading}
          {!p.cards?.length && !p.table && <Quotes of={p.heading} quotes={plain ? p.quotes.slice(1) : p.quotes} />}
        </h4>
        {on && <Badge tone={TONES[on.verdict]}>{VERDICTS[on.verdict]}</Badge>}
        <a
          className="shrink-0 text-xs leading-5 text-muted-foreground underline"
          href={url}
          target="_blank"
          rel="noreferrer"
          aria-label={`${p.heading}, page ${p.page} of the plan`}
        >
          p. {p.page}
        </a>
      </div>
      {on && <p className="text-muted-foreground">{on.words}</p>}
      {plain && p.quotes[0] && <p className="text-muted-foreground">“{p.quotes[0]}”</p>}
      {p.cards?.map((c) => (
        <p key={c.id} className="mt-0.5 text-muted-foreground">
          {c.action.text}
          <InfoTip label={'Who, when and unless: ' + c.title}>
            <span className="block space-y-1">
              {(
                [
                  ['Who', c.actor],
                  ['When', c.trigger],
                  ['By when', c.timing],
                  ...c.exceptions.map((x) => ['Unless', x] as const),
                ] as const
              ).map(([label, part], i) => (
                <span key={i} className="block">
                  <span className="font-medium">{label}:</span> {part.text}
                </span>
              ))}
            </span>
          </InfoTip>
        </p>
      ))}
      {p.table && <StockingTableView table={p.table} />}
    </li>
  )
}

/** A plan's name short enough for the picker on a phone. */
const nameOf = (text: FspText | string | undefined) =>
  typeof text === 'object'
    ? ' · ' +
      text.title
        .replace(/ forest stewardship plan| business area| timber supply areas/gi, '')
        .replace('BC Timber Sales', 'BCTS')
        .replace(/, (\d{4}) to \d\d(\d\d)$/, ' $1–$2')
    : ''

/**
 * The stewardship plans to read: those over the block first, then the others PGMaps has the text of.
 * `use` states the one the reviewer works under.
 */
export function PlanReader({
  chosen,
  busy,
  use,
  ask,
  ...on
}: OnBlock & {
  /** The plan the answer goes by, when one is settled. */
  chosen?: { id: string; amendment?: string }
  busy: boolean
  use: (id: string, amendment?: string) => void
  /** Opens the review's stewardship plan part, where a copy is asked for. */
  ask: () => void
}) {
  const own = [...new Set([...(chosen ? [chosen.id] : []), ...on.units.map((u) => u.fspId)])]
  const rest = own.filter((id) => id !== chosen?.id)
  const others = CATALOGUED_FSPS.filter((id) => !own.includes(id))
  const [wanted, setId] = useState<string>()
  const id = wanted ?? chosen?.id ?? own.find((n) => fspCatalogued(textIdFor(n))) ?? own[0] ?? others[0]
  const texts = useFspTexts([...own.map(textIdFor), ...others])
  const from = textIdFor(id)
  const text = texts[from]
  const mine = on.units.filter((u) => u.fspId === id)
  const amendment = (chosen?.id === id ? chosen.amendment : undefined) ?? mine[0]?.amendment
  const revision = typeof text === 'object' ? revisionOf(text, amendment, id) : undefined
  const behind = from === id && revision && amendment && Number(amendment) !== revision.amendment
  const share = Math.min(
    100,
    mine.reduce((sum, u) => sum + (u.sharePercent ?? 0), 0),
  )
  const facts = [
    share > 0 && `Covers ${pct(share)} of the block`,
    revision
      ? from === id
        ? `showing amendment ${revision.amendment}`
        : `showing FSP ${from}`
      : amendment && `amendment ${amendment} in force`,
  ].filter(Boolean)
  const option = (n: string) => (
    <option key={n} value={n}>
      {`FSP ${n}${fspCatalogued(n) ? nameOf(texts[n]) : textIdFor(n) !== n ? ` · read from FSP ${textIdFor(n)}` : ' · not in PGMaps'}`}
    </option>
  )
  return (
    <section aria-label="Stewardship plans" className="mt-3 border-t pt-3">
      <SelectField className={FORM_ROW_INPUT_CLASS} label="Plan" hideLabel value={id} onValueChange={setId}>
        {chosen && <optgroup label="Your plan">{option(chosen.id)}</optgroup>}
        {rest.length > 0 && (
          <optgroup label={chosen ? 'Also on this block' : 'On this block'}>{rest.map(option)}</optgroup>
        )}
        <optgroup label="Other plans">{others.map(option)}</optgroup>
      </SelectField>
      <p className="mt-1.5 text-xs text-muted-foreground">
        {facts.length > 0 && sentence(facts.join(', ')) + '. '}
        {behind && <span className="text-warning">Amendment {amendment} is in force. </span>}
        {from !== id && (
          <span className="text-warning">
            Its own text is not published. FSP {from} is the plan it appears to replace.{' '}
          </span>
        )}
        {revision && (
          <a className="underline" href={revision.document.url} target="_blank" rel="noreferrer">
            Open the PDF
          </a>
        )}
        {rest.includes(id) && (
          <button
            type="button"
            className="ml-3 underline disabled:opacity-50"
            disabled={busy}
            onClick={() => use(id, mine[0]?.amendment)}
          >
            Work under this plan
          </button>
        )}
      </p>
      {!fspCatalogued(from) ? (
        <p className="mt-3">
          PGMaps does not have this plan’s text yet. The holder or the district can send you a copy.{' '}
          <button type="button" className="font-medium underline" onClick={ask}>
            Ask for one in Review
          </button>
        </p>
      ) : text === undefined ? (
        <p className="mt-3" role="status">
          Reading the plan…
        </p>
      ) : typeof text === 'string' ? (
        <p className="mt-3 text-destructive" role="alert">
          {text}
        </p>
      ) : (
        <>
          {!revision && (
            <p className="mt-3">
              PGMaps knows this plan’s amendments but not its text. The holder or the district can send you a copy.
            </p>
          )}
          <PlanText key={id} planId={id} text={text} revision={revision} current={amendment} on={on} />
        </>
      )}
    </section>
  )
}
