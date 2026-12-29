/**
 * Letters as strokes, for the words of a sign that photographs show clearly. Each stroke is a row of points, two digits
 * each: right and up on a grid four wide, where 2 is the line the letters stand on, 6 the top of a small letter and 8 of
 * a tall one. No DOM.
 */
const strokes: Record<string, string> = {
  A: '022842 1434',
  B: '02083847463505 3544433202',
  C: '4738180703123243',
  D: '02082837433202',
  E: '42020848 0535',
  F: '020848 0535',
  G: '473818070312324345 4525',
  H: '0208 4248 0545',
  I: '2228',
  J: '3833221203',
  K: '0208 4804 1542',
  L: '080242',
  M: '0208254842',
  N: '02084248',
  O: '180703123243473818',
  P: '02083847463505',
  Q: '180703123243473818 2442',
  R: '02083847463505 2542',
  S: '473818070615354443321203',
  T: '0848 2822',
  U: '080312324348',
  V: '082248',
  W: '0812263248',
  X: '0842 0248',
  Y: '082548 2522',
  Z: '08480242',
  a: '4642 4536160503123243',
  b: '0802 0516364543321203',
  c: '4536160503123243',
  d: '4842 4536160503123243',
  e: '04444536160503123243',
  f: '38281712 0636',
  g: '4641301001 4536160503123243',
  h: '0208 0516364542',
  i: '2225 2728',
  j: '25211001 2728',
  k: '0208 3603 1432',
  l: '2228',
  m: '0206 05162522 25364542',
  n: '0206 0516364542',
  o: '160503123243453616',
  p: '0006 0516364543321203',
  q: '4046 4536160503123243',
  r: '0206 041636',
  s: '45361605143443321203',
  t: '28231232 0636',
  u: '0603123243 4642',
  v: '062246',
  w: '0612253246',
  x: '0642 0246',
  y: '0622 4610',
  z: '06460242',
  '1': '172822',
  '0': '180703123243473818',
  '2': '071838474602 0242',
  '3': '07183847463525 354443321203',
  '4': '32380444',
  '5': '480805354443321203',
  '6': '4738180703123243443504',
  '7': '084822',
  '8': '180706153546473818 150403123243443515',
  '9': '031232434738180706153546',
  '/': '0248',
  '-': '0545',
  '.': '2223',
}
/** The first and last column of the letters that are not four wide. */
const narrow: Record<string, [number, number]> = { I: [2, 2], i: [2, 2], l: [2, 2], t: [0, 3], r: [0, 3], '1': [1, 2] }
/** Between two letters, and for a space, on the same grid. */
const [GAP, SPACE] = [1.7, 3.4]

/** Whether every character of the words can be drawn. */
export const hasLetters = (words: string) => [...words].every((letter) => /\s/.test(letter) || letter in strokes)

export type Corner = [right: number, up: number]
/**
 * The words as flat strips, with their left end at 0 and standing on 0. `size` is the height of a tall letter and `bold`
 * a stroke's width, both in metres. `hasLetters` tells whether it can draw them all.
 */
export function written(words: string, size: number, bold = size * 0.13): { strips: Corner[][]; wide: number } {
  const cell = size / 6
  const strips: Corner[][] = []
  let x = 0
  for (const letter of words) {
    if (letter === ' ') x += SPACE - GAP
    const own = strokes[letter]
    if (!own) continue
    const [from, to] = narrow[letter] ?? [0, 4]
    for (const stroke of own.split(' ')) {
      const points = [...stroke.matchAll(/../g)].map(
        ([[right, up]]): Corner => [(x + Number(right) - from) * cell, (Number(up) - 2) * cell],
      )
      points.slice(1).forEach(([r, u], i) => {
        const [q, v] = points[i]
        const long = Math.hypot(r - q, u - v)
        // Half a stroke past each end, so that two strips meet at a corner.
        const [a, b] = [((r - q) / long) * (bold / 2), ((u - v) / long) * (bold / 2)]
        strips.push([
          [q - a + b, v - b - a],
          [r + a + b, u + b - a],
          [r + a - b, u + b + a],
          [q - a - b, v - b + a],
        ])
      })
    }
    x += to - from + GAP
  }
  return { strips, wide: Math.max(0, x - GAP) * cell }
}
