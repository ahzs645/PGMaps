/**
 * Optional map and section measurements for a drillhole report. A sheet contains coordinates,
 * never SVG, HTML or scripts. All locations are metres in a single plane. A section uses
 * (distance from A, elevation), not (easting, elevation) unless it runs east.
 */
import { reportPage } from './evidence'

export type XY = [number, number]
export const SHEET_KINDS = ['section', 'plan', 'location', 'tenure', 'geology', 'soil'] as const
const MARKS = ['line', 'trace', 'band', 'dot', 'collar', 'area', 'label'] as const
export type SheetKind = (typeof SHEET_KINDS)[number]
export type MarkKind = (typeof MARKS)[number]
export interface SheetMark {
  kind: MarkKind
  points: XY[]
  /** Interior polygon rings in the same metric plane. */
  rings?: XY[][]
  color: string
  /** Key for the optional printed legend. */
  key?: string
  /** Visible label at the first vertex. */
  label?: string
  /** Short lines printed below a collar identifier, e.g. azimuth and depth. */
  details?: string[]
  /** Measurement or interpretation, kept with the feature on export. */
  note?: string
  dashed?: boolean
  /** Drawn radius of a point in logical sheet units. */
  radius?: number
  /** True downhole measurement. The strip renderer uses it to draw a sampling bracket. */
  span?: XY
  unit?: string
  /** Open centres distinguish censored samples. */
  hollow?: boolean
  /** Physical pages for an individual measurement or feature. */
  source?: string
  certificate?: string
}

export interface ProfileInfo {
  /** A true-length profile, with one straight trace from the collar origin. */
  heading: string
  details: string[]
  columns: string
  preferred?: boolean
}

export interface Sheet {
  profile?: ProfileInfo
  title: string
  kind: SheetKind
  grid: string
  source?: string
  note: string
  /** A and B in the plan's coordinate system, when recorded. */
  ends?: [XY, XY]
  /** Independent locations of the same two ends on the plan, in the same CRS and order. */
  plan?: { ends: [XY, XY]; source: string }
  /** Tick coordinates in the same metric axes as marks. On an oblique section,
   * stamp grid easting at each tick when the archived figure uses this convention. */
  ticks?: { x: number[]; y: number[]; easting?: boolean }
  /** Original printed scale for a plan or section at 100% of its standalone vector size. */
  denominator?: number
  /** Axis names at A and B. */
  letters?: [string, string]
  marks: SheetMark[]
}

const coord = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e8
function point(v: unknown): v is XY {
  return Array.isArray(v) && v.length === 2 && v.every(coord)
}
function pair(v: unknown): v is [XY, XY] {
  return (
    Array.isArray(v) &&
    v.length === 2 &&
    point(v[0]) &&
    point(v[1]) &&
    Math.hypot(v[0][0] - v[1][0], v[0][1] - v[1][1]) >= 0.01
  )
}
function record(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}
function string(v: unknown, limit = 160): v is string {
  return typeof v === 'string' && v.trim() !== '' && v.length <= limit
}
function fail(): never {
  throw Error('Check the sheet coordinates, styles, source page and limits in the optional figures file.')
}

function markOf(report: string, input: unknown): SheetMark {
  if (!record(input)) return fail()
  const { kind, points, color, key, label, note, dashed, radius, rings } = input
  const type = MARKS.find((m) => m === kind)
  if (!type || !Array.isArray(points) || !points.every(point) || !string(color, 7) || !/^#[a-f0-9]{6}$/i.test(color))
    return fail()
  if (
    type === 'dot' || type === 'collar' || type === 'label'
      ? points.length !== 1
      : points.length < (type === 'area' ? 3 : 2)
  )
    return fail()
  if (key !== undefined && !string(key, 120)) return fail()
  if (label !== undefined && !string(label)) return fail()
  if (note !== undefined && !string(note, 360)) return fail()
  if (radius !== undefined && (!coord(radius) || radius < 1 || radius > 14)) return fail()
  if (dashed !== undefined && typeof dashed !== 'boolean') return fail()
  const { hollow, source, certificate } = input
  if (hollow !== undefined && (type !== 'dot' || typeof hollow !== 'boolean')) return fail()
  const physical = (value: unknown) => {
    if (value === undefined) return
    if (!string(value)) return fail()
    return reportPage(report, value) ?? fail()
  }
  const mark: SheetMark = {
    kind: type,
    points,
    color,
    key,
    label,
    note,
    dashed,
    radius,
    hollow,
    source: physical(source),
    certificate: physical(certificate),
  }
  const { unit, span, details } = input
  if (details !== undefined) {
    if (
      type !== 'collar' ||
      !label ||
      !Array.isArray(details) ||
      details.length > 4 ||
      !details.every((x) => string(x, 45))
    )
      return fail()
    mark.details = details
  }
  if (unit !== undefined) {
    if (type !== 'band' || !string(unit, 160)) return fail()
    mark.unit = unit
  }
  if (span !== undefined) {
    if (type !== 'dot' || !point(span) || span[0] < 0 || span[1] <= span[0]) return fail()
    mark.span = span
  }
  if (rings !== undefined) {
    if (
      type !== 'area' ||
      !Array.isArray(rings) ||
      !rings.every((r) => Array.isArray(r) && r.length >= 3 && r.every(point))
    )
      return fail()
    mark.rings = rings
  }
  return mark
}

/** The whole sheet must be sound. Skipping a broken trace or a boundary could change its meaning. */
export function readSheets(report: string, raw: unknown): Sheet[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > 48) return fail()
  let count = 0,
    vertices = 0
  return raw.map((sheet): Sheet => {
    if (!record(sheet)) return fail()
    const { title, kind, grid, source, note, ends, letters, marks } = sheet
    const type = SHEET_KINDS.find((k) => k === kind)
    if (
      !type ||
      !string(title, 120) ||
      !string(grid, 80) ||
      !string(note, 360) ||
      !string(source) ||
      !reportPage(report, source)
    )
      return fail()
    const result: Sheet = { title, kind: type, grid, source: reportPage(report, source), note, marks: [] }
    if (ends !== undefined) {
      if (!pair(ends)) return fail()
      result.ends = ends
    }
    const { plan, denominator, ticks } = sheet
    if (ticks !== undefined) {
      function ticksOk(a: unknown): a is number[] {
        return Array.isArray(a) && a.length > 0 && a.length <= 80 && a.every((t, i) => coord(t) && (!i || t > a[i - 1]))
      }
      if (!record(ticks) || !ticksOk(ticks.x) || !ticksOk(ticks.y)) return fail()
      if (
        ticks.easting !== undefined &&
        (typeof ticks.easting !== 'boolean' ||
          type !== 'section' ||
          !result.ends ||
          result.ends[0][0] === result.ends[1][0])
      )
        return fail()
      result.ticks = { x: ticks.x, y: ticks.y, easting: ticks.easting }
    }
    if (plan !== undefined) {
      if (type !== 'section' || !result.ends || !record(plan) || !pair(plan.ends) || !string(plan.source)) return fail()
      const page = reportPage(report, plan.source)
      if (!page || page === result.source) return fail()
      result.plan = { ends: plan.ends, source: page }
    }
    if (denominator !== undefined) {
      if (
        (type !== 'plan' && (type !== 'section' || !result.ends)) ||
        !coord(denominator) ||
        !Number.isInteger(denominator) ||
        denominator < 10 ||
        denominator > 10000000
      )
        return fail()
      result.denominator = denominator
    }
    if (letters !== undefined) {
      if (!Array.isArray(letters) || letters.length !== 2 || !string(letters[0], 5) || !string(letters[1], 5))
        return fail()
      result.letters = [letters[0], letters[1]]
    }
    if (!Array.isArray(marks) || !marks.length || (count += marks.length) > 40000) return fail()
    result.marks = marks.map((m) => {
      const mark = markOf(report, m)
      if ((vertices += mark.points.length + (mark.rings ?? []).reduce((n, r) => n + r.length, 0)) > 240000)
        return fail()
      return mark
    })
    const detail = sheet.profile
    if (detail !== undefined) {
      if (type !== 'section' || !record(detail) || plan !== undefined || denominator !== undefined) return fail()
      const { heading, details, columns, preferred } = detail
      if (
        !string(heading, 50) ||
        !string(columns, 100) ||
        !Array.isArray(details) ||
        details.length > 7 ||
        !details.every((r) => string(r, 66)) ||
        (preferred !== undefined && typeof preferred !== 'boolean')
      )
        return fail()
      const traces = result.marks.filter((m) => m.kind === 'trace')
      const axis = traces[0]?.points
      if (traces.length !== 1 || axis.length !== 2 || axis[0][0] !== 0 || axis[0][1] !== 0 || axis[1][0] < 0)
        return fail()
      const [x, y] = axis[1]
      const length = Math.hypot(x, y)
      if (length < 0.01 || length > 100000) return fail()
      for (const m of result.marks) {
        if (m.kind === 'area' || m.kind === 'line' || (m.kind === 'band' && m.points.length !== 2)) return fail()
        for (const [u, v] of m.points) {
          const along = (x * u + y * v) / length
          if (along < -0.001 || along > length + 0.001 || Math.abs(x * v - y * u) / length > 0.001) return fail()
          if (m.span && (m.span[1] > length + 0.001 || Math.abs((m.span[0] + m.span[1]) / 2 - along) > 0.001))
            return fail()
        }
      }
      result.profile = { heading, details, columns, preferred }
    }
    return result
  })
}

/** Only an explicit reference to one unambiguous plan joins source drawings.
 * Keep the order of the sections in the original package. */
export function linkedSheets(sheets: readonly Sheet[], selected: Sheet): Sheet[] {
  const page = selected.kind === 'plan' ? selected.source : selected.plan?.source
  if (!page) return []
  const plans = sheets.filter((s) => s.kind === 'plan' && s.source === page)
  if (plans.length !== 1) return []
  const sections = sheets.filter((s) => s.kind === 'section' && s.plan?.source === page)
  return sections.length ? [plans[0], ...sections] : []
}
