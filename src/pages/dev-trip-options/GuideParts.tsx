/** The kinds of parts a guide is made of (`guideParts.ts`), each drawn one way wherever it is used. */
import { ChevronRight } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { CartesianChart } from '@/components/CartesianChart'
import { CheckboxField } from '@/components/ui/form-field'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { insetBox } from '@/components/ui/inset-box'
import { InlineAlert } from '@/components/ui/map-panels'
import { TableFrame } from '@/components/ui/table-frame'
import { asFound, inTrip, shown, shownChange } from '@/lib/tripOptions/currency'
import type { GuidePart, GuidePartType, PartOf, TableCell, TableColumn, Tone } from '@/lib/tripOptions/guideParts'
import { sumPrice, workPrice } from '@/lib/tripOptions/guideView'
import { libraryName, readLibraryPath } from '@/lib/tripOptions/library'
import type { TripOptions } from '@/lib/tripOptions/model'
import { findOption, resolveTrip, tripDecisions } from '@/lib/tripOptions/resolve'
import { cn } from '@/lib/utils'
import { GuideCards, StepList, type GuideShared } from './GuideCards'
import { GuideWords } from './GuideWords'
import { PhotoStage } from './PhotoViews'

const ALERT: Record<Tone, 'success' | 'warning' | 'error'> = { good: 'success', check: 'warning', bad: 'error' }
/** Told apart in both themes. */
const COLOURS = ['#257de0', '#f47230', '#16a34a', '#a855f7', '#e11d48', '#0891b2']

type Draw<K extends GuidePartType> = (props: GuideShared & { part: PartOf<K> }) => ReactNode

function Intro({ text, onAt }: { text?: string; onAt: GuideShared['onAt'] }) {
  return text ? <GuideWords text={text} onOpen={onAt} className="text-sm leading-6" /> : null
}

const number = (value: number, unit?: string) => value.toLocaleString('en-CA') + (unit ? ` ${unit}` : '')
function cellWords(trip: TripOptions, { as, currency, unit }: TableColumn, value: TableCell): ReactNode {
  if (value === null) return '–'
  if (typeof value === 'string') return value
  if (as !== 'money') return number(value, unit)
  const found = asFound(trip, value, { currency })
  return (
    <>
      {shown(trip, inTrip(trip, value, { currency }))}
      {found && <span className="block text-muted-foreground">{found}</span>}
    </>
  )
}

function Table({ trip, part, onAt }: Parameters<Draw<'table'>>[0]) {
  return (
    <>
      <Intro text={part.text} onAt={onAt} />
      <TableFrame label={part.title ?? 'Table'}>
        <EngineeringTable variant="text" rowHeaders>
          <thead>
            <tr>
              {part.columns.map(({ label }) => (
                <ColumnHeader key={label} label={label} />
              ))}
            </tr>
          </thead>
          <tbody>
            {part.rows.map((row, index) => (
              <tr key={index} className="align-top">
                {row.map((cell, at) => {
                  const words = cellWords(trip, part.columns[at], cell)
                  return at ? (
                    <td key={at} className={cn(part.columns[at].as && 'whitespace-nowrap tabular-nums')}>
                      {words}
                    </td>
                  ) : (
                    <th key={at} scope="row">
                      {words}
                    </th>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </EngineeringTable>
      </TableFrame>
    </>
  )
}

function Chart({ trip, part, onAt }: Parameters<Draw<'chart'>>[0]) {
  const { kind, labels, series, currency, unit } = part
  // Names are read across, points in time or distance along.
  const across = kind === 'bar' && (labels.length > 8 || labels.some((label) => label.length > 12))
  const money = currency !== undefined
  const words = (value: number) => (money ? shown(trip, value) : number(value, unit))
  return (
    <>
      <Intro text={part.text} onAt={onAt} />
      {/* A few bars across the whole window would be slabs. */}
      <div style={{ maxWidth: across || kind === 'line' ? 720 : 120 + labels.length * (60 + 40 * series.length) }}>
        <CartesianChart
          label={part.title ?? series.map(({ label }) => label).join(', ')}
          labels={labels}
          horizontal={across}
          height={across ? 60 + labels.length * (12 + 16 * series.length) : 260}
          legend={series.length > 1}
          formatValue={words}
          formatTick={words}
          series={series.map(({ label, values }, index) => ({
            id: String(index),
            kind,
            label,
            color: COLOURS[index],
            values: money ? values.map((value) => value && inTrip(trip, value, { currency })) : values,
          }))}
        />
      </div>
    </>
  )
}

function Sum({ trip, part, onAt }: Parameters<Draw<'sum'>>[0]) {
  const [on, setOn] = useState(() => new Set(part.choices.flatMap(({ id, on }) => (on ? [id] : []))))
  const price = sumPrice(part, on)
  const { all, people } = workPrice(trip, price)
  return (
    <>
      <Intro text={part.text} onAt={onAt} />
      <div className={cn(insetBox({ padding: 'none' }), 'max-w-2xl divide-y')}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 p-3 text-xs">
          <span className="font-medium">{part.label}</span>
          <span className="tabular-nums">
            {part.price.basis === 'estimate' && 'about '}
            {shown(trip, workPrice(trip, part.price).one)}
          </span>
        </div>
        <ul className="divide-y">
          {part.choices.map((choice) => (
            <li key={choice.id} className="flex items-start justify-between gap-4 px-3 py-2 text-xs">
              <div className="min-w-0">
                <CheckboxField
                  label={choice.label}
                  checked={on.has(choice.id)}
                  onCheckedChange={(want) => {
                    const next = new Set(on)
                    if (want) next.add(choice.id)
                    else next.delete(choice.id)
                    setOn(next)
                  }}
                />
                {choice.text && <GuideWords text={choice.text} onOpen={onAt} className="pl-6 text-muted-foreground" />}
              </div>
              <span className="shrink-0 pt-0.5 whitespace-nowrap tabular-nums">
                {shownChange(trip, inTrip(trip, choice.change, part.price))}
              </span>
            </li>
          ))}
        </ul>
        <div
          className="flex flex-wrap items-baseline justify-between gap-x-4 bg-muted/50 p-3 text-xs"
          aria-live="polite"
        >
          <span className="font-medium">{on.size ? `With ${on.size} of these` : 'With none of these'}</span>
          <span data-testid="guide-sum">
            <span className="text-base font-semibold tabular-nums">{shown(trip, workPrice(trip, price).one)}</span>
            {part.price.who !== 'party' && ' each'}
            {part.price.who !== 'party' && people > 1 && (
              <span className="text-muted-foreground">
                {' '}
                · {shown(trip, all)} for {people}
              </span>
            )}
          </span>
        </div>
      </div>
    </>
  )
}

/** Entries of the trip, with what is taken now. */
function See({ trip, part, onAt }: Parameters<Draw<'see'>>[0]) {
  const now = resolveTrip(trip)
  return (
    <>
      <Intro text={part.text} onAt={onAt} />
      <ul className="grid gap-2 md:grid-cols-2">
        {part.see.map((path) => {
          const at = readLibraryPath(path)
          const name = libraryName(trip, path)
          if (!at || !name) return null
          const decision = at.kind === 'decision' && tripDecisions(trip).find(({ id }) => id === at.id)
          const taken = decision && findOption(decision, now.chosen[decision.id])
          return (
            <li key={path}>
              <button
                type="button"
                className={cn(
                  insetBox({ padding: 'none' }),
                  'flex w-full items-center gap-2 p-3 text-left text-xs hover:bg-muted',
                )}
                onClick={() => onAt(at)}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{name}</span>
                  {decision && (
                    <span className="block text-muted-foreground">
                      {at.item
                        ? taken && taken.id === at.item
                          ? 'In the plan'
                          : decision.title
                        : [`${decision.options.length} options`, taken && `now ${taken.title}`]
                            .filter(Boolean)
                            .join(', ')}
                    </span>
                  )}
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </button>
            </li>
          )
        })}
      </ul>
    </>
  )
}

const DRAW: { [K in GuidePartType]: Draw<K> } = {
  text: ({ part, onAt }) => <Intro text={part.text} onAt={onAt} />,
  note: ({ part, onAt }) => (
    <InlineAlert tone={part.tone ? ALERT[part.tone] : 'info'} title={part.title}>
      <GuideWords text={part.text} onOpen={onAt} />
    </InlineAlert>
  ),
  facts: ({ part }) => (
    <dl className="max-w-2xl divide-y text-sm">
      {part.facts.map(([label, value]) => (
        <div key={label} className="grid gap-x-4 py-2 sm:grid-cols-[11rem_minmax(0,1fr)]">
          <dt className="text-muted-foreground">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  ),
  steps: ({ trip, part, onAt }) => (
    <div className="max-w-2xl space-y-3">
      <Intro text={part.text} onAt={onAt} />
      <StepList trip={trip} steps={part.steps} onAt={onAt} />
    </div>
  ),
  cards: GuideCards,
  table: Table,
  chart: Chart,
  sum: Sum,
  photos: ({ part, photos }) => (
    <div className="max-w-2xl">
      <PhotoStage photos={photos} list={part.photos} />
    </div>
  ),
  see: See,
}

export function GuidePartView({ part, ...shared }: GuideShared & { part: GuidePart }) {
  // The table holds one drawing for each type, which the compiler cannot match to the part it is given.
  const Drawn = DRAW[part.type] as Draw<GuidePartType>
  return <Drawn {...shared} part={part} />
}

/** How much is behind a fold: "12 cards". */
export function partHolds(part: GuidePart): string | undefined {
  const count = (many: number, one: string) => `${many} ${one}${many === 1 ? '' : 's'}`
  switch (part.type) {
    case 'cards':
      return count(part.cards.length, 'card')
    case 'steps':
      return count(part.steps.length, 'step')
    case 'table':
      return count(part.rows.length, 'row')
    case 'photos':
      return count(part.photos.length, 'photo')
    case 'facts':
      return count(part.facts.length, 'fact')
    default:
      return undefined
  }
}
