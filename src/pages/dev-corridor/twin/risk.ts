import { crossingShare } from '@pgmaps/geo-toolkit/calculations/watch'
import { piecewiseTimeScale } from '@pgmaps/geo-toolkit/calculations/piecewise-time'
import { hoursApart, inHours, isDrill, onRecord, type TwinAsset, type TwinCondition, type TwinSite } from './model'
import { missionOver, missionRunning, type Decision, type Live, type Mission } from './store'
import { approvedPlan, workFor } from './WorkPlan'

export interface RiskRow extends Live {
  id: string
  site: TwinSite
  asset: TwinAsset
  drill: boolean
  /** Who has it, in a few words; empty while nobody does. */
  hand: string
  decision: Decision
}

/** Hours either side of each replay's own now, so places replayed in different years share one axis. */
export const riskAxis = piecewiseTimeScale([
  { from: -3, to: 0, share: 0.7 },
  { from: 0, to: 24, share: 6.3 },
  { from: 24, to: 72, share: 3 },
])
export const riskTicks = [
  { time: 0, label: 'Now' },
  { time: 6, label: '6 h' },
  { time: 12, label: '12 h' },
  { time: 24, label: '24 h' },
  { time: 48, label: '2 days' },
  { time: 72, label: '3 days' },
]

export const shows = ['decide', 'hand', 'closed'] as const
export type Show = (typeof shows)[number]
/** A condition someone is already out on is in hand, whether or not anyone pressed Acknowledge. */
export const showOf = ({ decision, hand }: Pick<RiskRow, 'decision' | 'hand'>): Show =>
  decision === 'dismissed' || decision === 'cleared' ? 'closed' : hand ? 'hand' : 'decide'

const trips = { drone: 'Drone', crew: 'Crew', satellite: 'Satellite' }
export function handWords(decision: Decision, missions: readonly Mission[]): string {
  const out = missions.filter((item) => !missionOver(item))
  const running = out.find(missionRunning)
  if (running) return running.kind === 'drone' ? 'Drone flying' : `${trips[running.kind]} out`
  const next = [...out].sort((a, b) => a.start - b.start)[0]
  if (next) return next.start > 0.02 ? `${trips[next.kind]} ${inHours(next.start)}` : `${trips[next.kind]} ready`
  return decision === 'acted' ? 'Acted on' : decision === 'acknowledged' ? 'Acknowledged' : ''
}

/** Past the limit first, the gravest of them on top; then by the hour the limit is reached; then what never does. */
export const byTime = (a: Live, b: Live) => {
  const hour = (item: Live) => (item.level === 'high' ? -1 : (item.crossing ?? Infinity))
  const [x, y] = [hour(a), hour(b)]
  return x === y ? b.condition.consequence - a.condition.consequence : x - y
}
/** The same, with what is made up for practice behind everything real. */
export const realFirst = (a: Live, b: Live) =>
  Number(isDrill(a.condition)) - Number(isDrill(b.condition)) || byTime(a, b)

export const whenWords = ({ level, crossing }: Live) =>
  level === 'high' ? 'Now' : crossing === null ? 'Not ahead' : inHours(Math.max(crossing, 0.03))

/** What stands behind the hour: a report, a reading, or how many of the varied runs get there inside a day. */
export function runsWords({ condition, level }: Live): string {
  if (onRecord(condition)) return 'Reported'
  if (level === 'high') return 'Already high'
  if (condition.likelihood || !condition.members.length) return 'No runs'
  const share = crossingShare(condition.members, condition.rule, 0, 24)
  return `${Math.round(share * condition.members.length)} of ${condition.members.length} runs`
}

/** Hours from now by which the planned work must start to be done before the limit; null where that is not a question. */
export function workBy({ condition, level, crossing }: Live): number | null {
  if (level === 'high' || crossing === null || !condition.actions.some(({ kind }) => kind === 'plan')) return null
  return crossing - workFor(condition.kind).hours
}
export function workNote(item: Live, site: TwinSite): string {
  const by = workBy(item)
  if (by === null) return ''
  const { hours } = workFor(item.condition.kind)
  const { start } = approvedPlan(item.condition, site)
  const over = start + hours - item.crossing!
  if (by <= 0)
    return `The planned work takes about ${hours} h, longer than is left. Send what is quicker first: a notice, or people to watch it.`
  return over > 0
    ? `The planned work takes about ${hours} h and is drafted to start ${inHours(start)}. That ends ${hoursApart(over)} too late: it has to start within ${hoursApart(by)}.`
    : `The planned work takes about ${hours} h. Drafted to start ${inHours(start)}, it is done ${hoursApart(-over)} before it reaches high risk.`
}

/** The first reading on record past the limit, where the replay goes on to see one. It may have passed it earlier: nobody looked in between. */
export const reallyAt = ({ recorded, rule }: TwinCondition): number | null =>
  recorded?.series.find(
    ([time, value]) => time >= 0 && (rule.direction === 'above' ? value >= rule.high : value <= rule.high),
  )?.[0] ?? null

export type Arrange = 'when' | 'place' | 'line' | 'matrix'
export interface RiskGroup {
  id: string
  title: string
  detail?: string
  /** Shut until asked for: nothing in it is getting worse. */
  folded?: boolean
  rows: RiskRow[]
}
export function arrange(rows: readonly RiskRow[], by: Arrange, day: (site: TwinSite) => string): RiskGroup[] {
  if (by === 'when' || by === 'matrix') {
    const real = rows.filter((row) => !row.drill)
    const soon = (row: RiskRow) => row.level !== 'high' && row.crossing !== null
    return [
      { id: 'now', title: 'High now', rows: real.filter((row) => row.level === 'high') },
      { id: 'day', title: 'High within 24 h', rows: real.filter((row) => soon(row) && row.crossing! <= 24) },
      { id: 'later', title: 'High later', rows: real.filter((row) => soon(row) && row.crossing! > 24) },
      {
        id: 'drills',
        title: 'Practice drills',
        detail: 'made up',
        rows: rows.filter((row) => row.drill && (row.level === 'high' || soon(row))),
      },
      {
        id: 'under',
        title: 'Stays under high',
        folded: true,
        rows: rows.filter((row) => row.level !== 'high' && row.crossing === null),
      },
    ].filter((group) => group.rows.length)
  }
  const groups = new Map<string, RiskGroup>()
  for (const row of rows) {
    const id = by === 'place' ? row.site.id : row.asset.id
    const group = groups.get(id) ?? {
      id,
      title: by === 'place' ? row.site.name : row.asset.name,
      detail: by === 'place' ? day(row.site) : row.asset.operator === row.asset.name ? undefined : row.asset.operator,
      rows: [],
    }
    group.rows.push(row)
    groups.set(id, group)
  }
  // Rows come in order, so the place with the most pressing one leads.
  return [...groups.values()]
}
