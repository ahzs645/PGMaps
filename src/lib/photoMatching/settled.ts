/**
 * Whether the best of several candidate cameras stands clear of the rest. Repeated bays, look-alike ridges and rows of
 * the same door all give a second camera that fits about as well as the first; then the search has not settled it, and
 * the person has to.
 *
 * Free of DOM and network access.
 */
export type Contender = {
  /** Higher is better, on one scale for the whole list. */
  value: number
  bearing: number
  /** Metres in the scene, any two level axes. */
  place: readonly [number, number]
}

const turn = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)

/** Two cameras a person would call different views. */
export const differentView = (
  a: Pick<Contender, 'bearing' | 'place'>,
  b: Pick<Contender, 'bearing' | 'place'>,
  { degrees = 10, metres = 8 }: { degrees?: number; metres?: number } = {},
) => turn(a.bearing, b.bearing) >= degrees || Math.hypot(a.place[0] - b.place[0], a.place[1] - b.place[1]) >= metres

/**
 * The contenders that fit about as well as the best and look somewhere else, by index. Empty when it is settled.
 * `within` is the share of the best's value another may fall short by and still tie.
 */
export function tiedWith(contenders: readonly Contender[], within: number): number[] {
  if (contenders.length < 2) return []
  let best = 0
  contenders.forEach((c, i) => {
    if (c.value > contenders[best].value) best = i
  })
  const top = contenders[best]
  const floor = top.value - Math.abs(top.value) * within
  return contenders.flatMap((c, i) => (i !== best && c.value >= floor && differentView(c, top) ? [i] : []))
}
