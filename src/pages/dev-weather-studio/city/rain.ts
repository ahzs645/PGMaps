import { CITY_CELL, CITY_N, type CityGrid } from './types'

export type CityRainFrame = {
  /** Instantaneous cell depths and maximum depth in mm. Roof and water cells stay dry. */
  depth: Float32Array
  peak: number
  /** Volumes in m³. Rainfall, effective losses and outflow are cumulative. */
  rainfall: number
  lost: number
  stored: number
  outflow: number
}

const cells = CITY_N * CITY_N
const area = CITY_CELL * CITY_CELL
const steps = 4
const seconds = 60 / steps
// A single illustrative Manning coefficient for mixed rough urban surfaces.
const roughness = 0.05
const factor = seconds / (roughness * CITY_CELL * Math.sqrt(CITY_CELL))

/** One entry per face. A corner has two open sides. */
function neighbours(i: number) {
  const x = i % CITY_N
  return [
    x ? i - 1 : -1,
    x < CITY_N - 1 ? i + 1 : -1,
    i >= CITY_N ? i - CITY_N : -1,
    i < cells - CITY_N ? i + CITY_N : -1,
  ]
}

/** Find the roof distance to open ground, mapped water or the outside.
 * Visit the interior first on the way back, dividing contributing area
 * equally among the shortest downhill paths in this distance field. */
function sources({ buildings, water }: CityGrid) {
  const weight = new Float64Array(cells).fill(1)
  const distance = new Uint16Array(cells)
  const queue: number[] = []
  const roof = (i: number) => i >= 0 && !water[i] && buildings[i] > 0
  for (let i = 0; i < cells; i++) {
    if (roof(i) && neighbours(i).some((j) => !roof(j))) {
      distance[i] = 1
      queue.push(i)
    }
  }
  for (const i of queue) {
    for (const j of neighbours(i)) {
      if (!roof(j) || distance[j]) continue
      distance[j] = distance[i] + 1
      queue.push(j)
    }
  }
  let direct = 0
  for (let k = queue.length - 1; k >= 0; k--) {
    const i = queue[k]
    const next = neighbours(i).filter((j) => (j < 0 ? 0 : distance[j]) === distance[i] - 1)
    const share = weight[i] / next.length
    for (const j of next) {
      if (j < 0) direct += share
      else weight[j] += share
    }
    weight[i] = 0
  }
  for (let i = 0; i < cells; i++) {
    if (!water[i]) continue
    direct += weight[i]
    weight[i] = 0
  }
  // With no open ground, all rain exits. Summing fractional roof shares
  // alone can otherwise produce a small negative effective loss.
  return { weight, direct: weight.some((w) => w > 0) ? direct : cells }
}

/** One set of shared faces per axis. Only ground shares faces,
 * so water cannot cut through walls or jump diagonally. */
function links(grid: CityGrid, weight: Float64Array) {
  const pairs: number[][] = [[], []]
  const drains: number[] = []
  const ground: number[] = []
  for (let i = 0; i < cells; i++) {
    if (!weight[i]) continue
    if (!Number.isFinite(grid.elevation[i])) throw new Error('Missing ground elevation.')
    ground.push(i)
    for (const j of neighbours(i)) {
      if (j < 0 || grid.water[j]) drains.push(i)
      else if (weight[j] && j > i) {
        pairs[j === i + 1 ? 0 : 1].push(i)
      }
    }
  }
  return { pairs: pairs.map((p) => Uint16Array.from(p)), ground, drains }
}

// Sheet flow per unit width is h^(5/3) sqrt(slope) / n. Depth in metres,
// slope from free surfaces. Cap at 45% of available water per face.
// A cell can release to at most two faces simultaneously in an axis pass.
function runoff(h: number, drop: number) {
  return h * Math.min(0.45, factor * Math.cbrt(h * h) * Math.sqrt(drop))
}

/** Use the same water surface for every flux along an axis. Updating it
 * between neighbouring faces causes alternating stripes on even slopes. */
function exchange(pairs: Uint16Array, stride: number, z: Float32Array, depth: Float64Array, next: Float64Array) {
  next.set(depth)
  for (let k = 0; k < pairs.length; k++) {
    const i = pairs[k]
    const j = i + stride
    const difference = z[i] - z[j] + (depth[i] - depth[j])
    if (!difference) continue
    const from = difference > 0 ? i : j
    const to = difference > 0 ? j : i
    const drop = Math.abs(difference)
    // Only move water above the higher bed. Limiting exchange to a
    // quarter of the head difference damps oscillations over flat ground.
    const h = Math.min(depth[from], drop + depth[to])
    const amount = Math.min(drop / 4, runoff(h, drop))
    next[from] -= amount
    next[to] += amount
  }
}

/** A one-hour uniform shower on initially dry terrain. Rates are mm/h.
 * Open sides and mapped water are one-way, zero-depth outlets at the
 * adjacent bed. Loss is an effective capacity on ground, limited to the
 * water present. No pipe network, channel stages or flood-risk prediction. */
export function cityRain(grid: CityGrid, rain: number, loss: number): CityRainFrame[] {
  if (!Number.isFinite(rain) || !Number.isFinite(loss) || rain < 0 || loss < 0)
    throw new RangeError('Expected nonnegative rain and loss rates.')
  if (grid.elevation.length !== cells || grid.buildings.length !== cells || grid.water.length !== cells)
    throw new RangeError('Incomplete city grid.')
  const { weight, direct } = sources(grid)
  const { pairs, ground, drains } = links(grid, weight)
  const supply = rain / (60 * steps * 1000)
  const capacity = loss / (60 * steps * 1000)
  const wet = ground.some((i) => supply * weight[i] > capacity)
  const level = new Float64Array(cells)
  const intermediate = new Float64Array(cells)
  const frames: CityRainFrame[] = []
  let lost = 0
  let outflow = 0
  for (let minute = 0; minute <= 60; minute++) {
    if (minute > 0 && wet) {
      for (let step = 0; step < steps; step++) {
        let removed = 0
        for (const i of ground) {
          const available = level[i] + supply * weight[i]
          const sink = Math.min(capacity, available)
          removed += sink
          level[i] = available - sink
        }
        lost += removed
        // Reverse the order every step to reduce directional bias.
        const first = step % 2
        exchange(pairs[first], first ? CITY_N : 1, grid.elevation, level, intermediate)
        exchange(pairs[1 - first], first ? 1 : CITY_N, grid.elevation, intermediate, level)
        for (const i of drains) {
          const amount = runoff(level[i], level[i])
          level[i] -= amount
          outflow += amount
        }
      }
    }
    const depth = new Float32Array(cells)
    let peak = 0
    let stored = 0
    for (const i of ground) {
      depth[i] = level[i] * 1000
      stored += level[i]
      peak = Math.max(peak, depth[i])
    }
    const gross = minute * steps * supply * area
    frames.push({
      depth,
      peak,
      rainfall: gross * cells,
      lost: wet ? lost * area : gross * (cells - direct),
      stored: stored * area,
      outflow: outflow * area + gross * direct,
    })
  }
  return frames
}
