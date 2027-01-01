/** Options as rows and what tells them apart as columns: price, what is needed of them, and the facts most of them have. */
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Fragment } from 'react'
import { Badge } from '@/components/ui/badge'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import { optionName } from '@/lib/tripOptions/edits'
import { duration } from '@/lib/tripOptions/format'
import type { TripDecision, TripOptions } from '@/lib/tripOptions/model'
import { bookingOf } from '@/lib/tripOptions/party'
import type { StayReach } from '@/lib/tripOptions/places'
import type { OptionPrice } from '@/lib/tripOptions/resolve'
import { foundPrice, optionFit } from '@/lib/tripOptions/rules'
import { cn } from '@/lib/utils'
import { ChooseButton, OptionActions, OptionDetails } from './OptionParts'
import { Change, Money, type Edit } from './shared'

const MOST_FACTS = 4
// Longer than this is a paragraph: read in the details of one option, not down a column.
const LONGEST_FACT = 100

/** The facts worth a column: known of at least a third of the options, short, and not said in another column already. */
export function factColumns(rows: OptionPrice[], needs: NonNullable<TripDecision['needs']> = []): string[] {
  const counts = new Map<string, number>()
  const long = new Set<string>()
  for (const { option } of rows)
    for (const [label, value] of option.facts ?? []) {
      if (value.length > LONGEST_FACT) long.add(label)
      if (!option.detail?.includes(value)) counts.set(label, (counts.get(label) ?? 0) + 1)
    }
  const said = (label: string) =>
    needs.some((need) =>
      label
        .toLowerCase()
        .split(' ')
        .every((word) => need.label.toLowerCase().includes(word)),
    )
  return [...counts]
    .filter(([label, count]) => count >= rows.length / 3 && !long.has(label) && !said(label))
    .sort((a, b) => b[1] - a[1])
    .slice(0, MOST_FACTS)
    .map(([label]) => label)
}

export function CompareTable({
  trip,
  decision,
  rows,
  far,
  focused,
  onFocus,
  onTravel,
  edit,
}: {
  trip: TripOptions
  decision: TripDecision
  rows: OptionPrice[]
  far: Map<string, StayReach>
  focused: string | null
  onFocus: (id: string | null) => void
  onTravel: (from: string, to: string) => void
  edit: Edit
}) {
  const needs = decision.needs ?? []
  const facts = factColumns(rows, needs)
  const columns = 3 + needs.length + (far.size ? 1 : 0) + facts.length
  return (
    <TableFrame fill label={`Options for ${decision.title}`}>
      <EngineeringTable variant="text" rowHeaders selectedTone="primary">
        <thead>
          <tr>
            <ColumnHeader label="Option" />
            <ColumnHeader label="Price" />
            {needs.map((need) => (
              <ColumnHeader key={need.id} label={need.label} />
            ))}
            {far.size > 0 && <ColumnHeader label="To your places" />}
            {facts.map((label) => (
              <ColumnHeader key={label} label={label} />
            ))}
            <ColumnHeader label="Choose" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const { option, chosen, own, change } = row
            const mark = trip.work.marks[decision.id]?.[option.id]
            const fits = optionFit(trip, decision, option)
            const open = focused === option.id
            const reach = far.get(option.id)
            const found = foundPrice(trip, option)
            const Chevron = open ? ChevronDown : ChevronRight
            return (
              <Fragment key={option.id}>
                <tr
                  id={`option-${option.id}`}
                  data-testid={`option-${option.id}`}
                  aria-selected={chosen}
                  className={cn('align-top', mark === 'out' && 'opacity-60')}
                >
                  <th scope="row" className="min-w-52">
                    <button
                      type="button"
                      className="flex w-full items-start gap-1.5 text-left"
                      aria-expanded={open}
                      aria-label={`Details of ${optionName(option)}`}
                      onClick={() => onFocus(open ? null : option.id)}
                    >
                      <Chevron className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                      <span>
                        <span className="block font-semibold">{option.title}</span>
                        {option.detail && <span className="block text-muted-foreground">{option.detail}</span>}
                        <span className="mt-1 flex flex-wrap gap-1 empty:hidden">
                          {option.badge && <Badge variant="outline">{option.badge}</Badge>}
                          {option.ifYouHave && <Badge variant="outline">If you have {option.ifYouHave}</Badge>}
                          {bookingOf(trip, decision.id, option) && <Badge tone="success">Booked</Badge>}
                          {mark === 'shortlist' && <Badge tone="info">Shortlist</Badge>}
                          {mark === 'out' && <Badge>Ruled out</Badge>}
                        </span>
                      </span>
                    </button>
                  </th>
                  <td className="whitespace-nowrap">
                    <span className="block font-semibold">
                      <Money trip={trip} amount={own} />
                    </span>
                    {chosen ? (
                      <span className="text-muted-foreground">in the plan</span>
                    ) : (
                      <Change trip={trip} amount={change} />
                    )}
                    {found && <span className="block text-muted-foreground">{found}</span>}
                  </td>
                  {needs.map((need) => {
                    const fit = fits.find((item) => item.need.id === need.id)
                    if (!fit) return <td key={need.id}>–</td>
                    if (need.amount === undefined && need.wish) return <td key={need.id}>{fit.ok ? 'Yes' : 'No'}</td>
                    return (
                      <td key={need.id}>
                        <Badge tone={fit.ok ? 'success' : 'warning'}>
                          {need.amount === undefined ? (fit.ok ? 'Yes' : 'No') : fit.words}
                        </Badge>
                      </td>
                    )
                  })}
                  {far.size > 0 && <td className="whitespace-nowrap">{reach ? duration(reach.average) : '–'}</td>}
                  {facts.map((label) => (
                    <td key={label}>{option.facts?.find(([name]) => name === label)?.[1] ?? '–'}</td>
                  ))}
                  <td>
                    <ChooseButton decision={decision} option={option} chosen={chosen} edit={edit} />
                  </td>
                </tr>
                {open && (
                  <tr>
                    <td colSpan={columns} className="bg-background">
                      <div className="max-w-2xl space-y-2">
                        {option.summary && <p>{option.summary}</p>}
                        <OptionActions trip={trip} decision={decision} option={option} chosen={chosen} edit={edit} />
                        <OptionDetails
                          trip={trip}
                          decision={decision}
                          option={option}
                          far={reach}
                          onTravel={onTravel}
                        />
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </EngineeringTable>
    </TableFrame>
  )
}
