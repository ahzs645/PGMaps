export const VIEWS = ['access', 'who', 'help', 'build', 'bus'] as const
export type View = (typeof VIEWS)[number]
/** Chosen like a service, and counted instead of timed. */
export const JOBS = 'jobs'

export const minutesText = (minutes: number) =>
  minutes >= 0 && Number.isFinite(minutes) ? `${Math.round(minutes)} min` : 'Over 90 min'
export const percentText = (share: number) => `${Math.round(share * 100)}%`
