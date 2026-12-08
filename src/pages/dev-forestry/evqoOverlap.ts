/**
 * Which blocks of a plan lie on an established visual quality objective, and how much of each.
 *
 * A screen over the visual landscape inventory's mapped EVQO polygons (`REC_EVQO_CODE`), read
 * live through `queryVisualInventory` round the blocks themselves: a district plan spans more than
 * one read can hold (`MAX_QUERY_SPAN_DEGREES`, `VLI_WFS_MAX_FEATURES`), so the blocks are grouped
 * into cells of `OVERLAP_READ_CELL_DEGREES` and each cell's blocks are read together. A read that
 * fails leaves its blocks *Not read*, never "no objective"; one the service cut short marks them
 * incomplete.
 *
 * Shares are BC Albers areas through the same overlays as the legal tools (`albersOverlay.ts`):
 * the block's area inside each objective's units, dissolved, over the block's own area. Display
 * only: nothing here feeds the run, a scene or a figure the page prints.
 *
 * DOM- and network-free: the inventory query is passed in.
 */
import { overlapsWith, type Shape } from '@/lib/geo/albersOverlay'
import type { BcSensitivityUnit, Bounds } from './bcVisualInventory'
import type { TargetPolygon } from './types'
import { polygonBounds } from './visibility'
import { VISUAL_QUALITY_CLASSES, type VisualQualityClassId } from './vqo'

/** Blocks whose box centres share a cell of this size are read in one request. */
export const OVERLAP_READ_CELL_DEGREES = 0.25
/** Reads to DataBC at once. */
export const OVERLAP_READ_CONCURRENCY = 4
/**
 * An overlap smaller than this is two boundaries meeting, not ground on the objective (the same
 * screen as the ground reads' `SLIVER_HA`): left out of a block's shares, so a block that only
 * touches a Retention unit along its edge is not sorted as a Retention block.
 */
export const EVQO_SLIVER_HA = 0.01

export type OverlapBlock = Pick<TargetPolygon, 'id' | 'name' | 'geometry'>

export type EvqoReadArea = { bounds: Bounds; blockIds: string[] }

/** The reads that cover every block: one per occupied cell, each the union of its blocks' boxes. */
export function evqoReadAreas(blocks: OverlapBlock[], cell = OVERLAP_READ_CELL_DEGREES): EvqoReadArea[] {
  const cells = new Map<string, EvqoReadArea>()
  for (const block of blocks) {
    const box = polygonBounds(block.geometry)
    const key = `${Math.floor((box[0] + box[2]) / 2 / cell)},${Math.floor((box[1] + box[3]) / 2 / cell)}`
    const area = cells.get(key)
    if (!area) {
      cells.set(key, { bounds: [...box], blockIds: [block.id] })
      continue
    }
    area.blockIds.push(block.id)
    area.bounds = [
      Math.min(area.bounds[0], box[0]),
      Math.min(area.bounds[1], box[1]),
      Math.max(area.bounds[2], box[2]),
      Math.max(area.bounds[3], box[3]),
    ]
  }
  return [...cells.values()]
}

export type EvqoAreaRead = { units: BcSensitivityUnit[]; truncated: boolean }
export type EvqoQuery = (bounds: Bounds, signal?: AbortSignal) => Promise<EvqoAreaRead>

export type EvqoReadOutcome = { area: EvqoReadArea; read: EvqoAreaRead | null; error: string | null }

/** Reads every area, a few at a time; a failed area is kept with its error rather than failing the rest. */
export async function readEvqoAreas(
  areas: EvqoReadArea[],
  query: EvqoQuery,
  options: { signal?: AbortSignal; concurrency?: number; onProgress?: (done: number, total: number) => void } = {},
): Promise<EvqoReadOutcome[]> {
  const outcomes: EvqoReadOutcome[] = new Array(areas.length)
  let next = 0
  let done = 0
  const lane = async () => {
    while (next < areas.length) {
      const index = next++
      const area = areas[index]
      try {
        outcomes[index] = { area, read: await query(area.bounds, options.signal), error: null }
      } catch (error) {
        if (options.signal?.aborted) throw error
        outcomes[index] = { area, read: null, error: error instanceof Error ? error.message : String(error) }
      }
      options.onProgress?.(++done, areas.length)
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(options.concurrency ?? OVERLAP_READ_CONCURRENCY, areas.length) }, lane),
  )
  return outcomes
}

/** A block's ground under one objective. */
export type EvqoShare = {
  classId: VisualQualityClassId
  hectares: number
  /** Of the block's own area. */
  percent: number
  /** The inventory polygons (`VLI_POLYGON_NO`) that hold it. */
  polygonNumbers: string[]
  /** Those polygons' unit ids (`BcSensitivityUnit.id`), for adopting one as the landform on the reviewer's click. */
  unitIds: string[]
}

export type BlockEvqoRow = {
  blockId: string
  name: string
  blockHa: number
  /** `read`: every unit round it was read; `incomplete`: the read was cut short; `not-read`: the read failed. */
  status: 'read' | 'incomplete' | 'not-read'
  error?: string
  /** Most important objective first (Preservation … Maximum modification). */
  shares: EvqoShare[]
  /** Share of the block under any established objective, overlaps counted once. */
  establishedPercent: number
  /** The most important objective the block lies on, or null when it lies on none. */
  topClassId: VisualQualityClassId | null
  /** The block's share under `topClassId`. */
  topPercent: number
}

/** 0 for Preservation, the most important, up to 4 for Maximum modification. */
export function objectiveImportance(id: VisualQualityClassId): number {
  return VISUAL_QUALITY_CLASSES.findIndex((entry) => entry.id === id)
}

const boxesMeet = (a: Bounds, b: Bounds) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]

/** One block against the units read round it. */
export function blockEvqoRow(
  block: OverlapBlock,
  units: BcSensitivityUnit[],
  status: BlockEvqoRow['status'],
  error?: string,
): BlockEvqoRow {
  const empty = { shares: [], establishedPercent: 0, topClassId: null, topPercent: 0 }
  if (status === 'not-read') {
    // The area is still worth stating; its objectives are unknown, never none.
    const blockHa = overlapsWith(block.geometry as Shape, []).footprintHa
    return { blockId: block.id, name: block.name, blockHa, status, error, ...empty }
  }
  const box = polygonBounds(block.geometry)
  const near = units.filter((unit) => unit.objectiveId && boxesMeet(box, polygonBounds(unit.geometry)))
  const all = overlapsWith(
    block.geometry as Shape,
    near.map((unit) => unit.geometry as Shape),
  )
  const blockHa = all.footprintHa
  const pieces = near.map((unit, index) => ({ unit, hectares: all.eachHa[index] }))
  const shares: EvqoShare[] = []
  for (const entry of VISUAL_QUALITY_CLASSES) {
    const touching = pieces.filter(({ unit, hectares }) => unit.objectiveId === entry.id && hectares >= EVQO_SLIVER_HA)
    if (!touching.length) continue
    // Inventory units do not overlap, but dissolve them anyway so no ground counts twice.
    const hectares =
      touching.length === 1
        ? touching[0].hectares
        : overlapsWith(
            block.geometry as Shape,
            touching.map(({ unit }) => unit.geometry as Shape),
          ).coveredHa
    if (hectares < EVQO_SLIVER_HA) continue
    shares.push({
      classId: entry.id,
      hectares,
      percent: blockHa > 0 ? (hectares / blockHa) * 100 : 0,
      polygonNumbers: [...new Set(touching.map(({ unit }) => unit.polygonNumber))],
      unitIds: [...new Set(touching.map(({ unit }) => unit.id))],
    })
  }
  const establishedHa = shares.length ? all.coveredHa : 0
  return {
    blockId: block.id,
    name: block.name,
    blockHa,
    status,
    shares,
    establishedPercent: blockHa > 0 ? Math.min(100, (establishedHa / blockHa) * 100) : 0,
    topClassId: shares[0]?.classId ?? null,
    topPercent: shares[0]?.percent ?? 0,
  }
}

/** Every block, each against the read that covered it. */
export function blockEvqoRows(blocks: OverlapBlock[], outcomes: EvqoReadOutcome[]): BlockEvqoRow[] {
  const byBlock = new Map<string, EvqoReadOutcome>()
  for (const outcome of outcomes) for (const id of outcome.area.blockIds) byBlock.set(id, outcome)
  return blocks.map((block) => {
    const outcome = byBlock.get(block.id)
    if (!outcome?.read) return blockEvqoRow(block, [], 'not-read', outcome?.error ?? 'Not read')
    return blockEvqoRow(block, outcome.read.units, outcome.read.truncated ? 'incomplete' : 'read')
  })
}

export type EvqoSort = 'objective' | 'share' | 'both'

export const EVQO_SORT_LABELS: Record<EvqoSort, string> = {
  objective: 'Objective',
  share: 'Overlap %',
  both: 'Both',
}

/** A row's place by objective: the most important first, then blocks on none, then blocks not read. */
function rank(row: BlockEvqoRow): number {
  if (row.status === 'not-read') return 100
  return row.topClassId ? objectiveImportance(row.topClassId) : 99
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/**
 * `objective`: the most important objective a block lies on, Preservation first.
 * `share`: the block's share under any established objective, largest first.
 * `both`: by objective, then within each objective by the block's share under it.
 * Ties fall to the block's name; blocks not read always go last.
 */
export function sortBlockEvqoRows(rows: BlockEvqoRow[], sort: EvqoSort): BlockEvqoRow[] {
  const compare = (a: BlockEvqoRow, b: BlockEvqoRow): number => {
    const notRead = Number(a.status === 'not-read') - Number(b.status === 'not-read')
    if (notRead) return notRead
    if (sort === 'share') return b.establishedPercent - a.establishedPercent || rank(a) - rank(b)
    if (sort === 'both') return rank(a) - rank(b) || b.topPercent - a.topPercent
    return rank(a) - rank(b)
  }
  return [...rows].sort((a, b) => compare(a, b) || byName.compare(a.name, b.name))
}

/** How many blocks lie on each objective (by their most important one), and how many on none or not read. */
export function evqoRowCounts(rows: BlockEvqoRow[]): {
  byClass: Partial<Record<VisualQualityClassId, number>>
  none: number
  notRead: number
  incomplete: number
} {
  const byClass: Partial<Record<VisualQualityClassId, number>> = {}
  let none = 0
  let notRead = 0
  let incomplete = 0
  for (const row of rows) {
    if (row.status === 'not-read') notRead++
    else if (row.topClassId) byClass[row.topClassId] = (byClass[row.topClassId] ?? 0) + 1
    else none++
    if (row.status === 'incomplete') incomplete++
  }
  return { byClass, none, notRead, incomplete }
}
