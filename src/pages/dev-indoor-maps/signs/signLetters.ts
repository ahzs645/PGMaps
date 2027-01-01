/**
 * The letters of a sign as outlines: the Arimo and the Tinos of SignForge (`vendor/signforge`, SIL Open Font License). The map
 * and the walk build them as solids, so a curve becomes as few straight pieces as still look round. No DOM, and nothing
 * only a bundler can load: the dev server reads this too.
 */
import { pointInRing } from '../../../lib/geo/pointInRing.ts'
import { capital, plain } from '../../../../vendor/signforge/src/road/plain.ts'
import { turning, type Patch, type Spot } from './cutShape.ts'
import { straight } from './straight.ts'

export const faces = { sans: 'Plain', serif: 'With serifs', narrow: 'Narrow, with serifs' } as const
export type Face = keyof typeof faces

/** How far a straight piece may be off its curve, as a share of a tall letter. */
const ROUND = 0.012
/** What a sign may say that the faces have under another name. */
const alike: Record<string, string> = { '’': "'", '‘': "'", '“': '"', '”': '"', '–': '-', '—': '-', '\u00a0': ' ' }
const glyphOf = (letter: string, face: Face) => {
  const own = alike[letter] ?? letter
  return Object.hasOwn(plain[face], own) ? plain[face][own] : undefined
}
/** Whether every character of the words can be drawn. */
export const hasLetters = (words: string, face: Face = 'sans') =>
  [...words].every((letter) => /\s/.test(letter) || glyphOf(letter, face) !== undefined)

/** The rings of a letter one unit tall that stands on 0. The faces have no other commands. */
function rings(outline: string): Spot[][] {
  const out: Spot[][] = []
  let ring: Spot[] = []
  for (const [, command, rest] of outline.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    const numbers = (rest.match(/-?[\d.]+/g) ?? []).map(Number)
    const spots = Array.from(
      { length: numbers.length / 2 },
      (_, i): Spot => [numbers[2 * i] / capital, 1 - numbers[2 * i + 1] / capital],
    )
    if (command === 'M') out.push((ring = [spots[0]]))
    else if (command === 'L') ring.push(...spots)
    else if (command !== 'Z') {
      const points = [ring.at(-1)!, ...spots]
      const bend = Math.max(
        ...points
          .slice(2)
          .map(([x, y], i) =>
            Math.hypot(x - 2 * points[i + 1][0] + points[i][0], y - 2 * points[i + 1][1] + points[i][1]),
          ),
      )
      const steps = Math.ceil(Math.sqrt((bend * (command === 'C' ? 3 : 1)) / ((4 * ROUND) / 2)))
      for (let k = 1; k <= steps; k++) {
        let left = points
        while (left.length > 1)
          left = left
            .slice(1)
            .map(
              ([x, y], i): Spot => [
                left[i][0] + ((x - left[i][0]) * k) / steps,
                left[i][1] + ((y - left[i][1]) * k) / steps,
              ],
            )
        ring.push(left[0])
      }
    }
  }
  return out.map((one) => straight([...one, one[0]], ROUND).slice(0, -1)).filter((one) => one.length > 2)
}
const known = new Map<string, Patch[]>()
/** A letter's pieces with their holes, which run the other way round. */
function letterOf(face: Face, letter: string, outline: string): Patch[] {
  const key = face + letter
  let patches = known.get(key)
  if (!patches) {
    const all = rings(outline).map((ring) => ({ ring, size: turning(ring) }))
    const way = Math.sign(all.reduce((best, { size }) => (Math.abs(size) > Math.abs(best) ? size : best), 0))
    patches = all
      .filter(({ size }) => size * way > 0)
      .map(({ ring: outline }) => {
        const holes = all
          .filter(({ ring, size }) => size * way < 0 && pointInRing(ring[0][0], ring[0][1], outline))
          .map(({ ring }) => ring)
        return holes.length ? { outline, holes } : { outline }
      })
    known.set(key, patches)
  }
  return patches
}

/**
 * The words with their left end at 0 and standing on 0. `size` is the height of a tall letter in metres. `hasLetters` tells
 * whether it can draw them all.
 */
export function written(words: string, size: number, face: Face = 'sans'): { patches: Patch[]; wide: number } {
  const patches: Patch[] = []
  let x = 0
  for (const letter of words) {
    const glyph = glyphOf(letter, face)
    if (!glyph) continue
    const [advance, outline] = glyph
    const put = (ring: readonly Spot[]) => ring.map(([r, u]): Spot => [x + r * size, u * size])
    for (const { outline: round, holes } of letterOf(face, alike[letter] ?? letter, outline))
      patches.push({ outline: put(round), ...(holes && { holes: holes.map(put) }) })
    x += (advance / capital) * size
  }
  return { patches, wide: x }
}
