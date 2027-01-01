/**
 * Money in more than one currency. A price stays in the currency it was found in, the trip adds up in its own, and any
 * currency with a rate can be shown instead. A rate is what one of a currency costs in the trip's. Pure and DOM-free.
 */
import { money } from './format'
import type { MoneyIn, TripOptions } from './model'
import { roundMoney } from './round'

/** The rate used now: one kept with the trip, else the file's, else the one a price was saved with. */
export function rateOf(trip: TripOptions, { currency, rate }: MoneyIn): number | undefined {
  if (!currency || currency === trip.currency) return 1
  return trip.work.rates?.[currency]?.rate ?? (currency === trip.exchange?.currency ? trip.exchange.rate : rate)
}

/** An amount in the trip's currency, not rounded. */
export const inTrip = (trip: TripOptions, amount: number, from: MoneyIn) => amount * (rateOf(trip, from) ?? 1)

/** What to write beside an amount in another currency: the rate goes with it, for a day when nobody else knows one. */
export function keptIn(trip: TripOptions, currency: string | undefined): MoneyIn {
  if (!currency || currency === trip.currency) return {}
  const rate = rateOf(trip, { currency })
  if (rate === undefined) throw Error(`No rate for ${currency} yet. Set what 1 ${currency} costs in ${trip.currency}.`)
  return { currency, rate }
}

/** Every currency the trip can be read in, its own first. */
export const tripCurrencies = (trip: TripOptions): string[] => [
  trip.currency,
  ...[...new Set([...(trip.exchange ? [trip.exchange.currency] : []), ...Object.keys(trip.work.rates ?? {})])].filter(
    (currency) => currency !== trip.currency,
  ),
]

/** The currency amounts are shown in. */
export const shownCurrency = (trip: TripOptions): string =>
  trip.work.show && rateOf(trip, { currency: trip.work.show }) ? trip.work.show : trip.currency

/** An amount of the trip's currency in another, to its smallest coin. */
export const convertTo = (trip: TripOptions, amount: number, currency: string) =>
  roundMoney(amount / (rateOf(trip, { currency }) ?? 1), currency)

/** An amount of the trip's currency in the one people read it in, as a number and in words. */
export const shownAmount = (trip: TripOptions, amount: number) => convertTo(trip, amount, shownCurrency(trip))
export const shown = (trip: TripOptions, amount: number) => money(shownAmount(trip, amount), shownCurrency(trip))
export const shownChange = (trip: TripOptions, amount: number) => (amount > 0 ? '+' : '') + shown(trip, amount)

/** A second currency to give amounts in: the one shown, or while that is the trip's own, the file's second. */
export const alsoIn = (trip: TripOptions): string | undefined =>
  shownCurrency(trip) === trip.currency ? trip.exchange?.currency : shownCurrency(trip)
/** "CAD 2,962", or '' with only one currency. */
export function readAlso(trip: TripOptions, amount: number, currency = alsoIn(trip)): string {
  if (!currency) return ''
  return `${currency} ${new Intl.NumberFormat('en-CA').format(Math.round(convertTo(trip, amount, currency)))}`
}

/** An amount as it was found, when that was in another currency than the trip's: "CA$40.36". */
export const asFound = (trip: TripOptions, amount: number, { currency }: MoneyIn): string =>
  currency && currency !== trip.currency ? `${currency} ${money(amount, currency)}` : ''

/** The currencies something here is priced or read in, besides the trip's own. */
export function usedCurrencies(trip: TripOptions): string[] {
  const found = new Set<string | undefined>([trip.exchange?.currency, trip.work.show])
  for (const [currency, { set }] of Object.entries(trip.work.rates ?? {})) if (set) found.add(currency)
  const options = [...trip.decisions, ...trip.work.decisions].flatMap((decision) => decision.options)
  for (const option of [...options, ...Object.values(trip.work.options).flat()])
    for (const { currency } of [...(option.rules ?? []), ...(option.costs ?? [])]) found.add(currency)
  for (const { currency } of Object.values(trip.work.bookings)) found.add(currency)
  for (const seen of Object.values(trip.work.prices))
    for (const { currency } of Object.values(seen)) found.add(currency)
  return [...found].flatMap((currency) => (currency && currency !== trip.currency ? [currency] : []))
}

/** "1 CAD = ¥112.55", and where from. */
export function rateWords(trip: TripOptions, currency: string): string {
  const rate = rateOf(trip, { currency })
  const kept = trip.work.rates?.[currency]
  if (!rate) return ''
  const from = !kept ? 'from the file' : kept.set ? 'set by hand' : `${kept.by}, ${kept.date}`
  const digits = new Intl.NumberFormat('en-CA', { maximumSignificantDigits: 5 }).format(rate)
  return `1 ${currency} = ${digits} ${trip.currency}, ${from}`
}

/** Every rate in use on one line, each source named once: "1 CAD = 112.61 JPY, 1 USD = 161.7 JPY (Bank of Canada, 2030-03-04)". */
export function ratesInUse(trip: TripOptions): string {
  const bySource = new Map<string, string[]>()
  for (const currency of usedCurrencies(trip)) {
    const [rate, ...from] = rateWords(trip, currency).split(', ')
    if (rate) bySource.set(from.join(', '), [...(bySource.get(from.join(', ')) ?? []), rate])
  }
  return [...bySource].map(([from, rates]) => `${rates.join(', ')} (${from})`).join(', ')
}

// --- Rates from a central bank -------------------------------------------------------------------

export interface RateTable {
  /** What one of each currency is worth in a currency of the table's own choosing. */
  worth: Record<string, number>
  date: string
  by: string
}
type Fetch = (url: string) => Promise<{ ok: boolean; json(): Promise<unknown> }>

export function readBankOfCanada(value: unknown): RateTable {
  const list = (value as { observations?: Record<string, unknown>[] } | null)?.observations ?? []
  // Currencies the bank stopped following come along with an old date.
  const latest = list.reduce<Record<string, unknown> | undefined>(
    (best, entry) => (!best || String(entry.d) > String(best.d) ? entry : best),
    undefined,
  )
  const worth: Record<string, number> = { CAD: 1 }
  for (const [key, entry] of Object.entries(latest ?? {})) {
    const currency = /^FX([A-Z]{3})CAD$/.exec(key)?.[1]
    const cad = Number((entry as { v?: string } | null)?.v)
    if (currency && cad > 0) worth[currency] = cad
  }
  if (Object.keys(worth).length < 2) throw Error('The Bank of Canada gave no rates.')
  return { worth, date: String(latest?.d), by: 'Bank of Canada' }
}

export function readEcb(value: unknown): RateTable {
  const { base, date, rates } = (value ?? {}) as { base?: string; date?: string; rates?: Record<string, number> }
  if (!base || !date || !rates) throw Error('The European Central Bank gave no rates.')
  const worth = Object.fromEntries(Object.entries(rates).flatMap(([key, rate]) => (rate > 0 ? [[key, 1 / rate]] : [])))
  return { worth: { ...worth, [base]: 1 }, date, by: 'European Central Bank' }
}

/** Neither address says anything about the trip. */
const SOURCES: [url: string, read: (value: unknown) => RateTable][] = [
  ['https://www.bankofcanada.ca/valet/observations/group/FX_RATES_DAILY/json?recent=1', readBankOfCanada],
  ['https://api.frankfurter.dev/v1/latest?base=CAD', readEcb],
]

/** The newest daily rates that have the trip's currency, from the first source that answers. */
export async function fetchRates(fetch: Fetch, currency: string): Promise<RateTable> {
  let problem: unknown
  for (const [url, read] of SOURCES)
    try {
      const response = await fetch(url)
      if (!response.ok) throw Error('The source of exchange rates did not answer.')
      const table = read(await response.json())
      if (!table.worth[currency]) throw Error(`${table.by} has no rate for ${currency}.`)
      return table
    } catch (error) {
      problem = error
    }
  throw problem
}
