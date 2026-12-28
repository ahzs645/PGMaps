export const VIEWS = ['access', 'who', 'help', 'build'] as const
export type View = (typeof VIEWS)[number]

export const minutesText = (minutes: number) =>
  minutes >= 0 && Number.isFinite(minutes) ? `${Math.round(minutes)} min` : 'Over 90 min'
export const percentText = (share: number) => `${Math.round(share * 100)}%`
