/**
 * The harvest restriction overlay for one footprint: a TypeScript port of the overlay in
 * bcgov/harvest-restrictions (`sql/overlay.sql`, `sql/setup.sql`, `sql/harvest_restrictions.sql`;
 * Apache-2.0, Province of British Columbia; see `NOTICE-HARVEST-RESTRICTIONS.md`).
 *
 * What the SQL does, per 1:250,000 tile: node every designation's rings, polygonize them, join each
 * face to every designation covering it, and list them ordered by (type rank, primary key, name).
 * The first of the list decides the face's designation type and harvest restriction class; the whole
 * list is kept (`all_*` columns), so overlaps are preserved. Faces with the same lists are unioned.
 * Only land counts (`harvest_restrictions_land`: faces inside the class 6 land base).
 *
 * Here the footprint is the land base and the only face to start with. Each designation, clipped to
 * it, splits every face it meets into the part inside (the designation appended to its list) and the
 * part outside; the faces left at the end are the same arrangement the SQL polygonizes, restricted
 * to the footprint, each with the same ordered list. Faces with the same list are summed. A face with
 * an empty list is class 6, *No Special Restriction*, as the SQL's land base alone is.
 *
 * Departures, each deliberate: the SQL snaps to 0.1 m (`ST_ReducePrecision`), this to 1 cm with a
 * retry at 10 cm (`albersOverlay.ts`); null keys and names sort last, as PostgreSQL's ascending order
 * puts them; text compares by code point (PostgreSQL by the database's collation). Neither changes an
 * area, only the order of a source's own overlapping records in a list.
 *
 * DOM- and network-free. Areas are planimetric BC Albers (EPSG:3005), as `ST_Area` on the SQL's
 * geometry(…, 3005).
 */
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js'
import { area, intersection, intersects, robust, SQ_M_PER_HA } from '@/lib/geo/albersOverlay'
import { HARVEST_CLASS_NAMES, type HarvestClassRank } from './sources'

/** One designation record, as a list entry: what the SQL's `all_*` columns hold for it. */
export interface DesignationRef {
  /** The designation type's rank (`land_designation_type_rank`, the source's position). */
  rank: number
  alias: string
  description: string
  classRank: HarvestClassRank
  primaryKey: string | null
  name: string | null
}

export interface DesignationShape {
  ref: DesignationRef
  /** BC Albers metres. */
  geometry: Geometry
}

/** A face of the overlay inside the footprint, merged with every face holding the same list. */
export interface OverlayPiece {
  /** Every designation covering it, by (rank, primary key, name). Empty: no designation (class 6). */
  members: DesignationRef[]
  areaM2: number
}

/** Pieces smaller than this are kept in the sums but are boundary noise, not ground (1 m²). */
export const SLIVER_M2 = 1

const text = (a: string | null, b: string | null) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? -1 : 1)

/** The SQL's list order: `ORDER BY index, primary_key, name`, nulls last. */
export const compareRefs = (a: DesignationRef, b: DesignationRef) =>
  a.rank - b.rank || text(a.primaryKey, b.primaryKey) || text(a.name, b.name)

export const refKey = (r: DesignationRef) => `${r.rank}\u0001${r.primaryKey ?? ''}\u0001${r.name ?? ''}`
const listKey = (members: DesignationRef[]) => members.map(refKey).join('\u0002')

const difference = (a: Geometry, b: Geometry): Geometry | null => {
  if (!intersects(a, b)) return a
  const g = robust((x, y) => OverlayOp.difference(x, y), a, b)
  return g.isEmpty() || !(g.getArea() > 0) ? null : g
}

/**
 * The overlay of `designations` on `footprint` (both BC Albers), as the SQL's faces with their
 * lists, merged by list. The pieces' areas add up to the footprint's area.
 */
export function overlayDesignations(footprint: Geometry, designations: DesignationShape[]): OverlayPiece[] {
  // Appending in the list order keeps every face's list sorted without sorting it again.
  const ordered = [...designations].sort((a, b) => compareRefs(a.ref, b.ref))
  let faces: { geometry: Geometry; members: DesignationRef[] }[] = [{ geometry: footprint, members: [] }]
  for (const d of ordered) {
    const clipped = intersection(d.geometry, footprint)
    if (!clipped) continue
    const next: typeof faces = []
    for (const face of faces) {
      const inside = intersection(face.geometry, clipped)
      if (!inside) {
        next.push(face)
        continue
      }
      next.push({ geometry: inside, members: [...face.members, d.ref] })
      const outside = difference(face.geometry, clipped)
      if (outside) next.push({ geometry: outside, members: face.members })
    }
    faces = next
  }
  const merged = new Map<string, OverlayPiece>()
  for (const face of faces) {
    const key = listKey(face.members)
    const piece = merged.get(key) ?? { members: face.members, areaM2: 0 }
    piece.areaM2 += area(face.geometry)
    merged.set(key, piece)
  }
  return [...merged.values()]
}

export interface ClassRow {
  classRank: HarvestClassRank
  className: string
  ha: number
}

export interface TypeRow {
  rank: number
  alias: string
  description: string
  classRank: HarvestClassRank
  ha: number
}

export interface OverlapRow {
  /** The designation types over the ground, in list order (a type twice where two of its records overlap). */
  types: Omit<TypeRow, 'ha'>[]
  ha: number
  /** The faces with these types merged here: different records of the same types. */
  faces: number
}

export interface DesignationRow {
  ref: DesignationRef
  /** All the ground it covers in the footprint, whatever outranks it there. */
  grossHa: number
  /** The part where it is the first of the list: what it decides. */
  decidesHa: number
}

export interface RestrictionSummary {
  footprintHa: number
  /** Each hectare once, in its highest-ranked designation's class; all six classes, in order. */
  byClass: ClassRow[]
  /** Each hectare once, by its highest-ranked designation type (the SQL's `harvest_restrictions.csv`). */
  byType: TypeRow[]
  /** Ground under two or more designations, by the list of their types, largest first. */
  overlaps: OverlapRow[]
  /** Each designation record met, in list order. */
  designations: DesignationRow[]
}

const CLASSES: HarvestClassRank[] = [1, 2, 3, 4, 5, 6]

/** The tables a reader wants from the pieces: by class, by type, the overlaps and each designation. */
export function summarize(pieces: OverlayPiece[]): RestrictionSummary {
  const ha = (m2: number) => m2 / SQ_M_PER_HA
  const byClass = new Map<HarvestClassRank, number>()
  const byType = new Map<number, TypeRow>()
  const designations = new Map<string, DesignationRow>()
  let total = 0
  for (const p of pieces) {
    total += p.areaM2
    const top = p.members[0]
    const cls: HarvestClassRank = top?.classRank ?? 6
    byClass.set(cls, (byClass.get(cls) ?? 0) + p.areaM2)
    if (top) {
      const row = byType.get(top.rank) ?? { ...pick(top), ha: 0 }
      row.ha += ha(p.areaM2)
      byType.set(top.rank, row)
    }
    p.members.forEach((m, i) => {
      const row = designations.get(refKey(m)) ?? { ref: m, grossHa: 0, decidesHa: 0 }
      row.grossHa += ha(p.areaM2)
      if (i === 0) row.decidesHa += ha(p.areaM2)
      designations.set(refKey(m), row)
    })
  }
  return {
    footprintHa: ha(total),
    byClass: CLASSES.map((c) => ({ classRank: c, className: HARVEST_CLASS_NAMES[c], ha: ha(byClass.get(c) ?? 0) })),
    byType: [...byType.values()].sort((a, b) => a.rank - b.rank),
    overlaps: overlapsByType(pieces),
    designations: [...designations.values()].sort((a, b) => compareRefs(a.ref, b.ref)),
  }
}

/** The overlap pieces merged by their list of types; slivers left out. */
function overlapsByType(pieces: OverlayPiece[]): OverlapRow[] {
  const rows = new Map<string, OverlapRow>()
  for (const p of pieces) {
    if (p.members.length < 2 || p.areaM2 < SLIVER_M2) continue
    const key = p.members.map((m) => m.rank).join(',')
    const row = rows.get(key) ?? { types: p.members.map(pick), ha: 0, faces: 0 }
    row.ha += p.areaM2 / SQ_M_PER_HA
    row.faces += 1
    rows.set(key, row)
  }
  return [...rows.values()].sort((a, b) => b.ha - a.ha)
}

const pick = (r: DesignationRef) => ({
  rank: r.rank,
  alias: r.alias,
  description: r.description,
  classRank: r.classRank,
})
