/** The made-up day: its hours, and the steady numbers that every made-up value comes from. No DOM and no clock. */

/** Minutes after midnight. */
export type Minutes = number
export const DAY = { from: 7 * 60, to: 22 * 60 } as const
export const clockText = (minutes: Minutes) =>
  Math.floor(minutes / 60) + ':' + String(Math.floor(minutes % 60)).padStart(2, '0')

/** A steady number from 0 up to 1 for a name. */
export function chance(...parts: (string | number)[]) {
  let hash = 0x811c9dc5
  for (const char of parts.join('|')) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193)
  // Names that differ only at the end would otherwise be close together.
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d)
  hash = Math.imul(hash ^ (hash >>> 12), 0x297a2d39)
  return ((hash ^ (hash >>> 15)) >>> 0) / 2 ** 32
}
