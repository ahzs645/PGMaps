/** Two branches of a what-if read against the outlook and against each other, in hours, runs and words. */
import { crossingTime, levelSpans, valueAt, type WatchSample } from '@pgmaps/geo-toolkit/calculations/watch'
import { atHour, failsAt, hourOn } from './failure'
import { formatReading, kindNames, midSentence, onRecord } from './model'
import type { Intervention, InterventionKind, TwinCondition, TwinSite } from './model'
import { movedBy } from './whatIf'

export interface Run {
  series: readonly WatchSample[]
  members: readonly (readonly WatchSample[])[]
}
/** What one run comes to for a condition, from now to the end of its outlook. */
export interface Outcome {
  /** Hours from now at which it reaches high risk: 0 where it stands there now, null where it never does. */
  at: number | null
  /** Hours it spends at high risk. */
  hours: number
  /** The worst reading. */
  worst: number
  /** Hours from now at which a slope would slide, or null. */
  fails: number | null
  /** Varied runs that pass the limit, out of how many. */
  runs: { past: number; of: number } | null
}

export function outcomeOf(condition: TwinCondition, { series, members }: Run): Outcome {
  const { rule } = condition
  const end = series[series.length - 1][0]
  const reaches = (samples: readonly WatchSample[]) => crossingTime(samples, rule.high, rule.direction, 0)
  const ahead = [valueAt(series, 0), ...series.filter(([time]) => time > 0).map(([, value]) => value)]
  return {
    at: reaches(series),
    hours: levelSpans(series, rule, 0, end)
      .filter(({ level }) => level === 'high')
      .reduce((sum, span) => sum + span.to - span.from, 0),
    worst: rule.direction === 'above' ? Math.max(...ahead) : Math.min(...ahead),
    fails: failsAt(condition, series),
    runs: members.length ? { past: members.filter((run) => reaches(run) !== null).length, of: members.length } : null,
  }
}

const NOW = 0.05
export const highNow = ({ at }: Outcome) => at !== null && at <= NOW
export const hourWords = (hours: number) =>
  Math.abs(hours) < 1
    ? `${Math.max(1, Math.round(Math.abs(hours) * 60))} min`
    : `${Math.round(Math.abs(hours)).toLocaleString('en-CA')} h`

/** How a run differs from another, by the first thing that tells them apart; null where nothing does. */
export function against(
  site: TwinSite,
  condition: TwinCondition,
  own: Outcome,
  other: Outcome,
  name: string,
): { better: boolean; words: string } | null {
  const hour = (time: number) => atHour(site, time, 0)
  if (own.fails === null && other.fails !== null)
    return { better: true, words: `never has the slope slide, where ${name} has it slide ${hour(other.fails)}` }
  if (own.fails !== null && other.fails === null)
    return { better: false, words: `would make the slope slide ${hour(own.fails)}` }
  if (own.at === null && other.at !== null)
    return {
      better: true,
      words: `keeps it out of high risk through this outlook, where ${name} gets there ${highNow(other) ? 'now' : hour(other.at)}`,
    }
  if (own.at !== null && other.at === null)
    return { better: false, words: `takes it to high risk ${hour(own.at)}, where ${name} never gets there` }
  if (own.at !== null && other.at !== null && Math.abs(own.at - other.at) >= 0.25) {
    const gained = own.at - other.at
    return gained > 0
      ? { better: true, words: `holds off high risk for ${hourWords(gained)} longer than ${name}` }
      : { better: false, words: `brings high risk ${hourWords(gained)} sooner than ${name}` }
  }
  const longer = own.hours - other.hours
  if (Math.abs(longer) >= 1)
    return longer < 0
      ? {
          better: true,
          words: `cuts the time at high risk by ${hourWords(longer)}, to ${hourWords(own.hours)} against ${hourWords(other.hours)} in ${name}`,
        }
      : {
          better: false,
          words: `adds ${hourWords(longer)} at high risk, ${hourWords(own.hours)} against ${hourWords(other.hours)} in ${name}`,
        }
  if (own.runs && other.runs && own.runs.past !== other.runs.past)
    return {
      better: own.runs.past < other.runs.past,
      words: `takes ${own.runs.past} of ${own.runs.of} runs past the limit, against ${other.runs.past} in ${name}`,
    }
  const [a, b] = [formatReading(condition, own.worst), formatReading(condition, other.worst)]
  if (a === b) return null
  return {
    better: condition.rule.direction === 'above' ? own.worst < other.worst : own.worst > other.worst,
    words: `takes the worst ${condition.readingOf} to ${a}, against ${b} in ${name}`,
  }
}

const list = (words: string[]) =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
/** What was added as one phrase, each kind named once: "rain and drainage". */
export const kindList = (items: readonly Pick<Intervention, 'kind'>[]) =>
  list([...new Set(items.map(({ kind }) => kindNames[kind].toLowerCase()))])
/** The conditions of a place an event or work acts on, each name once: "river in flood and bank erosion". */
export const movesWords = (site: TwinSite, kind: InterventionKind) =>
  list([...new Set(movedBy(site, kind).map((item) => midSentence(item.name)))])

/** What a branch does to a condition against the outlook, in one sentence. */
export function branchWords(
  site: TwinSite,
  condition: TwinCondition,
  name: string,
  items: readonly Intervention[],
  own: Outcome,
  outlook: Outcome,
): string {
  if (!items.length) return `${name} is empty, so it is the plain outlook.`
  const acting = items.filter((item) => movedBy(site, item.kind).includes(condition))
  if (!acting.length)
    return `${name} changes nothing here: ${kindList(items)} ${new Set(items.map(({ kind }) => kind)).size > 1 ? 'do' : 'does'} not act on ${midSentence(condition.name)}.`
  const change = against(site, condition, own, outlook, 'the outlook')
  const what = `${name} (${kindList(acting)})`
  return change ? `${what} ${change.words}.` : `${what} changes nothing you would see here.`
}

/** Which branch comes out better for a condition, and by how much. */
export function verdict(
  site: TwinSite,
  condition: TwinCondition,
  a: Outcome,
  b: Outcome,
  held: { A: readonly Intervention[]; B: readonly Intervention[] } = { A: [], B: [] },
): string {
  const name = (branch: 'A' | 'B') => {
    const acting = held[branch].filter((item) => movedBy(site, item.kind).includes(condition))
    return `Branch ${branch}${acting.length ? ` (${kindList(acting)})` : ''}`
  }
  if (onRecord(condition)) return 'This is on record, so neither branch changes it.'
  const [first, second] = [against(site, condition, a, b, 'branch B'), against(site, condition, b, a, 'branch A')]
  if (first?.better) return `${name('A')} is better. It ${first.words}.`
  if (second?.better) return `${name('B')} is better. It ${second.words}.`
  return 'Branches A and B come out the same here.'
}

/** The hour of high risk, as a table cell. */
export const reachWords = (site: TwinSite, outcome: Outcome) =>
  outcome.at === null ? 'Not reached' : highNow(outcome) ? 'High now' : hourOn(site, outcome.at, -1e4)
/** Under it: the hours gained or lost on the outlook, or for how long it stays high where it is high already. */
export function gainWords(own: Outcome, outlook: Outcome): string {
  if (own.at === null) return outlook.at === null ? '' : 'held off'
  if (outlook.at === null) return 'never, in the outlook'
  if (highNow(own) && highNow(outlook)) {
    const longer = own.hours - outlook.hours
    const stays = `for ${hourWords(own.hours)}`
    return Math.abs(longer) < 1 ? stays : `${stays}, ${hourWords(longer)} ${longer > 0 ? 'more' : 'less'}`
  }
  const gained = own.at - outlook.at
  return Math.abs(gained) < 0.25 ? 'same hour' : `${hourWords(gained)} ${gained > 0 ? 'later' : 'sooner'}`
}
export const runsWords = ({ runs }: Outcome) => (runs ? `${runs.past} of ${runs.of} runs` : 'no runs')

/** The first hour from an event's start at which a run reads differently from the outlook on screen, or null. */
export function showsAt(condition: Pick<TwinCondition, 'digits'>, own: Run, outlook: Run): number | null {
  const step = 0.5 * 10 ** -condition.digits
  const at = own.series.find(([time, value]) => time > 0 && Math.abs(value - valueAt(outlook.series, time)) >= step)
  return at?.[0] ?? null
}
/** The hour at which a run stands furthest from the outlook. */
export const widestAt = (own: Run, outlook: Run) =>
  own.series.reduce(
    (best, [time, value]) => {
      const gap = Math.abs(value - valueAt(outlook.series, time))
      return gap > best.gap + 1e-9 ? { time, gap } : best
    },
    { time: 0, gap: 0 },
  ).time
