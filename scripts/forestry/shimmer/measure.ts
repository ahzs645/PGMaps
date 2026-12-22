/**
 * How much a picture shimmers while the camera turns (`README.md` beside this file). Pure: frames are brightness, 0–255,
 * one value per pixel.
 *
 * The share of pixels that change between two frames is what TerraTrace's day 68 counted, and it counts the trees'
 * real motion with their flicker. So every way of drawing is set against a reference of the same frames drawn many
 * times finer and averaged down: that one moves exactly as much and hardly flickers, and what a drawing changes over
 * and above it is its shimmer.
 */

/** A change of brightness an eye can catch from one frame to the next, of 255. */
export const NOTICEABLE = 24

/** Share of pixels, 0–1, that change by `least` or more from one frame to the next, over every pair. */
export function changeShare(frames: readonly Uint8Array[], least = NOTICEABLE): number {
  let changed = 0
  let seen = 0
  for (let k = 1; k < frames.length; k += 1) {
    const [before, after] = [frames[k - 1], frames[k]]
    if (before.length !== after.length) throw new Error('Frames must be the same size')
    for (let index = 0; index < after.length; index += 1)
      if (Math.abs(after[index] - before[index]) >= least) changed += 1
    seen += after.length
  }
  return seen ? changed / seen : 0
}

/** Share of pixels that jump and jump straight back over three frames: a speck that shows for one frame. */
export function blinkShare(frames: readonly Uint8Array[], least = NOTICEABLE): number {
  let blinked = 0
  let seen = 0
  for (let k = 2; k < frames.length; k += 1) {
    const [a, b, c] = [frames[k - 2], frames[k - 1], frames[k]]
    if (a.length !== b.length || b.length !== c.length) throw new Error('Frames must be the same size')
    for (let index = 0; index < b.length; index += 1) {
      const out = b[index] - a[index]
      const back = b[index] - c[index]
      if (out * back > 0 && Math.min(Math.abs(out), Math.abs(back)) >= least) blinked += 1
    }
    seen += b.length
  }
  return seen ? blinked / seen : 0
}

/**
 * Share of pixels that change from one frame to the next by `least` or more over and above the reference's change at
 * the same pixel: the shimmer itself, with the trees' own motion taken out. A blurred drawing changes less than the
 * reference and is not counted; `meanError` is where it shows.
 */
export function excessShare(
  frames: readonly Uint8Array[],
  reference: readonly Uint8Array[],
  least = NOTICEABLE,
): number {
  let excess = 0
  let seen = 0
  for (let k = 1; k < frames.length; k += 1) {
    if (frames[k].length !== reference[k]?.length) throw new Error('The reference must have the same frames')
    for (let index = 0; index < frames[k].length; index += 1) {
      const change = Math.abs(frames[k][index] - frames[k - 1][index])
      if (change - Math.abs(reference[k][index] - reference[k - 1][index]) >= least) excess += 1
    }
    seen += frames[k].length
  }
  return seen ? excess / seen : 0
}

/** Mean distance from the reference, of 255: how wrong each still frame is, moving or not. */
export function meanError(frames: readonly Uint8Array[], reference: readonly Uint8Array[]): number {
  let total = 0
  let seen = 0
  frames.forEach((frame, k) => {
    if (frame.length !== reference[k]?.length) throw new Error('The reference must have the same frames')
    for (let index = 0; index < frame.length; index += 1) total += Math.abs(frame[index] - reference[k][index])
    seen += frame.length
  })
  return seen ? total / seen : 0
}

/** RGBA drawn `factor` times wider and taller, averaged down to brightness at the size it is shown. */
export function shownBrightness(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  factor: number,
): Uint8Array {
  const [columns, rows] = [Math.floor(width / factor), Math.floor(height / factor)]
  const out = new Uint8Array(columns * rows)
  for (let y = 0; y < rows; y += 1)
    for (let x = 0; x < columns; x += 1) {
      let total = 0
      for (let dy = 0; dy < factor; dy += 1)
        for (let dx = 0; dx < factor; dx += 1) {
          const at = ((y * factor + dy) * width + x * factor + dx) * 4
          total += 0.2126 * rgba[at] + 0.7152 * rgba[at + 1] + 0.0722 * rgba[at + 2]
        }
      out[y * columns + x] = Math.round(total / (factor * factor))
    }
  return out
}
