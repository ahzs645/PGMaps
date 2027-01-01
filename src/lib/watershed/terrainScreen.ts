import { downstream, MISSING, routeSurface } from './flow'
import { cellIndexAt, cellCentre, type SurfaceGrid, type Coordinate } from './surfaceGrid'

/** Dense screening grids only. Each edge/gap can contaminate all cells downstream of it.
 * Propagating contact once avoids tracing each headwater independently at every crossing. */
export function terrainNetwork(grid: SurfaceGrid) {
  const w = grid.width,
    n = grid.values.length
  if (grid.tiles || n !== grid.width * grid.height) throw Error('Screening requires a dense terrain grid.')
  const { directions, accumulation } = routeSurface(grid)
  const limited = new Uint8Array(n)
  let missing = 0
  for (let i = 0; i < n; i++) {
    if (directions[i] === MISSING) {
      missing++
      continue
    }
    if (
      i >= w &&
      i < n - w &&
      i % w &&
      (i + 1) % w &&
      directions[i - w - 1] !== MISSING &&
      directions[i - w] !== MISSING &&
      directions[i - w + 1] !== MISSING &&
      directions[i - 1] !== MISSING &&
      directions[i + 1] !== MISSING &&
      directions[i + w - 1] !== MISSING &&
      directions[i + w] !== MISSING &&
      directions[i + w + 1] !== MISSING
    )
      continue
    for (let j = i; j >= 0 && !limited[j]; j = downstream(directions, w, j)) limited[j] = 1
  }
  function read(cell: number) {
    if (cell < 0 || cell >= n || directions[cell] === MISSING) return null
    return { cell, areaHa: accumulation[cell] / 10000, limited: !!limited[cell] }
  }
  return { grid, directions, accumulation, limited, missing, read }
}
export type TerrainNetwork = ReturnType<typeof terrainNetwork>

/** A run of road samples touching threshold cells represents one possible drainage contact.
 * Chainage is approximate on the sampled polyline. These contacts never overwrite mapped reaches. */
export function drainageContacts(net: TerrainNetwork, line: Coordinate[], thresholdHa: number) {
  const { grid } = net
  if (!(thresholdHa > 0 && Number.isFinite(thresholdHa))) throw Error('Use a positive catchment threshold.')
  type Contact = NonNullable<ReturnType<typeof net.read>> & { chainage: number }
  const contacts: Contact[] = []
  let best: Contact | undefined,
    station = 0,
    steps = 0,
    gaps = false
  const flush = () => {
    if (best) contacts.push(best)
    best = undefined
  }
  for (let i = 1; i < line.length; i++) {
    const [x, y] = line[i - 1],
      dx = line[i][0] - x,
      dy = line[i][1] - y
    const length = Math.hypot(dx, dy)
    const count = Math.max(1, Math.ceil((2 * length) / grid.cellM))
    steps += count
    if (!Number.isFinite(steps) || steps > 250000) throw Error('Split the line to screen more than 250,000 samples.')
    for (let j = i === 1 ? 0 : 1; j <= count; j++) {
      const t = j / count
      const item = net.read(cellIndexAt(grid, x + dx * t, y + dy * t))
      if (!item) gaps = true
      if (!item || item.areaHa < thresholdHa) flush()
      else if (!best || item.areaHa > best.areaHa) best = { ...item, chainage: station + length * t }
    }
    station += length
  }
  flush()
  return { gaps, contacts: contacts.map(({ cell, ...rest }) => ({ ...rest, xy: cellCentre(grid, cell) })) }
}

/** Preserve missing cells and the grid boundary when reviewing the entire source instead of a sampled corridor. */
export function gridContacts(grid: SurfaceGrid, line: Coordinate[], thresholdHa: number) {
  const net = terrainNetwork(grid)
  if (net.missing === grid.values.length) throw Error('No ground samples in the selected grid.')
  return { ...drainageContacts(net, line, thresholdHa), cellM: grid.cellM, thresholdHa, missing: net.missing }
}
