/**
 * Maximum over a disc round every cell centre of a dense grid: the grid-wide counterpart of the
 * wetness screen's "wettest cell within the buffer of a station" (`screenWetness`).
 *
 * The disc is the station's test applied at a cell centre: the cells whose centres lie within
 * `radiusM` (+1e-9) of it. It is split into its rows: row offset `dr` keeps the cells within
 * `halfWidth(dr)` columns. A centred running maximum of half-width w comes from the one of w − 1 by
 * one more max of its two neighbours, so the filter grows w from 0 to the widest row and, at each w,
 * folds in the rows whose half-width is w: about (R + 2R + 1) · N comparisons for a disc R cells
 * across instead of π R² · N by brute force, with three grids of memory.
 */

/** Half-width in columns of each disc row, row offsets −R … R. */
export function discRowHalfWidths(cellM: number, radiusM: number): number[] {
  const inside = (dr: number, dc: number) => Math.hypot(dr * cellM, dc * cellM) <= radiusM + 1e-9
  const rows: number[] = []
  let reach = 0
  while (inside(reach + 1, 0)) reach++
  for (let dr = -reach; dr <= reach; dr++) {
    let w = 0
    while (inside(dr, w + 1)) w++
    rows.push(w)
  }
  return rows
}

/**
 * The largest finite value among the cells of the disc round each cell centre; −Infinity where the
 * disc holds no finite value. Cells past the grid's edge are simply not in the disc (a truncated
 * disc), as off-grid cells are for a station.
 */
export function discMaxFilter(
  values: ArrayLike<number>,
  width: number,
  height: number,
  cellM: number,
  radiusM: number,
): Float64Array {
  const n = width * height
  if (values.length !== n) throw Error('discMaxFilter needs a dense grid.')
  const rows = discRowHalfWidths(cellM, radiusM)
  const reach = (rows.length - 1) / 2
  const out = new Float64Array(n).fill(-Infinity)
  let run = new Float64Array(n),
    next = new Float64Array(n)
  for (let i = 0; i < n; i++) run[i] = Number.isFinite(values[i]) ? values[i] : -Infinity
  const widest = Math.max(...rows)
  for (let w = 0; w <= widest; w++) {
    if (w > 0) {
      // run (half-width w − 1) → next (half-width w): the window [c − w, c + w] is the union of
      // the windows round c − 1, c and c + 1 (c's own only matters for w = 1 or a one-column grid).
      for (let r = 0; r < height; r++) {
        const o = r * width
        for (let c = 0; c < width; c++) {
          let m = run[o + c]
          if (c > 0 && run[o + c - 1] > m) m = run[o + c - 1]
          if (c < width - 1 && run[o + c + 1] > m) m = run[o + c + 1]
          next[o + c] = m
        }
      }
      ;[run, next] = [next, run]
    }
    for (let k = 0; k < rows.length; k++) {
      if (rows[k] !== w) continue
      const dr = k - reach
      for (let r = Math.max(0, -dr); r < Math.min(height, height - dr); r++) {
        const o = r * width,
          s = (r + dr) * width
        for (let c = 0; c < width; c++) if (run[s + c] > out[o + c]) out[o + c] = run[s + c]
      }
    }
  }
  return out
}
