/*
 * Grids of values in a saved map (docs/map-html.md, **Grids and point clouds**): where a cell lies, its colour, areas
 * by class, one grid less another, values along a line. No DOM: `document.ts` puts this file into the page without its
 * `export`s, the saver reads the same functions, and the tests run them as they are.
 */
const EMPTY = 65535

const mercator = (lng, lat) => {
  const sin = Math.sin((lat * Math.PI) / 180)
  return [(lng + 180) / 360, 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)]
}
const geographic = (x, y) => [x * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI]

/**
 * Where a picture drawn at four corners (NW, NE, SE, SW) lies: `at` gives a place's position across and down it, 0 to
 * 1, and `place` the other way. The same perspective MapLibre draws it with, so a value is read from the cell seen.
 */
export function frameOf(corners) {
  const [p0, p1, p2, p3] = corners.map(([lng, lat]) => mercator(lng, lat))
  const [ox, oy] = p0
  const q = [p1, p2, p3].map(([x, y]) => [x - ox, y - oy])
  const dx1 = q[0][0] - q[1][0]
  const dx2 = q[2][0] - q[1][0]
  const dx3 = q[1][0] - q[0][0] - q[2][0]
  const dy1 = q[0][1] - q[1][1]
  const dy2 = q[2][1] - q[1][1]
  const dy3 = q[1][1] - q[0][1] - q[2][1]
  const det = dx1 * dy2 - dx2 * dy1
  const g = (dx3 * dy2 - dx2 * dy3) / det
  const h = (dx1 * dy3 - dx3 * dy1) / det
  const a = q[0][0] * (1 + g)
  const b = q[2][0] * (1 + h)
  const d = q[0][1] * (1 + g)
  const e = q[2][1] * (1 + h)
  return {
    place(u, v) {
      const w = g * u + h * v + 1
      return geographic(ox + (a * u + b * v) / w, oy + (d * u + e * v) / w)
    },
    at(lng, lat) {
      const [mx, my] = mercator(lng, lat)
      const x = mx - ox
      const y = my - oy
      const w = a * e - b * d + (b * g - a * h) * y + (d * h - e * g) * x
      return [(e * x - b * y) / w, (a * y - d * x) / w]
    },
  }
}

// -- Cells in the file ---------------------------------------------------------------------------------------------------

/** The finest step of 1, 2 or 5 that 65,534 codes can count, and never finer than a hundredth over a wide range. */
export function stepFor(range, whole) {
  if (whole && range <= EMPTY - 1) return 1
  if (!(range > 0)) return 1
  const wanted = Math.max(range / (EMPTY - 1), range >= 20 ? 0.01 : range / 20000)
  const power = 10 ** Math.floor(Math.log10(wanted) + 1e-9)
  const lead = wanted / power
  const step = (lead <= 1 + 1e-9 ? 1 : lead <= 2 ? 2 : lead <= 5 ? 5 : 10) * power
  return Number(step.toPrecision(1))
}

/** Values as differences from the cell before, low bytes then high ones, which is what gzip packs best. */
export function packCells(values, width, height, noData = null) {
  let low = Infinity
  let high = -Infinity
  let whole = true
  const held = (value) => Number.isFinite(value) && value !== noData
  for (let i = 0; i < width * height; i++) {
    const value = values[i]
    if (!held(value)) continue
    if (value < low) low = value
    if (value > high) high = value
    if (whole && !Number.isInteger(value)) whole = false
  }
  if (low > high) return null
  const step = stepFor(high - low, whole)
  const base = Math.floor(low / step + 1e-9) * step
  const count = width * height
  const bytes = new Uint8Array(count * 2)
  let before = 0
  for (let i = 0; i < count; i++) {
    const code = held(values[i]) ? Math.min(EMPTY - 1, Math.max(0, Math.round((values[i] - base) / step))) : EMPTY
    const change = (code - before) & 0xffff
    bytes[i] = change & 255
    bytes[count + i] = change >> 8
    before = code
  }
  return { bytes, base, step, minimum: low, maximum: high }
}

export const gridDigits = (step) => Math.max(0, Math.min(6, Math.ceil(-Math.log10(step) - 1e-9)))

/** The cells back, `NaN` where the grid holds no value. */
export function unpackCells(bytes, width, height, base, step) {
  const count = width * height
  const out = new Float32Array(count)
  let code = 0
  for (let i = 0; i < count; i++) {
    code = (code + bytes[i] + bytes[count + i] * 256) & 0xffff
    out[i] = code === EMPTY ? NaN : base + code * step
  }
  return out
}

// -- Colours -------------------------------------------------------------------------------------------------------------

const channels = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))
const hexOf = (parts) => `#${parts.map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')}`

/** A ramp's colour at a share of the way along it. `at` lists where its colours stand, evenly spaced without it. */
export function rampAt({ colors, at }, share) {
  const t = Math.max(0, Math.min(1, share))
  let i = 0
  while (i < colors.length - 2 && t > (at ? at[i + 1] : (i + 1) / (colors.length - 1))) i++
  const from = at ? at[i] : i / (colors.length - 1)
  const to = at ? at[i + 1] : (i + 1) / (colors.length - 1)
  const part = (t - from) / (to - from || 1)
  const [a, b] = [channels(colors[i]), channels(colors[Math.min(i + 1, colors.length - 1)])]
  return a.map((value, n) => value + (b[n] - value) * part)
}

/** Whether a value falls in a class. Bounds as on the block map sheet: `min < value <= max`. */
const within = ({ min, max }, value) => (min === undefined || value > min) && (max === undefined || value <= max)

/** RGBA for every cell; clear where there is no value or the style draws none. */
export function colourGrid(values, style) {
  const out = new Uint32Array(values.length)
  const word = ([r, g, b]) => (255 << 24) | (Math.round(b) << 16) | (Math.round(g) << 8) | Math.round(r)
  if (style.kind === 'ramp') {
    const span = style.max - style.min || 1
    const table = Uint32Array.from({ length: 1024 }, (_, i) => word(rampAt(style, i / 1023)))
    for (let i = 0; i < values.length; i++) {
      const value = values[i]
      // Clear below the ramp's start, as the page draws it; the margin is for the step values are kept in.
      if (value >= style.min - span / 500)
        out[i] = table[Math.max(0, Math.min(1023, Math.round(((value - style.min) / span) * 1023)))]
    }
  } else if (style.kind === 'categories') {
    const table = new Map(style.categories.filter(({ color }) => color).map((c) => [c.value, word(channels(c.color))]))
    for (let i = 0; i < values.length; i++) out[i] = table.get(values[i]) ?? 0
  } else {
    const words = style.classes.map(({ color }) => (color ? word(channels(color)) : 0))
    for (let i = 0; i < values.length; i++) {
      const value = values[i]
      if (value !== value) continue
      const at = style.classes.findIndex((one) => within(one, value))
      if (at >= 0) out[i] = words[at]
    }
  }
  return new Uint8ClampedArray(out.buffer)
}

/** A round step that cuts a range into about `parts`. */
export function roundStep(range, parts) {
  const rough = range / parts
  const power = 10 ** Math.floor(Math.log10(rough))
  return power * ([1, 2, 2.5, 5].find((lead) => lead * power >= rough * 0.999) ?? 10)
}
const trim = (value) => String(Number(value.toFixed(6)))

/** The rows of a style's legend: its classes, its codes, or a ramp cut at round values. */
export function legendRows(style, minimum, maximum) {
  if (style.kind === 'categories') return style.categories.map((c) => ({ ...c, min: undefined, max: undefined }))
  if (style.kind === 'classes') return style.classes
  const step = roundStep(style.max - style.min || 1, 7)
  const breaks = []
  for (let at = Math.ceil(style.min / step) * step; at < style.max - step * 0.01; at += step)
    if (at > Math.max(style.min, minimum) + step * 0.01 && at < maximum) breaks.push(Number(at.toFixed(9)))
  const color = (value) => hexOf(rampAt(style, (value - style.min) / (style.max - style.min || 1)))
  if (!breaks.length) return [{ color: color((minimum + maximum) / 2), label: 'All' }]
  return [
    { max: breaks[0], color: color(breaks[0] - step / 2), label: `≤ ${trim(breaks[0])}` },
    ...breaks.slice(1).map((max, i) => ({
      min: breaks[i],
      max,
      color: color(max - step / 2),
      label: `${trim(breaks[i])} – ${trim(max)}`,
    })),
    { min: breaks.at(-1), color: color(breaks.at(-1) + step / 2), label: `> ${trim(breaks.at(-1))}` },
  ]
}

// -- Figures -------------------------------------------------------------------------------------------------------------

/** The cells inside a ring of [column, row] places, a cell counted by its centre. */
export function cellsInRing(ring, width, height) {
  const cells = []
  const rows = ring.map(([, row]) => row)
  const last = Math.min(height - 1, Math.ceil(Math.max(...rows)))
  for (let row = Math.max(0, Math.floor(Math.min(...rows))); row <= last; row++) {
    const y = row + 0.5
    const crossings = []
    ring.forEach(([x0, y0], i) => {
      const [x1, y1] = ring[(i + 1) % ring.length]
      if (y0 > y !== y1 > y) crossings.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0))
    })
    crossings.sort((a, b) => a - b)
    for (let i = 0; i + 1 < crossings.length; i += 2)
      for (let x = Math.max(0, Math.ceil(crossings[i] - 0.5)); x < width && x + 0.5 < crossings[i + 1]; x++)
        cells.push(row * width + x)
  }
  return cells
}

/** Counts by class, and the middle and ends of the values, over `cells` or all of them. */
export function summarize(values, rows, cells) {
  const counts = rows.map(() => 0)
  const exact = rows.some((row) => row.value !== undefined)
  const n = cells ? cells.length : values.length
  let other = 0
  let sum = 0
  let count = 0
  let minimum = Infinity
  let maximum = -Infinity
  for (let i = 0; i < n; i++) {
    const value = values[cells ? cells[i] : i]
    if (value !== value) continue
    count++
    sum += value
    if (value < minimum) minimum = value
    if (value > maximum) maximum = value
    const at = rows.findIndex((row) => (exact ? row.value === value : within(row, value)))
    if (at >= 0) counts[at]++
    else other++
  }
  if (!count) return { count, cells: n, counts, other }
  // Millions of cells sort slowly on a phone: counted into fine steps, the middle is as good.
  const steps = new Uint32Array(20001)
  const span = maximum - minimum || 1
  for (let i = 0; i < n; i++) {
    const value = values[cells ? cells[i] : i]
    if (value === value) steps[Math.round(((value - minimum) / span) * 20000)]++
  }
  const share = (part) => {
    let passed = 0
    let at = 0
    while (at < 20000 && (passed += steps[at]) < part * count) at++
    return minimum + (at / 20000) * span
  }
  return { count, cells: n, counts, other, mean: sum / count, median: share(0.5), p95: share(0.95), minimum, maximum }
}

/** The share of cells at or over a height, which canopy cover is read from. */
export const shareOver = (values, height, cells) => {
  let held = 0
  let over = 0
  const n = cells ? cells.length : values.length
  for (let i = 0; i < n; i++) {
    const value = values[cells ? cells[i] : i]
    if (value !== value) continue
    held++
    if (value >= height) over++
  }
  return held ? over / held : 0
}

/** The value under a place, or `NaN` off the grid. */
export function valueAt(grid, lng, lat) {
  const [u, v] = grid.frame.at(lng, lat)
  if (!(u >= 0 && v >= 0 && u < 1 && v < 1)) return NaN
  return grid.values[Math.floor(v * grid.height) * grid.width + Math.floor(u * grid.width)]
}

/**
 * One grid less another, on the cells of the coarser. Cells of about one size are read one for one; a clearly finer
 * grid is averaged over each coarse cell first, and counts where at least half of its cells there hold a value.
 */
export function subtract(first, second) {
  const size = (grid) => Math.sqrt(grid.cell[0] * grid.cell[1])
  const on = size(second) > size(first) * 1.5 ? second : first
  const other = on === first ? second : first
  const averaged = size(on) > size(other) * 1.5
  const count = on.width * on.height
  const read = new Float32Array(count).fill(NaN)
  // Places are worked out on a lattice and drawn straight between: a cell is far smaller than the bend of a map.
  const SIDE = 16
  const lattice = (from, to) => {
    const cols = Math.ceil(from.width / SIDE) + 1
    const rows = Math.ceil(from.height / SIDE) + 1
    const at = new Float64Array(cols * rows * 2)
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const place = from.frame.place((i * SIDE + 0.5) / from.width, (j * SIDE + 0.5) / from.height)
        at.set(to.frame.at(...place), (j * cols + i) * 2)
      }
    return (visit) => {
      for (let row = 0; row < from.height; row++) {
        const j = Math.floor(row / SIDE)
        const v = row / SIDE - j
        for (let col = 0; col < from.width; col++) {
          const i = Math.floor(col / SIDE)
          const u = col / SIDE - i
          const k = (j * cols + i) * 2
          const below = k + cols * 2
          const part = (n) =>
            (at[k + n] * (1 - u) + at[k + 2 + n] * u) * (1 - v) + (at[below + n] * (1 - u) + at[below + 2 + n] * u) * v
          const x = Math.floor(part(0) * to.width)
          const y = Math.floor(part(1) * to.height)
          if (x >= 0 && y >= 0 && x < to.width && y < to.height) visit(row * from.width + col, y * to.width + x)
        }
      }
    }
  }
  if (averaged) {
    const sums = new Float64Array(count)
    const held = new Uint32Array(count)
    lattice(
      other,
      on,
    )((from, to) => {
      const value = other.values[from]
      if (value !== value) return
      sums[to] += value
      held[to]++
    })
    const need = (on.cell[0] * on.cell[1]) / (other.cell[0] * other.cell[1]) / 2
    for (let i = 0; i < count; i++) if (held[i] >= need) read[i] = sums[i] / held[i]
  } else
    lattice(
      on,
      other,
    )((from, to) => {
      read[from] = other.values[to]
    })
  const values = new Float32Array(count)
  let both = 0
  let onlyFirst = 0
  let onlySecond = 0
  for (let i = 0; i < count; i++) {
    const a = on === first ? on.values[i] : read[i]
    const b = on === first ? read[i] : on.values[i]
    const change = a - b
    values[i] = change
    if (change !== change) {
      if (a === a) onlyFirst++
      else if (b === b) onlySecond++
      continue
    }
    both++
  }
  return { values, on, averaged, both, onlyFirst, onlySecond }
}

/** How far apart two grids are: the mean distance, the root mean square, and the share within `near`. */
export function closeness(values, near, cells) {
  let count = 0
  let sum = 0
  let squares = 0
  let close = 0
  const n = cells ? cells.length : values.length
  for (let i = 0; i < n; i++) {
    const value = values[cells ? cells[i] : i]
    if (value !== value) continue
    count++
    sum += Math.abs(value)
    squares += value * value
    // A hair over the bound is the arithmetic, not the ground.
    if (Math.abs(value) <= near * 1.0001) close++
  }
  return { count, distance: sum / count, spread: Math.sqrt(squares / count), near: close / count }
}

const HIGHER = ['#f6c6a0', '#ee9a5c', '#d9622b', '#9e3112']
const LOWER = ['#b9d3ec', '#7fadd9', '#3f78b8', '#1d3f7a']
/**
 * Classes for a difference, from the largest fall to the largest rise. Metres unless the values span far less or more;
 * wider ones for grids that are metres apart on average, such as a canopy map from space beside LiDAR.
 */
export function differenceClasses(unit, range, apart = 0) {
  const breaks =
    unit === '%' || unit === '°'
      ? [1, 5, 15, 30]
      : unit === 'm' || (range >= 5 && range <= 5000)
        ? apart > 2.5
          ? [1, 2, 5, 10]
          : [0.05, 0.25, 1, 3]
        : [0.002, 0.01, 0.05, 0.15].map((part) => roundStep(range * part, 1))
  const to = (from, up) => (up === undefined ? `${trim(from)} or more` : `${trim(from)} – ${trim(up)}`)
  const lower = breaks.map((from, i) => ({
    min: breaks[i + 1] === undefined ? undefined : -breaks[i + 1],
    max: -from,
    color: LOWER[i],
    label: `${to(from, breaks[i + 1])} lower`,
  }))
  const higher = breaks.map((min, i) => ({
    min,
    max: breaks[i + 1],
    color: HIGHER[i],
    label: `${to(min, breaks[i + 1])} higher`,
  }))
  return [
    ...lower.reverse(),
    { min: -breaks[0], max: breaks[0], color: '#eceae3', label: `Within ${trim(breaks[0])}` },
    ...higher,
  ]
}

/** `count` places evenly along a line, each [metres along, longitude, latitude]. */
export function placesAlong(line, lengths, count) {
  let leg = 1
  return Array.from({ length: count }, (_, i) => {
    const metres = (lengths.at(-1) * i) / (count - 1)
    while (leg < lengths.length - 1 && lengths[leg] < metres) leg++
    const part = (metres - lengths[leg - 1]) / (lengths[leg] - lengths[leg - 1] || 1)
    const [a, b] = [line[leg - 1], line[leg]]
    return [metres, a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part]
  })
}

// -- Files to take away --------------------------------------------------------------------------------------------------

/** A grid as a plain float32 GeoTIFF in its own coordinate system, for QGIS, ArcGIS and the like. */
export function geoTiff({ values, width, height, native: { epsg, bounds } }) {
  const [west, south, east, north] = bounds
  const degrees = epsg === 4326 || epsg === 4269 || epsg === 4617
  const text = '-9999\0\0\0'
  const keys = [1, 1, 0, 3, 1024, 0, 1, degrees ? 2 : 1, 1025, 0, 1, 1, degrees ? 2048 : 3072, 0, 1, epsg]
  // Tag, type (3 short, 4 long, 12 double, 2 text), count, value or the block that holds it.
  const HEAD = 8 + 2 + 14 * 12 + 4
  const scaleAt = HEAD
  const tieAt = scaleAt + 24
  const keysAt = tieAt + 48
  const textAt = keysAt + keys.length * 2
  const dataAt = textAt + text.length
  const size = width * height * 4
  const tags = [
    [256, 4, 1, width],
    [257, 4, 1, height],
    [258, 3, 1, 32],
    [259, 3, 1, 1],
    [262, 3, 1, 1],
    [273, 4, 1, dataAt],
    [277, 3, 1, 1],
    [278, 4, 1, height],
    [279, 4, 1, size],
    [339, 3, 1, 3],
    [33550, 12, 3, scaleAt],
    [33922, 12, 6, tieAt],
    [34735, 3, keys.length, keysAt],
    [42113, 2, 6, textAt],
  ]
  const buffer = new ArrayBuffer(dataAt + size)
  const view = new DataView(buffer)
  view.setUint16(0, 0x4949)
  view.setUint16(2, 42, true)
  view.setUint32(4, 8, true)
  view.setUint16(8, tags.length, true)
  tags.forEach(([tag, type, count, value], i) => {
    const at = 10 + i * 12
    view.setUint16(at, tag, true)
    view.setUint16(at + 2, type, true)
    view.setUint32(at + 4, count, true)
    if (type === 3 && count === 1) view.setUint16(at + 8, value, true)
    else view.setUint32(at + 8, value, true)
  })
  const doubles = [(east - west) / width, (north - south) / height, 0, 0, 0, 0, west, north, 0]
  doubles.forEach((value, i) => view.setFloat64(scaleAt + i * 8, value, true))
  keys.forEach((value, i) => view.setUint16(keysAt + i * 2, value, true))
  for (let i = 0; i < text.length; i++) view.setUint8(textAt + i, text.charCodeAt(i))
  for (let i = 0; i < values.length; i++)
    view.setFloat32(dataAt + i * 4, values[i] === values[i] ? values[i] : -9999, true)
  return buffer
}
