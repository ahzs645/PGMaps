/** Whether the campus's folding gates are shut: by the hours of their shop, or as somebody wants to see them. No DOM. */
import { isOpen, readCampusTime, type Hours } from './openHours'

export const gateChoices = { hours: 'By its hours', open: 'Open', shut: 'Closed' } as const
export type GateChoice = keyof typeof gateChoices
export const readGateChoice = (kept: unknown): GateChoice =>
  (Object.keys(gateChoices) as GateChoice[]).find((one) => one === kept) ?? 'hours'
/** The one shop on the campus that has such a gate, as `campus-directory.json` names it. */
export const GATE_SHOP = 'bookstore'
/** The floors with one (`gate` in `indoor-halls.json`). */
export const gatedFloors: ReadonlySet<string> = new Set(['1'])

/** The moment of a photo's time. One without a zone is of the campus's own clock. */
export function momentOf(time: string | undefined): Date | undefined {
  if (!time) return undefined
  const zoned = /([zZ]|[+-]\d{2}:\d{2})$/.test(time)
  const at = zoned ? new Date(time) : readCampusTime(time.slice(0, 16).replace(' ', 'T'))
  return at && !Number.isNaN(at.getTime()) ? at : undefined
}
/** Open where the hour or the hours are not known, as nobody would photograph a shop from behind its gate. */
export const gateIsOpen = (choice: GateChoice, hours: Hours | undefined, at: Date | undefined) =>
  choice === 'hours' ? !hours || !at || isOpen(hours, at) : choice === 'open'
