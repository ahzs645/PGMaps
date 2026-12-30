/**
 * Compact, restartable puzzles. 'work' holds the dial offset, pack selection,
 * eliminated choices or tension. 'pull' is distance recovered.
 */
export type Challenge = 'tent' | 'pulley' | 'spacer' | 'chain' | 'winch' | 'pack'
export type Work = { index: number; pegs: number; work: number; pull: number }
export const unloaded = { work: 0, pull: 0 }
const diagonal = [0, 2, 1, 3]
export const stakeOrder = (index: number) => diagonal.map((i) => (i + index) % 4)
export const windFrom = ['NW', 'NE', 'SE', 'SW']

export const packOptions = [
  ['Water', 4],
  ['Laundry', 3],
  ['Trail food', 2],
  ['Heavy tins', 3],
  ['Tent', 4],
  ['Paper roll', 1],
] as const
export const packCapacity = 11
export const essentials = 1 + 4 + 16 + 32
export const loadOf = (mask: number) =>
  packOptions.reduce((kg, [, weight], i) => kg + ((1 << i) & mask ? weight : 0), 0)

export const dial = (r: Work) => (r.work + 2 + ((r.index * 5) % 8)) % 12
export const haul = (r: Work) => 21 + Math.floor(r.pull / 30) * 3
export const maxTension = 90

export type Result = 'done' | 'continue' | { error: string }
export function workOn(r: Work, game: Challenge, input: number): Result {
  if (game === 'tent') {
    const order = stakeOrder(r.index)
    if (input < 0 || input >= order.length || order.slice(0, r.pegs).includes(input)) return 'continue'
    if (input !== order[r.pegs]) return { error: 'The fly is catching the wind. Stake the marked corner first.' }
    return ++r.pegs === 4 ? 'done' : 'continue'
  }
  if (game === 'pack') {
    if (input >= 0 && input < packOptions.length) {
      r.work ^= 1 << input
      return 'continue'
    }
    if (input !== packOptions.length) return 'continue'
    if (loadOf(r.work) > packCapacity) return { error: 'Too heavy. Leave some gear behind.' }
    if ((r.work & essentials) !== essentials) return { error: 'Keep water, trail food, the tent and a paper roll.' }
    return 'done'
  }
  if (game === 'winch') {
    if (input === 1) {
      r.work = Math.max(0, r.work - 37)
      return 'continue'
    }
    if (input !== 0) return 'continue'
    r.work += haul(r)
    if (r.work > maxTension) {
      r.work = 15
      r.pull = Math.max(r.pull - 10, 0)
      return { error: 'The line slipped. Ease off before the next pull reaches red.' }
    }
    r.pull = Math.min(100, r.pull + (r.work >= 48 ? 32 : 12))
    return r.pull === 100 ? 'done' : 'continue'
  }
  if (input === 0 || input === 1) {
    r.work = (r.work + (input === 0 ? 11 : 1)) % 12
    return 'continue'
  }
  if (input !== 2) return 'continue'
  return dial(r) === 0 ? 'done' : { error: 'The marks are apart. Turn the gold notch toward the green one.' }
}

/** Only used to prepare an isolated practice start and in the playthrough test.
 * Resolve past puzzles by applying their normal inputs to the temporary run. */
export function practiceAction(r: Work, game: Challenge) {
  if (game === 'tent') return stakeOrder(r.index)[r.pegs]
  if (game === 'pack') {
    const missing = r.work ^ essentials
    return missing ? Math.floor(Math.log2(missing)) : packOptions.length
  }
  if (game === 'winch') return r.work + haul(r) > maxTension ? 1 : 0
  return dial(r) === 0 ? 2 : dial(r) > 6 ? 1 : 0
}
