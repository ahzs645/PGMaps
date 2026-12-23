/** What moved between two hours of a replay: the list shown after the clock jumps. */
import { missionMinutes } from '@pgmaps/geo-toolkit/calculations/mission-plan'
import {
  levelSpans,
  riskLevel,
  valueAt,
  type RiskLevel,
  type WatchSample,
} from '@pgmaps/geo-toolkit/calculations/watch'
import { atHour, failsAt, hourOn } from './failure'
import { formatReading, hoursApart, isDrill, onRecord, type TwinCondition, type TwinSite } from './model'
import type { Mission } from './store'

export interface Change {
  id: string
  kind: 'slide' | 'level' | 'reading' | 'hotspots' | 'mission'
  title: string
  place?: string
  /** What happened, with its hour. */
  detail: string
  /** Old and new reading, with the unit. */
  values?: [from: string, to: string]
  level: RiskLevel
  condition?: string
  mission?: string
  drill?: boolean
  /** The graver, the higher in the list. */
  weight: number
}

const MOMENT = 0.01
const rank: Record<RiskLevel, number> = { low: 0, medium: 1, high: 2 }
const words: Record<RiskLevel, string> = { low: 'Low risk', medium: 'Medium risk', high: 'High risk' }

/** The least move of a reading worth a line: half the way from its medium limit to its high one. */
function matters({ rule, digits }: TwinCondition, move: number) {
  const scale = rule.medium === undefined ? Math.abs(rule.high) / 4 : Math.abs(rule.high - rule.medium) / 2
  return Math.abs(move) >= Math.max(scale, 10 ** -digits)
}

function conditionChanges(
  site: TwinSite,
  condition: TwinCondition,
  series: readonly WatchSample[],
  from: number,
  to: number,
): Change[] {
  const { rule } = condition
  const [low, high] = [Math.min(from, to), Math.max(from, to)]
  const [was, is] = [valueAt(series, from), valueAt(series, to)]
  // A moment on: a marker takes the clock to the very hour a limit is passed.
  const [before, after] = [from, to].map((time) => riskLevel(valueAt(series, time + MOMENT), rule))
  const spans = levelSpans(series, rule, low + MOMENT, high + MOMENT)
  const base = {
    title: condition.name,
    place: condition.place,
    condition: condition.id,
    drill: isDrill(condition),
    values: [formatReading(condition, was), formatReading(condition, is)] as [string, string],
    level: after,
  }
  const hour = (time: number) => hourOn(site, time, to)
  const out: Change[] = []
  const fails = failsAt(condition, series)
  if (fails !== null && fails > low && fails <= high)
    out.push({
      ...base,
      id: `${condition.id}-slide`,
      kind: 'slide',
      title: 'The slope would slide',
      // The reading that hour, not the one it came back to.
      values: [formatReading(condition, was), formatReading(condition, valueAt(series, fails))],
      detail:
        to >= fails
          ? `Its factor of safety went under 1 ${atHour(site, fails, to)}. It reads ${formatReading(condition, is)} now, but a slide is not undone.`
          : `Not yet: its factor of safety goes under 1 ${atHour(site, fails, to)}`,
      level: 'high',
      weight: 9,
    })
  // The rest of the row says how it got from one level to the other, or past one and back.
  const worst = spans.reduce((a, b) => (rank[b.level] > rank[a.level] ? b : a), spans[0])
  const limit = (level: RiskLevel) => {
    const value = level === 'high' ? rule.high : rule.medium
    return value === undefined || onRecord(condition) ? '' : ` (limit ${formatReading(condition, value)})`
  }
  if (before !== after) {
    const [earlier, later] = from < to ? [before, after] : [after, before]
    const rises = rank[later] > rank[earlier]
    // The last time inside the jump it came to the level it ends on.
    const turn = spans[spans.length - 1]
    const crossed = hour(turn.from)
    const top = rises ? later : earlier
    const passed =
      worst && rank[worst.level] > rank[top]
        ? `, after ${words[worst.level].toLowerCase()} from ${hour(worst.from)} to ${hour(worst.to)}`
        : ''
    out.push({
      ...base,
      id: condition.id,
      kind: 'level',
      weight: rank[after] * 2 + (rises === from < to ? 2 : 1),
      detail:
        from < to
          ? rises
            ? `${words[later]}${limit(top)} from ${crossed}${passed}`
            : `Down to ${words[later].toLowerCase()} from ${crossed}${passed}`
          : rises
            ? `${words[later]}${limit(top)} comes later, ${atHour(site, turn.from, to)}`
            : `Still ${words[earlier].toLowerCase()} here, until ${hour(spans[0].to)}`,
    })
  } else if (worst && rank[worst.level] > rank[after])
    out.push({
      ...base,
      id: condition.id,
      kind: 'level',
      weight: rank[worst.level] * 2 + 1,
      detail: `${words[worst.level]}${limit(worst.level)} in between, ${hour(worst.from)} to ${hour(worst.to)}`,
    })
  else if (!onRecord(condition) && matters(condition, is - was))
    out.push({
      ...base,
      id: condition.id,
      kind: 'reading',
      weight: rank[after] * 2 + 0.5,
      detail: `${words[after]} at both hours`,
    })
  return out
}

function missionChange(site: TwinSite, mission: Mission, from: number, to: number): Change | null {
  if (mission.site !== site.id || mission.stopped) return null
  const [low, high] = [Math.min(from, to), Math.max(from, to)]
  const start = mission.start
  const end = start + (mission.closedAt ?? missionMinutes(mission.phases)) / 60
  const inside = (time: number) => time > low && time <= high
  if (!inside(start) && !inside(end)) return null
  const hour = (time: number) => hourOn(site, time, to)
  const [begins, ends] =
    mission.kind === 'satellite' ? ['Passes over', 'Pass ends'] : [to >= start ? 'Set off' : 'Sets off', 'back']
  const detail =
    inside(start) && inside(end) && mission.kind !== 'satellite'
      ? `${begins} ${hour(start)}, ${ends} ${hour(end)}`
      : inside(start)
        ? `${begins} ${hour(start)}`
        : mission.kind === 'satellite'
          ? `${ends} ${hour(end)}`
          : to >= end
            ? `Back ${hour(end)}`
            : `Out until ${hour(end)}`
  return {
    id: mission.id,
    kind: 'mission',
    title: mission.title,
    place: `${mission.id}, simulated`,
    detail,
    level: 'low',
    weight: 0,
    mission: mission.id,
  }
}

function hotspotChange(site: TwinSite, from: number, to: number): Change | null {
  // Going back, the clock un-sees them: that is not news.
  const passes = (site.fire?.passes ?? []).filter(({ time, count }) => time > from && time <= to && count > 0)
  if (!passes.length) return null
  const count = passes.reduce((sum, pass) => sum + pass.count, 0)
  const last = passes[passes.length - 1].time
  const fire = site.conditions.find(({ kind }) => kind === 'fire')
  return {
    id: 'hotspots',
    kind: 'hotspots',
    title: `${count} new fire ${count === 1 ? 'detection' : 'detections'}`,
    place: `${passes.length} satellite ${passes.length === 1 ? 'pass' : 'passes'}, on record`,
    detail: `Last seen ${hourOn(site, last, to)}${last > 0 ? '. The map draws only those seen by now.' : ''}`,
    level: 'medium',
    weight: 3.5,
    condition: fire?.id,
  }
}

/** What changed enough to matter, gravest first, with practice drills behind everything real. */
export function changesBetween(
  site: TwinSite,
  seriesOf: (condition: TwinCondition) => readonly WatchSample[],
  missions: readonly Mission[],
  from: number,
  to: number,
): Change[] {
  if (from === to) return []
  const grave = new Map(site.conditions.map((item) => [item.id, item.consequence]))
  return [
    ...site.conditions.flatMap((item) => conditionChanges(site, item, seriesOf(item), from, to)),
    ...[hotspotChange(site, from, to), ...missions.map((item) => missionChange(site, item, from, to))],
  ]
    .filter((item) => item !== null)
    .sort(
      (a, b) =>
        Number(!!a.drill) - Number(!!b.drill) ||
        b.weight - a.weight ||
        (grave.get(b.condition ?? '') ?? 0) - (grave.get(a.condition ?? '') ?? 0),
    )
}

/** A nudge of the clock is not a jump, unless something passed a limit in it. */
export const isJump = (from: number, to: number, changes: readonly Change[]) =>
  Math.abs(to - from) >= 2 ||
  (Math.abs(to - from) >= 0.4 && changes.some(({ kind }) => kind === 'level' || kind === 'slide'))

/** The hour the list compares with: "Sun 14, 12:00, 24 h earlier". */
export const againstWords = (site: TwinSite, from: number, to: number) =>
  `${hourOn(site, from, to)}, ${hoursApart(Math.abs(to - from))} ${to > from ? 'earlier' : 'later'}`
