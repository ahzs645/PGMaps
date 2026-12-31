/**
 * Things weighed against each other that are not options to take: towns, or cheaper and dearer versions of the trip. One
 * at a time with what speaks for and against it, or all of them in columns, ordered by what matters.
 */
import { ArrowLeft, Minus, Plus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { StyledSelect } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TableFrame } from '@/components/ui/table-frame'
import { shown } from '@/lib/tripOptions/currency'
import type { ComparisonItem, TripComparison, TripOptions, TripScenario } from '@/lib/tripOptions/model'
import { cn } from '@/lib/utils'
import { PhotoStage, Thumb, type Photos } from './PhotoViews'
import { ExternalLinks, plural } from './shared'

const FIVE = [1, 2, 3, 4, 5]
type Row = ComparisonItem & { whole?: TripScenario }

/** Five dots, with the words for them: what a colour alone would say is written too. */
function Score({ score, words, label }: { score: number; words?: string; label: string }) {
  return (
    <span className="space-y-0.5">
      <span className="flex gap-0.5" role="img" aria-label={`${label}: ${score} out of 5`}>
        {FIVE.map((n) => (
          <span key={n} className={cn('size-2 rounded-full', n <= score ? 'bg-primary' : 'bg-muted-foreground/25')} />
        ))}
      </span>
      {words && <span className="block text-muted-foreground">{words}</span>}
    </span>
  )
}

/** The average of what is asked for, or null when nothing of it is known. */
export function averageScore({ scores }: ComparisonItem, criteria: string[]): number | null {
  const known = criteria.flatMap((id) => scores?.[id]?.score ?? [])
  return known.length ? known.reduce((n, score) => n + score, 0) / known.length : null
}

/** By what matters, the best first, or as the file has them; the cheapest first by `total`. */
export function orderItems(items: Row[], criteria: string[], by: string): Row[] {
  if (by === 'total') return [...items].sort((a, b) => (a.whole?.total ?? Infinity) - (b.whole?.total ?? Infinity))
  const over = by === 'all' ? criteria : by ? [by] : []
  if (!over.length) return items
  return [...items].sort((a, b) => (averageScore(b, over) ?? 0) - (averageScore(a, over) ?? 0))
}

export function ComparisonWindow({
  trip,
  comparison,
  item = null,
  photos,
  phone,
}: {
  trip: TripOptions
  comparison: TripComparison
  /** The one to open with. */
  item?: string | null
  photos: Photos
  phone: boolean
}) {
  const criteria = comparison.criteria ?? []
  const [view, setView] = useState<'one' | 'side'>(item || criteria.length || phone ? 'one' : 'side')
  const [by, setBy] = useState('')
  const [picked, setPicked] = useState(item)
  const items = useMemo(
    () =>
      comparison.items.map((item): Row => ({ ...item, whole: trip.scenarios.find(({ id }) => id === item.scenario) })),
    [comparison, trip.scenarios],
  )
  const ids = criteria.map(({ id }) => id)
  const rows = orderItems(items, ids, by)
  const priced = items.some(({ whole }) => whole?.total !== undefined)
  const most = Math.max(...items.map(({ whole }) => whole?.total ?? 0), 1)
  const chosen = items.find(({ id }) => id === picked)
  const open = chosen ?? rows[0]

  const { load } = photos
  const first = useMemo(() => comparison.items.flatMap((item) => item.photos?.[0]?.src ?? []).join('\n'), [comparison])
  useEffect(() => {
    if (first) load(first.split('\n'))
  }, [first, load])
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (phone && picked) root.current?.scrollIntoView({ block: 'start' })
  }, [phone, picked])

  const list = (
    <ul className="divide-y">
      {rows.map((item) => {
        const average = averageScore(item, by && by !== 'total' && by !== 'all' ? [by] : ids)
        return (
          <li key={item.id}>
            <button
              type="button"
              data-testid={`compare-${item.id}`}
              aria-current={!phone && item === open}
              className={cn(
                'flex w-full gap-3 p-3 text-left hover:bg-muted',
                !phone && item === open && 'bg-muted ring-2 ring-primary ring-inset',
              )}
              onClick={() => setPicked(item.id)}
            >
              {!!first && <Thumb photos={photos} photo={item.photos?.[0]} />}
              <span className="min-w-0 flex-1 space-y-0.5 text-xs">
                <span className="block text-sm font-semibold">{item.title}</span>
                {average !== null && <span className="block tabular-nums">{average.toFixed(1)} of 5</span>}
                {item.whole?.total !== undefined && (
                  <span className="block tabular-nums">{shown(trip, item.whole.total)} for the whole trip</span>
                )}
                <span className="flex flex-wrap gap-1 pt-0.5 empty:hidden">
                  {item.planned && <Badge tone="info">In the plan</Badge>}
                  {item.badge && <Badge variant="outline">{item.badge}</Badge>}
                </span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
  const detail = open && <ItemDetail key={open.id} {...{ trip, photos, most, criteria }} item={open} />

  return (
    <div ref={root} className={cn('flex h-full min-h-0 flex-col', phone && 'min-h-full')}>
      {!(phone && chosen) && (
        <div className="shrink-0 space-y-2 border-b p-3 md:px-4">
          {comparison.question && <p className="text-xs leading-5 text-muted-foreground">{comparison.question}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              label="How to look at them"
              size="sm"
              fullWidth={phone}
              className={phone ? 'w-full' : undefined}
              value={view}
              options={[
                { value: 'one', label: 'One by one' },
                { value: 'side', label: 'Side by side' },
              ]}
              onChange={setView}
            />
            {(!!criteria.length || priced) && (
              <span className="min-w-44 flex-1 md:max-w-64">
                <StyledSelect aria-label="Order by" value={by} onChange={(event) => setBy(event.target.value)}>
                  <option value="">In the order given</option>
                  {!!criteria.length && <option value="all">Best overall first</option>}
                  {criteria.map(({ id, label }) => (
                    <option key={id} value={id}>
                      {`Best for ${label.toLowerCase()}`}
                    </option>
                  ))}
                  {priced && <option value="total">Cheapest trip first</option>}
                </StyledSelect>
              </span>
            )}
          </div>
        </div>
      )}
      {view === 'side' && !(phone && chosen) ? (
        <div className="flex min-h-0 flex-1 flex-col p-3 md:p-4">
          <SideBySide
            trip={trip}
            comparison={comparison}
            rows={rows}
            onOpen={(id) => {
              setPicked(id)
              setView('one')
            }}
          />
        </div>
      ) : phone ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {chosen ? (
            <>
              <Button size="sm" variant="ghost" className="mt-2 ml-1" onClick={() => setPicked(null)}>
                <ArrowLeft aria-hidden /> All {items.length}
              </Button>
              {detail}
            </>
          ) : (
            list
          )}
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[21rem_minmax(0,1fr)] grid-rows-[minmax(0,1fr)]">
          <div className="overflow-y-auto border-r">{list}</div>
          <div className="overflow-y-auto">{detail}</div>
        </div>
      )}
      {comparison.note && !(phone && chosen) && (
        <p className="shrink-0 border-t px-4 py-2 text-xs text-muted-foreground">{comparison.note}</p>
      )}
    </div>
  )
}

function Reasons({ list, kind }: { list?: string[]; kind: 'good' | 'bad' }) {
  if (!list?.length) return null
  const Icon = kind === 'good' ? Plus : Minus
  return (
    <ul className="space-y-1">
      {list.map((reason) => (
        <li key={reason} className="flex gap-2 leading-5">
          <Icon
            className={cn('mt-0.5 size-3.5 shrink-0', kind === 'good' ? 'text-success' : 'text-warning')}
            aria-label={kind === 'good' ? 'For' : 'Against'}
          />
          <span>{reason}</span>
        </li>
      ))}
    </ul>
  )
}

const staysWords = ({ stays }: TripScenario) =>
  stays?.map(({ place, name, nights }) => `${name ?? place} ${plural(nights, 'night')}`).join(', ')

/** Every one a column: what it is best at, what is for and against it, and what its trip is made of. */
function SideBySide({
  trip,
  comparison,
  rows,
  onOpen,
}: {
  trip: TripOptions
  comparison: TripComparison
  rows: Row[]
  /** Look at one of them by itself. */
  onOpen: (id: string) => void
}) {
  const parts = [...new Set(rows.flatMap(({ whole }) => whole?.parts?.map(({ label }) => label) ?? []))]
  const labels = [...new Set(rows.flatMap(({ facts }) => facts?.map(([label]) => label) ?? []))]
  const some = (has: (item: Row) => unknown) => rows.some(has)
  const line = (label: string, cell: (item: Row) => React.ReactNode, key = label) => (
    <tr key={key} className="align-top">
      <th scope="row">{label}</th>
      {rows.map((item) => (
        <td key={item.id}>{cell(item) ?? '–'}</td>
      ))}
    </tr>
  )
  return (
    <TableFrame fill label={comparison.title}>
      <EngineeringTable variant="text" rowHeaders>
        <thead>
          <tr>
            <ColumnHeader label="" />
            {rows.map((item) => (
              <ColumnHeader key={item.id} label={item.planned ? `${item.title} (in the plan)` : item.title} />
            ))}
          </tr>
        </thead>
        <tbody className="[&_td]:min-w-52">
          {line('Look closer', ({ id, title }) => (
            <Button size="xs" variant="outline" aria-label={`Open ${title}`} onClick={() => onOpen(id)}>
              Open
            </Button>
          ))}
          {some(({ whole }) => whole?.total !== undefined) &&
            line('Whole trip', ({ whole }) =>
              whole?.total === undefined ? null : (
                <span className="tabular-nums">
                  <span className="block font-semibold">{shown(trip, whole.total)}</span>
                  <span className="text-muted-foreground">{shown(trip, whole.total / trip.party)} each</span>
                </span>
              ),
            )}
          {parts.map((label) =>
            line(
              label,
              ({ whole }) => {
                const part = whole?.parts?.find((item) => item.label === label)
                return part && <span className="tabular-nums">{shown(trip, part.amount)}</span>
              },
              `part ${label}`,
            ),
          )}
          {comparison.criteria?.map(({ id, label }) =>
            line(label, ({ scores }) => scores?.[id] && <Score {...scores[id]} label={label} />, `score ${id}`),
          )}
          {some(({ summary }) => summary) && line('In short', ({ summary }) => summary)}
          {some(({ good }) => good) && line('For', ({ good }) => good && <Reasons list={good} kind="good" />)}
          {some(({ bad }) => bad) && line('Against', ({ bad }) => bad && <Reasons list={bad} kind="bad" />)}
          {some(({ choose }) => choose) && line('Choose it if', ({ choose }) => choose)}
          {some(({ leave }) => leave) && line('Leave it if', ({ leave }) => leave)}
          {some(({ whole }) => whole?.stays?.length) && line('Nights', ({ whole }) => whole && staysWords(whole))}
          {labels.map((label) =>
            line(label, ({ facts }) => facts?.find(([name]) => name === label)?.[1], `fact ${label}`),
          )}
        </tbody>
      </EngineeringTable>
    </TableFrame>
  )
}

function ItemDetail({
  trip,
  item,
  criteria,
  most,
  photos,
}: {
  trip: TripOptions
  item: Row
  criteria: NonNullable<TripComparison['criteria']>
  most: number
  photos: Photos
}) {
  const { whole } = item
  return (
    <article className="space-y-5 p-4 text-xs" aria-label={item.title}>
      <PhotoStage photos={photos} list={item.photos} />
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-lg font-semibold">{item.title}</h3>
          {item.planned && <Badge tone="info">In the plan</Badge>}
          {item.badge && <Badge variant="outline">{item.badge}</Badge>}
        </div>
        {item.summary && <p className="text-sm leading-6 text-muted-foreground">{item.summary}</p>}
      </header>
      {!!item.scores && (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-3">
          {criteria.map(({ id, label }) => {
            const score = item.scores?.[id]
            return (
              score && (
                <div key={id}>
                  <dt className="pb-1 font-medium">{label}</dt>
                  <dd>
                    <Score {...score} label={label} />
                  </dd>
                </div>
              )
            )
          })}
        </dl>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <Reasons list={item.good} kind="good" />
        <Reasons list={item.bad} kind="bad" />
      </div>
      {(item.choose || item.leave) && (
        <dl className="grid gap-3 md:grid-cols-2">
          {item.choose && (
            <div>
              <dt className="text-muted-foreground">Choose it if</dt>
              <dd className="leading-5">{item.choose}</dd>
            </div>
          )}
          {item.leave && (
            <div>
              <dt className="text-muted-foreground">Leave it if</dt>
              <dd className="leading-5">{item.leave}</dd>
            </div>
          )}
        </dl>
      )}
      {!!item.facts?.length && (
        <dl className="grid gap-x-6 gap-y-3 md:grid-cols-2">
          {item.facts.map(([label, value]) => (
            <div key={label} className={cn(value.length > 160 && 'md:col-span-2')}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="leading-5">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {whole && (
        <section className="space-y-2 border-t pt-4">
          <div className="flex items-baseline justify-between gap-3">
            <h4 className="text-sm font-semibold">The whole trip with it</h4>
            {whole.total !== undefined && (
              <p className="tabular-nums">
                <span className="text-sm font-semibold">{shown(trip, whole.total)}</span>{' '}
                <span className="text-muted-foreground">{shown(trip, whole.total / trip.party)} each</span>
              </p>
            )}
          </div>
          {whole.total !== undefined && (
            <span className="block h-1.5 rounded-full bg-muted" aria-hidden>
              <span
                className="block h-full rounded-full bg-primary"
                style={{ width: `${(whole.total / most) * 100}%` }}
              />
            </span>
          )}
          {whole.note && <p className="leading-5 text-muted-foreground">{whole.note}</p>}
          {!!whole.parts?.length && (
            <dl className="max-w-md">
              {whole.parts.map(({ label, amount }) => (
                <div key={label} className="flex justify-between gap-3 py-0.5">
                  <dt>{label}</dt>
                  <dd className="tabular-nums">{shown(trip, amount)}</dd>
                </div>
              ))}
            </dl>
          )}
          {!!whole.stays?.length && <p className="leading-5">{staysWords(whole)}</p>}
          {!!whole.days?.length && (
            <ol className="list-decimal space-y-0.5 pl-5 text-muted-foreground">
              {whole.days.map((day, index) => (
                <li key={index}>{day}</li>
              ))}
            </ol>
          )}
        </section>
      )}
      {!!item.links?.length && <ExternalLinks links={item.links} />}
    </article>
  )
}
