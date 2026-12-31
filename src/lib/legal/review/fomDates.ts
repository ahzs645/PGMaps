type DateCheck = { start: string; end: string; compareStart?: string; compareEnd?: string; help: string }

/** Calendar evidence for the dates the distinct FSP and BC Timber Sales rules ask about. */
export const FOM_DATE_CHECKS = {
  'fom-years': {
    start: 'Review and comment opening date',
    end: 'Permit application date',
    compareStart: 'Portal review opening date',
    help: 'Use the date the application was submitted. Record any applicable deadline adjustment separately.',
  },
  'bcts-fom-after-expiry': {
    start: 'Review and comment closing date',
    end: 'Planned activity date',
    compareStart: 'Portal review closing date',
    help: 'Use the date of the specific activity under review. If the records give expiry dates, compare the last dates the map is stated to be in effect. Record any applicable exception separately.',
  },
  'fom-review-days': {
    start: 'Review opening date once both notices were out',
    end: 'Review closing date',
    compareStart: 'Portal review opening date',
    compareEnd: 'Portal review closing date',
    help: 'Use the boundary when comments closed. If the notice gives an inclusive last day, identify the closing boundary before comparing it with the portal.',
  },
  'bcts-fom-review-days': {
    start: 'Review opening date once both notices were out',
    end: 'Review closing date',
    compareStart: 'Portal review opening date',
    compareEnd: 'Portal review closing date',
    help: 'Use the boundary when comments closed. If the notice gives an inclusive last day, identify the closing boundary before comparing it with the portal.',
  },
  'bcts-fom-notice-days': {
    start: 'Later of the website and newspaper publication dates',
    end: 'Operating period start date',
    help: 'Use the date both publication requirements were met.',
  },
} satisfies Record<string, DateCheck>

export type FomDateFact = keyof typeof FOM_DATE_CHECKS
export const FOM_DATE_EVIDENCE_PREFIX = 'FOM date records. '
const SOURCE_LABEL = ' Sources: '
const NOTICE_EXPIRY = 'Notice expiry date'
const PORTAL_EXPIRY = 'Portal expiry date'

const DAY_MS = 86_400_000
const readDay = (date: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000')) return NaN
  const ms = Date.parse(date)
  return Number.isFinite(ms) && isoDay(ms) === date ? ms : NaN
}
const isoDay = (ms: number) => new Date(ms).toISOString().split('T')[0]

// Add calendar years. February 29 uses the last day of February in a non-leap year.
function anniversary(start: number, years: number) {
  const date = new Date(start)
  const month = date.getUTCMonth()
  date.setUTCFullYear(date.getUTCFullYear() + years)
  if (date.getUTCMonth() !== month) date.setUTCDate(0)
  return date.getTime()
}

type DateRecords = {
  start: string
  end: string
  portalStart?: string
  portalEnd?: string
  noticeExpiry?: string
  portalExpiry?: string
}

type DateResult =
  | { status: 'missing' | 'invalid'; message: string }
  | { status: 'conflict'; evidence: string; message: string }
  | { status: 'ready'; evidence: string; message: string; value: number | boolean }

export function fomDateCheck(id: string): FomDateFact | undefined {
  return Object.prototype.hasOwnProperty.call(FOM_DATE_CHECKS, id) ? (id as FomDateFact) : undefined
}

export function withFomDateSource(evidence: string, source: string) {
  return evidence + SOURCE_LABEL + source.trim()
}

/** Read the date fields from the saved evidence when the review moves a question or reopens it. */
export function restoreFomDateEvidence(fact: FomDateFact, saved = '') {
  const check: DateCheck = FOM_DATE_CHECKS[fact]
  const sourceIndex = saved.indexOf(SOURCE_LABEL)
  const records = sourceIndex === -1 ? saved : saved.slice(0, sourceIndex)
  const sentences = records.replace(/\.$/, '').split('. ')
  const date = (label?: string) => {
    if (!label) return ''
    const prefix = label + ' '
    const value = sentences.find((sentence) => sentence.startsWith(prefix))?.slice(prefix.length) ?? ''
    return Number.isFinite(readDay(value)) ? value : ''
  }
  return {
    dates: {
      start: date(check.start),
      end: date(check.end),
      portalStart: date(check.compareStart),
      portalEnd: date(check.compareEnd),
      noticeExpiry: date(NOTICE_EXPIRY),
      portalExpiry: date(PORTAL_EXPIRY),
    },
    source: sourceIndex === -1 ? '' : saved.slice(sourceIndex + SOURCE_LABEL.length),
  }
}

export function calculateFomDates(fact: FomDateFact, records: DateRecords): DateResult {
  const check: DateCheck = FOM_DATE_CHECKS[fact]
  const { start, end } = records
  const portalStart = check.compareStart && records.portalStart
  const portalEnd = check.compareEnd && records.portalEnd
  const bctsWindow = fact === 'bcts-fom-after-expiry'
  const noticeExpiry = bctsWindow && records.noticeExpiry
  const portalExpiry = bctsWindow && records.portalExpiry
  if ([start, end, portalStart, portalEnd, noticeExpiry, portalExpiry].some((d) => d && !Number.isFinite(readDay(d))))
    return { status: 'invalid', message: 'Enter valid calendar dates.' }
  const bctsAnniversary = bctsWindow && start ? isoDay(anniversary(readDay(start), 3)) : undefined
  const evidence = [
    start && `${check.start} ${start}.`,
    end && `${check.end} ${end}.`,
    portalStart && `${check.compareStart} ${portalStart}.`,
    portalEnd && `${check.compareEnd} ${portalEnd}.`,
    noticeExpiry && `${NOTICE_EXPIRY} ${noticeExpiry}.`,
    portalExpiry && `${PORTAL_EXPIRY} ${portalExpiry}.`,
  ]
    .filter(Boolean)
    .join(' ')
  if ((start && portalStart && start !== portalStart) || (end && portalEnd && end !== portalEnd))
    return {
      status: 'conflict',
      message: 'The notice and portal dates differ. Record both and leave the legal question open.',
      evidence: `${evidence} The notice and portal dates differ.`,
    }
  const statedExpiries = [noticeExpiry, portalExpiry].filter(Boolean)
  if (new Set([...statedExpiries, ...(bctsAnniversary ? [bctsAnniversary] : [])]).size > 1) {
    const anniversaryNote = bctsAnniversary ? ` Three-year anniversary from review close ${bctsAnniversary}.` : ''
    return {
      status: 'conflict',
      message: 'The expiry dates disagree. Record the dates and leave the legal question open.',
      evidence: `${evidence}${anniversaryNote} The expiry dates disagree.`,
    }
  }
  if (!start || !end) return { status: 'missing', message: 'Enter both dates to calculate a value.' }
  const startDay = readDay(start)
  const endDay = readDay(end)
  if (fact !== 'bcts-fom-notice-days' && endDay < startDay)
    return { status: 'invalid', message: 'The second date must be on or after the first.' }

  let value: number | boolean
  let message: string
  if (fact === 'bcts-fom-after-expiry') {
    const cutoff = anniversary(startDay, 3)
    value = endDay > cutoff
    message = `Three-year anniversary ${isoDay(cutoff)}. Activity is ${value ? 'after' : 'on or before'} that date.`
  } else if (fact === 'fom-years') {
    const cutoff = anniversary(startDay, 3)
    let years = Number(end.slice(0, 4)) - Number(start.slice(0, 4))
    if (endDay < anniversary(startDay, years)) years--
    const previous = anniversary(startDay, years)
    value = years + (endDay - previous) / (anniversary(startDay, years + 1) - previous)
    const timing = endDay === cutoff ? 'on' : endDay < cutoff ? 'before' : 'after'
    message = `${value.toFixed(3)} calendar years. The application is ${timing} the three-year anniversary (${isoDay(cutoff)}).`
  } else {
    value = (endDay - startDay) / DAY_MS
    message = `${value} calendar ${Math.abs(value) === 1 ? 'day' : 'days'}.`
  }

  return { status: 'ready', evidence: `${evidence} ${message}`, message, value }
}
