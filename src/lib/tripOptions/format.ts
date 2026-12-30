/** Words for money, dates and time, the same on the page, in the summary and for agents. Pure and DOM-free. */
import type { TripOptions } from './model'

export function money(amount: number, currency: string): string {
  const whole = Math.abs(amount - Math.round(amount)) < 0.005
  return new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(whole ? Math.round(amount) : amount)
}

export const signed = (amount: number, currency: string) => (amount > 0 ? '+' : '') + money(amount, currency)

/** The trip's money read in its second currency, or '' without one. */
export function converted(trip: TripOptions, amount: number): string {
  if (!trip.exchange) return ''
  const value = Math.round(amount / (trip.work.rate ?? trip.exchange.rate))
  return `${trip.exchange.currency} ${new Intl.NumberFormat('en-CA').format(value)}`
}

export function duration(minutes: number): string {
  const [hours, rest] = [Math.floor(Math.abs(minutes) / 60), Math.abs(minutes) % 60]
  return [hours && `${hours} h`, (rest || !hours) && `${rest} min`].filter(Boolean).join(' ')
}

export const shortDate = (date: string) =>
  date
    ? new Date(date + 'T00:00:00Z').toLocaleDateString('en-CA', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      })
    : ''
