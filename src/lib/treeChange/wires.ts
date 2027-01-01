type Size = { width: number; height: number }
/** The highest return in each cell, and the share of its returns that are over 2 m. */
type Survey = { cells: Float32Array; high: Float32Array }

/** Metres a wire hangs above whatever is under it, and above the ground, at least. */
const CLEAR = 3
const LOWEST = 5
const SEE_THROUGH = 0.6
/** Metres along a wire that are looked at, and how many of them have to have some of it. */
const ALONG = 24
const MOSTLY = 0.7
/** Across a wire there is little else like it. In woods the tops of spruces are as many every way. */
const SELDOM = 0.35
const DIRECTIONS = 16

/** The heights with everything narrower than 3 m taken away, or 5 m for two rings: the best such square's lowest cell. */
function withoutNarrow(cells: Float32Array, { width, height }: Size, rings: number) {
  let out = cells
  for (const pick of [Math.min, Math.max])
    for (let ring = 0; ring < rings; ring++) out = extreme(out, width, height, pick)
  return out
}

/**
 * What stands under anything narrow. Several wires together can be 4 m across, and so can a hedge, but a hedge stops the
 * laser: the wider ones count only where few of a cell's returns, `high`, are from up there.
 */
function beneathNarrow({ cells, high }: Survey, size: Size) {
  const [three, five] = [withoutNarrow(cells, size, 1), withoutNarrow(cells, size, 2)]
  return three.map((height, i) => (high[i] < SEE_THROUGH ? five[i] : height))
}

/** The least or the most of each cell and its eight neighbours. A cell with no height is passed over. */
function extreme(cells: Float32Array, width: number, height: number, pick: (a: number, b: number) => number) {
  const over = (from: Float32Array, step: number, length: number, at: (i: number) => number) => {
    const out = new Float32Array(from.length)
    for (let i = 0; i < from.length; i++) {
      let best = from[i]
      const place = at(i)
      for (const near of [place > 0 ? from[i - step] : NaN, place < length - 1 ? from[i + step] : NaN])
        if (!Number.isNaN(near)) best = Number.isNaN(best) ? near : pick(best, near)
      out[i] = best
    }
    return out
  }
  return over(
    over(cells, 1, width, (i) => i % width),
    width,
    height,
    (i) => Math.floor(i / width),
  )
}

/**
 * Marks power lines and their poles: cells standing well clear of what is `beneath` them, in a straight run with others
 * at their height. The outer 25 m are not marked: too little of a wire is seen from there.
 */
function findWires(cells: Float32Array, beneath: Float32Array, { width, height }: Size) {
  // The top of each narrow thing, and far below anything elsewhere.
  const narrow = cells.map((top, i) => (top >= LOWEST && top - beneath[i] >= CLEAR ? top : -1000))
  const steps = 2 * ALONG + 1
  // For each direction, how far on in the grid the cells at each metre along it are: on the line, and to each side.
  const passed = Array.from({ length: DIRECTIONS }, (_, d) => {
    const angle = (Math.PI * d) / DIRECTIONS
    const [dx, dy] = [Math.cos(angle), Math.sin(angle)]
    return Int32Array.from({ length: 3 * steps }, (_step, k) => {
      const [along, side] = [Math.floor(k / 3) - ALONG, (k % 3) - 1]
      return Math.round(along * dy + side * dx) * width + Math.round(along * dx - side * dy)
    })
  })
  /** How many metres of a stretch have a narrow cell within `CLEAR` of this one's height. */
  const count = (i: number, near: Int32Array, from: number, to: number) => {
    const top = narrow[i]
    let some = 0
    for (let k = 3 * from; k <= 3 * to; k += 3)
      if (
        Math.abs(narrow[i + near[k]] - top) < CLEAR ||
        Math.abs(narrow[i + near[k + 1]] - top) < CLEAR ||
        Math.abs(narrow[i + near[k + 2]] - top) < CLEAR
      )
        some++
    return some
  }
  const half = ALONG / 2
  const enough = MOSTLY * (ALONG + 1)
  const wires = new Uint8Array(cells.length)
  for (let y = ALONG + 1; y < height - ALONG - 1; y++)
    for (let x = ALONG + 1; x < width - ALONG - 1; x++) {
      const i = y * width + x
      if (narrow[i] < 0) continue
      for (let d = 0; d < DIRECTIONS && !wires[i]; d++) {
        // Through this cell, or ending at it: in quarters, and the cell itself.
        const near = passed[d]
        const [b, c] = [count(i, near, half, ALONG - 1), count(i, near, ALONG + 1, ALONG + half)]
        if (Math.max(b, c) + half + 1 < enough) continue
        const [a, e] = [count(i, near, 0, half - 1), count(i, near, ALONG + half + 1, steps - 1)]
        if (Math.max(b + c, a + b, c + e) + 1 < enough) continue
        const across = count(i, passed[(d + DIRECTIONS / 2) % DIRECTIONS], half, ALONG + half)
        if (across <= SELDOM * (ALONG + 1)) wires[i] = 1
      }
    }
  return wires
}

/** The heights without the wires that either survey has: a wire sways, and one survey can miss part of it. */
export function dropWires(surveys: Survey[], size: Size) {
  const beneath = surveys.map((survey) => beneathNarrow(survey, size))
  const found = surveys.map(({ cells }, i) => findWires(cells, beneath[i], size))
  const either = Float32Array.from(found[0], (_, i) => Math.max(...found.map((one) => one[i])))
  const near = extreme(either, size.width, size.height, Math.max)
  return surveys.map(({ cells }, which) =>
    cells.map((top, i) => (near[i] && top - beneath[which][i] >= CLEAR ? beneath[which][i] : top)),
  )
}
