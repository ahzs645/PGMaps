import type { InventoryTree } from './types'
import { containsTree, type InventoryPolygon } from './geometry'

export interface CorePoints {
  source_sha256: string
  run_id: string
  chunk: string
  points: number[][]
}

const column: Record<string, number> = { sat: 5, forainet: 6, 'fora-fixed': 9, 'fora-variable': 10 }
const side = 32
// The grid only shortlists rows. Exact polygon tests still include boundaries and respect holes.
function makeGrid(points: number[][]) {
  let west = Infinity,
    east = -Infinity,
    south = Infinity,
    north = -Infinity
  for (const p of points) {
    west = Math.min(west, p[0])
    east = Math.max(east, p[0])
    south = Math.min(south, p[1])
    north = Math.max(north, p[1])
  }
  const bin = (lo: number, hi: number) => {
    const scale = side / (hi - lo || 1)
    return (v: number) => Math.max(0, Math.min(side - 1, Math.floor((v - lo) * scale)))
  }
  const x = bin(west, east),
    y = bin(south, north)
  const bins = Array.from({ length: side * side }, (): number[] => [])
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    bins[y(p[1]) * side + x(p[0])].push(i)
  }
  return { bins, x, y }
}
const grids = new WeakMap<CorePoints, ReturnType<typeof makeGrid>>()

function extent(tree: InventoryPolygon) {
  let west = Infinity,
    east = -Infinity,
    south = Infinity,
    north = -Infinity
  const parts = tree.geometry.type === 'Polygon' ? [tree.geometry.coordinates] : tree.geometry.coordinates
  for (const rings of parts)
    for (const [x, y] of rings[0]) {
      west = Math.min(west, x)
      east = Math.max(east, x)
      south = Math.min(south, y)
      north = Math.max(north, y)
    }
  return { west, east, south, north }
}

const indexes = new WeakMap<CorePoints, Map<number, Map<number, number[][]>>>()
export function assignedPoints(core: CorePoints, tree: InventoryTree, includeUnderstory = false) {
  const p = tree.properties
  if (p.chunk !== core.chunk || !p.id.startsWith(core.run_id + ':')) throw Error('Tree belongs to another point core')
  const col = column[p.method]
  if (col !== undefined) {
    let tables = indexes.get(core)
    if (!tables) {
      tables = new Map()
      indexes.set(core, tables)
    }
    let table = tables.get(col)
    if (!table) {
      table = new Map()
      for (const row of core.points) {
        const label = row[col]
        if (label < 0) continue
        const list = table.get(label)
        if (list) list.push(row)
        else table.set(label, [row])
      }
      tables.set(col, table)
    }
    return table.get(p.label) ?? []
  }
  if (tree.geometry.type === 'Point') return []
  const polygon = tree as InventoryPolygon
  const { west, east, south, north } = extent(polygon)
  let grid = grids.get(core)
  if (!grid) {
    grid = makeGrid(core.points)
    grids.set(core, grid)
  }
  const indices: number[] = []
  for (let iy = grid.y(south); iy <= grid.y(north); iy++)
    for (let ix = grid.x(west); ix <= grid.x(east); ix++)
      for (const i of grid.bins[iy * side + ix]) {
        if (!includeUnderstory && core.points[i][3] < 2) continue
        const [x, y] = core.points[i]
        if (x >= west && x <= east && y >= south && y <= north && containsTree(polygon, x, y)) indices.push(i)
      }
  // Preserve original core order for exports, point picking and tied heights.
  return indices.sort((a, b) => a - b).map((i) => core.points[i])
}

// Compare the same original rows across methods. A footprint may contain
// portions of several neighbouring trees, so report weak and split matches.
export function bestOverlaps(core: CorePoints, selected: InventoryTree, candidates: InventoryTree[]) {
  const rows = new Set<number>()
  let west = Infinity,
    east = -Infinity,
    south = Infinity,
    north = -Infinity
  for (const [x, y, , h, id] of assignedPoints(core, selected)) {
    if (h < 2) continue
    rows.add(id)
    west = Math.min(west, x)
    east = Math.max(east, x)
    south = Math.min(south, y)
    north = Math.max(north, y)
  }
  const best = new Map<string, { peer: InventoryTree['properties']; shared: number; iou: number }>()
  const groups = new Map<string, number>()
  if (rows.size)
    for (const tree of candidates) {
      const p = tree.properties
      if (p.chunk !== core.chunk || p.method === selected.properties.method) continue
      if (column[p.method] === undefined && tree.geometry.type !== 'Point') {
        const b = extent(tree as InventoryPolygon)
        if (b.east < west || b.west > east || b.south > north || b.north < south) continue
      }
      let shared = 0,
        total = 0
      for (const point of assignedPoints(core, tree)) {
        if (point[3] < 2) continue
        total++
        if (rows.has(point[4])) shared++
      }
      if (!shared) continue
      if (shared * 5 >= rows.size) groups.set(p.method, (groups.get(p.method) ?? 0) + 1)
      const iou = shared / (rows.size + total - shared)
      const old = best.get(p.method)
      if (!old || old.iou < iou || (old.iou === iou && p.label > old.peer.label))
        best.set(p.method, { peer: p, shared, iou })
    }
  return [...best.values()]
    .sort((a, b) => b.iou - a.iou)
    .map((item) => ({ ...item, groups: groups.get(item.peer.method) ?? 0 }))
}
