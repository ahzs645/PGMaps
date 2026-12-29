/**
 * Made-up days for the live view. Each has a time, and most have a place, that change what `simulate.ts` says about
 * the doors, rooms and devices near it. None is a record of anything at UNBC. No DOM, no clock, no random numbers.
 */
import type { CampusStats, StatPlace } from '../campusStatsTypes'
import type { LiveBuilding } from './buildings'
import { chance, type Minutes } from './simulate'

export const scenarios = [
  { id: 'normal', label: 'Normal day', at: 615, words: '' },
  { id: 'busy', label: 'Full house', at: 780, words: 'Every room that can be booked is taken all day.' },
  { id: 'fire', label: 'Fire alarm', at: 795, words: 'Smoke at 13:10. Everyone is out until 13:50.' },
  { id: 'power', label: 'Power cut', at: 670, words: 'Part of the building is without power from 11:00 to 12:30.' },
  { id: 'cold', label: 'Heating failure', at: 840, words: 'A heating pump stops at 7:05 and is fixed at 17:00.' },
  {
    id: 'forced',
    label: 'Forced door',
    at: 1300,
    words: 'An outside door opens at 21:32 while all are locked.',
  },
] as const
export type ScenarioId = (typeof scenarios)[number]['id']

const times: Record<ScenarioId, readonly [Minutes, Minutes]> = {
  normal: [0, 0],
  busy: [0, 1440],
  fire: [790, 830],
  power: [660, 750],
  cold: [425, 1020],
  forced: [1292, 1312],
}
/** A scenario in one building. */
export interface Story {
  id: ScenarioId
  from: Minutes
  to: Minutes
  place?: StatPlace
  /** Metres round the place, on every floor, that it reaches. */
  reach: number
}
const likely: Partial<Record<ScenarioId, RegExp>> = {
  fire: /kitchen|coffee|lab|equipment|studio/i,
  cold: /classroom|lecture|gym/i,
}
export function storyOf(stats: Pick<CampusStats, 'rooms' | 'targets'>, building: LiveBuilding, id: ScenarioId): Story {
  const [from, to] = times[id]
  const story = { id, from, to, reach: building.reach }
  if (id === 'normal' || id === 'busy') return story
  const inside = ({ storey }: StatPlace) => building.floors.includes(storey)
  const pool = id === 'forced' ? stats.targets('exit').filter(inside) : stats.rooms.filter(inside)
  const start = pool.filter(({ storey }) => storey === building.start)
  const floor = start.length ? start : pool
  const named = floor.filter(({ name }) => likely[id]?.test(name))
  const list = named.length ? named : floor
  return { ...story, place: list[Math.floor(chance('scenario', building.id, id) * list.length)] }
}

export const during = ({ from, to }: Story, at: Minutes) => at >= from && at < to
export const near = ({ place, reach }: Story, { at }: { at: readonly number[] }) =>
  !!place && Math.hypot(place.at[0] - at[0], place.at[1] - at[1]) <= reach
/** Nobody is inside, for an alarm or for the night. */
export const emptied = (story: Story, at: Minutes) =>
  (story.id === 'fire' && during(story, at)) || (story.id === 'forced' && at >= 21 * 60)
export const unpowered = (story: Story, at: Minutes, point: { at: readonly number[] }) =>
  story.id === 'power' && during(story, at) && near(story, point)
