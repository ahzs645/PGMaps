/** What the colour of a shared point says. Two that disagree are dashed as well, so colour is not alone in saying it. */
import { AGREES } from './pairs'

export const pointColours = { agrees: '#257de0', off: '#f47230', unknown: '#00b894' } as const
export type PointState = keyof typeof pointColours
export const stateOfPoint = (off?: number): PointState =>
  off === undefined ? 'unknown' : off <= AGREES ? 'agrees' : 'off'
export const dashOf = (state: PointState) => (state === 'off' ? '5 3' : undefined)

export const degrees = (off: number) => `${off < 10 ? off.toFixed(1) : Math.round(off)}°`
