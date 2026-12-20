/** Offline native 1 m GRA benchmark. Do not send this 20M cell grid to the UI. */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { downstream, routeSurface } from '../../src/lib/watershed/flow'
import { cellCentre } from '../../src/lib/watershed/surfaceGrid'
import { streamMask } from '../../src/lib/watershed/conditioning'

const folder = process.argv[2]
const { width, height, origin, xy } = JSON.parse(readFileSync(join(folder, 'grid.json'), 'utf8'))
const bytes = readFileSync(join(folder, 'dem.f32'))
const values = Float64Array.from(new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4))
if (values.length !== width * height) throw Error('Incomplete mosaic')
const grid = { width, height, origin, cellM: 1, values }
const { directions: dirs, accumulation: areaM2 } = routeSurface(grid)

// The location is read from Map 1. Show sensitivity to the radius used to find the main channel.
function snap(radius: number) {
  let area = 0,
    cell = -1,
    distance = Infinity
  const [e, n] = xy
  for (
    let r = Math.max(0, Math.ceil(origin[1] - n - radius));
    r <= Math.min(height - 1, Math.floor(origin[1] - n + radius));
    r++
  ) {
    for (
      let c = Math.max(0, Math.ceil(e - origin[0] - radius));
      c <= Math.min(width - 1, Math.floor(e - origin[0] + radius));
      c++
    ) {
      const i = r * width + c
      const d = Math.hypot(origin[0] + c - e, origin[1] - r - n)
      if (d <= radius && areaM2[i] > 0 && (areaM2[i] > area || (areaM2[i] === area && d < distance))) {
        area = areaM2[i]
        cell = i
        distance = d
      }
    }
  }
  if (cell < 0) throw Error('No valid cell at outlet')
  return { radius, cell, area, distance, xy: cellCentre(grid, cell) }
}
const sensitivity = [1, 5, 10, 20, 30, 50].map(snap)
for (const selected of sensitivity) {
  // Reverse-trace from the outlet using a queue sized to its accumulation, then independently count cells.
  const mask = new Uint8Array(values.length)
  const queue = new Int32Array(selected.area)
  mask[selected.cell] = 1
  queue[0] = selected.cell
  let count = 1
  for (let head = 0; head < count; head++) {
    const i = queue[head],
      r = Math.floor(i / width),
      c = i % width
    for (let y = Math.max(r - 1, 0); y <= Math.min(r + 1, height - 1); y++) {
      for (let x = Math.max(0, c - 1); x <= Math.min(c + 1, width - 1); x++) {
        const j = y * width + x
        if (!mask[j] && downstream(dirs, width, j) === i) {
          mask[j] = 1
          queue[count++] = j
        }
      }
    }
  }
  if (count !== selected.area) throw Error('D8 catchment count disagrees with accumulation')
  writeFileSync(join(folder, 'basin-' + selected.radius + '.u8'), mask)
}
writeFileSync(join(folder, 'streams.u8'), streamMask(areaM2, grid.cellM, 20000))
writeFileSync(join(folder, 'snap.json'), JSON.stringify(sensitivity))
