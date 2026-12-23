/** What each added event and work does, and at which conditions. */
import { clock, isDrill, type ConditionKind, type Intervention, type InterventionKind, type TwinSite } from './model'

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
  site.conditions.filter((item) => moves[kind].includes(item.kind) && item.members.length > 0)

/** Hours an event lasts. Work stays. */
const lasts: Partial<Record<InterventionKind, number>> = { rain: 12, flood: 8, wind: 8, quake: 1 }
export function whenWords(site: TwinSite, { kind, at }: Pick<Intervention, 'kind' | 'at'>): string {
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
  const blows = site.stations[0].wind.filter(([time]) => time >= at - 1 && time < at + lasts.wind!)
  const most = Math.max(0, ...blows.map(([, speed]) => speed))
  return `Up to ${Math.round(most * WIND)} km/h where ${at > 0 ? 'the forecast' : 'the record'} has ${Math.round(most)}${pushed && `. It ${pushed}`}`
}
