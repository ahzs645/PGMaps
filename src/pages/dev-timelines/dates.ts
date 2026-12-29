export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const LONG_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

/** Days since 1970 of a YYYY-MM-DD date. */
export const dayNumber = (iso: string) => Date.parse(`${iso}T12:00Z`) / 864e5

export function partsOf(iso: string) {
  const [year, month, day] = iso.split('-').map(Number)
  return { year, month: month - 1, day }
}

/** "Mar 4, 2024" */
export function niceDate(iso: string) {
  const { year, month, day } = partsOf(iso)
  return `${MONTHS[month]} ${day}, ${year}`
}

const digits = (value: number) =>
  value > 9 ? [String(Math.floor(value / 10)), String(value % 10)] : ['', String(value)]

/** A date cut into the parts the rolling readout turns one by one. */
export const dayRoll = (month: number, day: number) => [MONTHS[month], ...digits(day)]
export function isoRoll(iso: string) {
  const { year, month, day } = partsOf(iso)
  const [first, ...rest] = String(year)
  return [...dayRoll(month, day), ` ${first}`, ...rest]
}

export const plural = (count: number, one: string) => `${count.toLocaleString('en-CA')} ${one}${count === 1 ? '' : 's'}`
