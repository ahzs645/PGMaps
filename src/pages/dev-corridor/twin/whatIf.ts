/** What each added event and work does, and at which conditions. */
import {
  clock,
  eventKinds,
  isDrill,
  workKinds,
  type ConditionKind,
  type Intervention,
  type InterventionKind,
  type TwinCondition,
  type TwinSite,
} from './model'

/** The conditions whose models read each event or work. A test runs them all and holds this to the answers. */
const moves: Record<InterventionKind, readonly ConditionKind[]> = {
  rain: ['fire', 'fuel', 'river', 'erosion', 'slope', 'rain'],
  flood: ['river', 'erosion'],
  ground: ['slope'],
  wind: ['fire', 'wind', 'clearance'],
  quake: ['slope'],
  drainage: ['slope'],
  armour: ['erosion'],
  trim: ['clearance'],
  firebreak: ['fire'],
}
/** The conditions of a place that an event or work changes. What is on record or was measured once stays as it is. */
export const movedBy = (site: TwinSite, kind: InterventionKind) =>
  site.conditions.filter(
    (item) => moves[kind].includes(item.kind) && (item.kind === 'fuel' || kind === 'trim' || item.members.length > 0),
  )
/** The condition a what-if answers for: the one open, or the place's first. */
export const chosenAt = (site: TwinSite, condition: TwinCondition | null) => condition ?? site.conditions[0]
/** What can be tried here, split by whether it moves the chosen condition or only others of the place. */
export function offered(site: TwinSite, chosen: TwinCondition) {
  const kinds = [...eventKinds, ...workKinds]
  const useful = kinds.filter((kind) => movedBy(site, kind).length > 0)
  const own = useful.filter((kind) => movedBy(site, kind).includes(chosen))
  return {
    own,
    rest: useful.filter((kind) => !own.includes(kind)),
    left: kinds.filter((kind) => !useful.includes(kind)),
  }
}

/** Hours an event lasts. Work stays. */
const lasts: Partial<Record<InterventionKind, number>> = { rain: 12, flood: 8, wind: 8, quake: 1 }
/** Where planned work goes on the timeline: the models count it from when it is finished, trimming from its start. */
export const plannedAt = (kind: InterventionKind, start: number, hours: number) =>
  kind === 'trim' ? start : start + hours
/** The first and last hour of planned work. */
export const workHours = ({ kind, at, hours = 0 }: Pick<Intervention, 'kind' | 'at' | 'hours'>) =>
  kind === 'trim' ? { start: at, end: at + hours } : { start: at - hours, end: at }
export function whenWords(
  site: TwinSite,
  { kind, at, hours: work }: Pick<Intervention, 'kind' | 'at' | 'hours'>,
): string {
  if (work) {
    const { start, end } = workHours({ kind, at, hours: work })
    return `${clock(site, start)}, ${work} h of work, done ${clock(site, end, 'hour')}`
  }
  const hours = lasts[kind]
  return hours ? `${clock(site, at)} to ${clock(site, at + hours, 'hour')}` : `From ${clock(site, at)}`
}

const WIND = 1.8
/** What the added wind comes to: a speed where a station gives one, and what it pushes. */
export function windWhatIf(site: TwinSite, at: number): string {
  const moved = movedBy(site, 'wind')
  const pushed = [
    moved.some(({ kind }) => kind === 'fire') && 'blows the fire at the line',
    moved.some(({ kind }) => kind === 'clearance') && 'pushes branches at the wire',
  ]
    .filter(Boolean)
    .join(' and ')
  if (moved.length > 0 && moved.every(isDrill)) return `A storm ${pushed}, ${WIND} times as fast as the drill has it`
  const record = site.stations[0].wind.filter(([time]) => time >= at - 1 && time < at + lasts.wind!)
  const most = Math.max(0, ...record.map(([, speed]) => speed))
  return `Up to ${Math.round(most * WIND)} km/h where the record has ${Math.round(most)}${pushed && `. It ${pushed}`}`
}
