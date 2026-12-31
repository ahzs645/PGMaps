/** The options, days and costs as rows, for the page's table with its sorting, filters and CSV. */
import { defineTableSource } from '@/components/map/useMapTable'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { shownAmount, shownCurrency } from '@/lib/tripOptions/currency'
import type { CostItem, TripDecision, TripOption, TripOptions } from '@/lib/tripOptions/model'
import { bookingOf, unitWords, unitsNeeded } from '@/lib/tripOptions/party'
import { staysByReach } from '@/lib/tripOptions/places'
import { unmetNeeds } from '@/lib/tripOptions/rules'
import {
  compareOptions,
  decisionApplies,
  tripDecisions,
  type OptionPrice,
  type ResolvedDay,
  type ResolvedTrip,
} from '@/lib/tripOptions/resolve'

export interface OptionTableRow extends OptionPrice {
  decision: TripDecision
  mark: string
  /** The rooms or pods for everyone, for a stay. */
  needs: string
  booked: boolean
  /** Average one-way minutes to the places wanted in its area. */
  near: number | null
  /** The decision's needs it leaves unmet, or that it fits. */
  fit: string
}
type CostRow = CostItem & { key: string; when: string; dayNumber: number | null }

const MARKS = { shortlist: 'Shortlist', out: 'Ruled out' }
const stateOf = (trip: TripOptions, decision: TripDecision, option: TripOption, chosen: boolean) =>
  chosen ? 'Chosen' : (MARKS[trip.work.marks[decision.id]?.[option.id]] ?? '')

const needsOf = (trip: TripOptions, decision: TripDecision, option: TripOption) => {
  const needed = unitsNeeded(trip, decision, option)
  return needed ? unitWords(needed) : ''
}

export const optionRowId = (decision: string, option: string) => `${decision}/${option}`

/** Options of the decision open now, or of every decision that applies. */
export function optionRows(trip: TripOptions, now: ResolvedTrip, open: TripDecision | undefined): OptionTableRow[] {
  const decisions = open
    ? [open]
    : tripDecisions(trip).filter((decision) => decisionApplies(trip, decision, now.chosen, now.party))
  return decisions.flatMap((decision) => {
    const far = staysByReach(trip, decision)
    return compareOptions(trip, decision).map((row) => ({
      ...row,
      near: far.get(row.option.id)?.average ?? null,
      fit: decision.needs
        ? unmetNeeds(trip, decision, row.option)
            .map(({ need, words }) => `${need.label}: ${words}`)
            .join(', ') || 'Yes'
        : '',
      decision,
      needs: needsOf(trip, decision, row.option),
      booked: !!bookingOf(trip, decision.id, row.option),
      mark: stateOf(trip, decision, row.option, row.chosen),
    }))
  })
}

export function tableSources(trip: TripOptions | null, now: ResolvedTrip | null, options: OptionTableRow[]) {
  const currency = trip ? shownCurrency(trip) : ''
  const cash = (amount: number) => (trip ? shownAmount(trip, amount) : amount)
  const costs: CostRow[] = [
    ...(now?.days ?? []).flatMap((day) =>
      day.costs.map((item, index) => ({
        ...item,
        key: `${day.index}-${index}`,
        when: day.date,
        dayNumber: day.index + 1,
      })),
    ),
    ...(now?.other ?? []).map((item, index) => ({ ...item, key: `other-${index}`, when: '', dayNumber: null })),
  ]
  return [
    defineTableSource<OptionTableRow>({
      id: 'options',
      label: 'Options',
      rows: options,
      columns: [
        textColumn('decision', 'Decision', (row) => row.decision.title, { width: 150 }),
        textColumn('option', 'Option', (row) => row.option.title, { width: 200 }),
        textColumn('detail', 'Room or rate', (row) => row.option.detail ?? '', { width: 240 }),
        numberColumn('own', `Price (${currency})`, (row) => cash(row.own)),
        numberColumn('total', `Trip total (${currency})`, (row) => cash(row.total)),
        numberColumn('change', `Change (${currency})`, (row) => cash(row.change)),
        numberColumn('travel', 'Travel change (min)', (row) => row.travelChange),
        numberColumn('near', 'To your places (min)', (row) => row.near),
        textColumn('fit', 'Enough', (row) => row.fit),
        textColumn('state', 'State', (row) => row.mark),
        textColumn('basis', 'Price is', (row) => (row.estimate ? 'Estimate' : 'Seen')),
        textColumn('needs', 'Needs', (row) => row.needs),
        textColumn('booked', 'Booked', (row) => (row.booked ? 'Yes' : '')),
        textColumn('cancel', 'Cancellation', (row) => row.option.cancel ?? '', { width: 260 }),
      ],
      getRowId: (row) => optionRowId(row.decision.id, row.option.id),
      getRowCenter: (row) => row.option.at ?? null,
      emptyMessage: 'Open a trip to compare its options.',
    }),
    defineTableSource<ResolvedDay>({
      id: 'days',
      label: 'Days',
      rows: now?.days ?? [],
      columns: [
        numberColumn('day', 'Day', (row) => row.index + 1),
        textColumn('date', 'Date', (row) => row.date),
        textColumn('title', 'Plan', (row) => row.plan?.title ?? '', { width: 260 }),
        textColumn('from', 'Starts', (row) => row.plan?.timeline[0]?.from ?? ''),
        textColumn('to', 'Ends', (row) => row.plan?.timeline.at(-1)?.to ?? ''),
        numberColumn('total', `Charged (${currency})`, (row) => cash(row.total)),
      ],
      getRowId: (row) => `day/${row.index}`,
      getRowCenter: () => null,
      emptyMessage: 'Open a trip to see its days.',
    }),
    defineTableSource<CostRow>({
      id: 'costs',
      label: 'Costs',
      rows: costs,
      columns: [
        numberColumn('day', 'Day', (row) => row.dayNumber),
        textColumn('date', 'Date', (row) => row.when),
        textColumn('category', 'Category', (row) => row.category, { width: 140 }),
        textColumn('label', 'What', (row) => row.label, { width: 320 }),
        numberColumn('amount', `Amount (${currency})`, (row) => cash(row.amount)),
        numberColumn('paid', `Paid (${currency})`, (row) => cash(row.paid ?? 0)),
        textColumn('basis', 'Price is', (row) => (row.basis === 'estimate' ? 'Estimate' : 'Seen')),
      ],
      getRowId: (row) => `cost/${row.key}`,
      getRowCenter: () => null,
      emptyMessage: 'Open a trip to see its costs.',
    }),
  ]
}
