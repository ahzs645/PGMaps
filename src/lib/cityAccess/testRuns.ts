import type { BuildStep } from './types'

/** The share of runs in which each link is among the first `count` built. */
export function shareAmongFirst(runs: Pick<BuildStep, 'link'>[][], links: number, count: number): number[] {
  const times = new Array<number>(links).fill(0)
  for (const steps of runs) for (const { link } of steps.slice(0, count)) times[link]++
  return times.map((total) => total / runs.length)
}

export const FIRMNESS = ['firm', 'likely', 'depends'] as const
export type Firmness = (typeof FIRMNESS)[number]

/** How far a place among the first links survives other assumptions. */
export const firmness = (share: number): Firmness => (share >= 0.8 ? 'firm' : share >= 0.5 ? 'likely' : 'depends')
