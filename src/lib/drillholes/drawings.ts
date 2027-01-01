import { eastOf, frameOf, southOf } from './geometry'
import { directionOf } from './checks'
import type { ReportHole } from './intersections'
import { GROUPS, METALS, type Site } from './sites'
import { labPage } from './evidence'
import { formatGrade } from './grades'
import type { Sheet, SheetMark, XY } from './sheets'

const RAD = Math.PI / 180
const gridName = (site: Site) => site.grid && `${site.grid.datum} / UTM ${site.grid.zone}`
const measuredLength = (h: ReportHole) =>
  h.site.length ??
  Math.max(
    h.log.reduce((d, s) => Math.max(d, s.to), 0),
    h.assays.reduce((d, s) => Math.max(d, s.to), 0),
  )

/** Never mix local metre offsets with reported UTM coordinates. */
function coordinates(holes: readonly ReportHole[]) {
  const grid = gridName(holes[0].site)
  const recorded = !!grid && holes.every((h) => gridName(h.site) === grid)
  const frame = frameOf(
    holes.map((h) => h.site),
    null,
  )
  return {
    grid: recorded ? grid : 'Local metres from mean collar position',
    at: ({ grid, lon, lat }: Site): XY =>
      recorded && grid ? [grid.easting, grid.northing] : [eastOf(frame, lon), -southOf(frame, lat)],
    note: recorded
      ? 'Coordinates as supplied.'
      : `Approximate local origin ${frame.longitude.toFixed(5)}°, ${frame.latitude.toFixed(5)}°.`,
  }
}

const endOf = (h: ReportHole, [x, y]: XY): XY | undefined => {
  const s = h.site
  if (!directionOf(s).sure || s.localAzimuth || s.dip === null || s.azimuth === null || Math.abs(s.dip) >= 90) return
  const horizontal = measuredLength(h) * Math.cos(s.dip * RAD)
  return [x + horizontal * Math.sin(s.azimuth * RAD), y + horizontal * Math.cos(s.azimuth * RAD)]
}

export function collarPlan(all: readonly ReportHole[], section?: Sheet, review?: SectionReview): Sheet | undefined {
  const holes = all.filter((h) => !h.site.excludePosition)
  if (!holes.length) return
  const excluded = all.length - holes.length
  const { grid, at, note } = coordinates(holes)
  const marks: SheetMark[] = []
  const byId = review?.limit === undefined ? undefined : new Map(review.rows.map((r) => [r.id, r]))
  const axis =
    section && !section.source && section.grid === grid && section.kind === 'section' ? section.ends : undefined
  if (axis) {
    marks.push({ kind: 'line', points: axis, color: '#104e83', key: 'Calculated section X–X′', dashed: true })
    for (const [i, point] of axis.entries()) {
      marks.push({ kind: 'label', points: [point], color: '#104e83', label: i ? 'X′' : 'X' })
    }
  }
  for (const h of holes) {
    if (byId && byId.get(h.site.id)?.status !== 'In section') continue
    const start = at(h.site)
    const end = endOf(h, start)
    if (end)
      marks.push({
        kind: 'trace',
        points: [start, end],
        color: '#d522a2',
        key: 'Straight trace from collar',
        note: h.site.name,
      })
  }
  for (const { site } of holes) {
    const row = byId?.get(site.id)
    const outside = row && row.status !== 'In section'
    marks.push({
      kind: 'collar',
      points: [at(site)],
      color: outside ? '#aeb6c5' : '#83cd32',
      key: outside ? 'Plan only' : row ? 'In section' : 'Drill collar',
      label: site.name,
      note: row
        ? [row.status, `${row.offset?.toFixed(1)} m from plane`, site.position].filter(Boolean).join(' · ')
        : site.position,
      source: site.source,
    })
  }
  const flagged = holes.filter((h) => h.site.position).length
  return {
    kind: 'plan',
    title: axis ? 'Drillhole plan · X–X′' : 'Drillhole plan',
    grid,
    marks,
    source: holes.length === 1 ? holes[0].site.source : undefined,
    note: `${axis ? 'X–X′ is the calculated projection line. ' : ''}${byId ? `Collars within ±${review?.limit} m of the plane are eligible. Grey collars are shown only on the plan. ` : ''}${excluded ? 'Omitted ' + excluded + ' disputed positions. ' : ''}${note} Traces use collar directions. Vertical and uncertain directions show collars only. No terrain or claim boundaries.${flagged ? ` ${flagged} qualified positions.` : ''}`,
  }
}

/** Filter before rendering. A dip plane requires neither an elevation nor a compass bearing. */
export function profileHoles(holes: readonly ReportHole[]) {
  return holes.filter((h) => {
    const length = measuredLength(h)
    return h.site.dip !== null && Math.abs(h.site.dip) <= 90 && length >= 0.01 && length <= 100000
  })
}

/** A single hole in its dip plane. The length plotted is measured depth. No inferred north or ground surface. */
export function drillProfile(h: ReportHole, metal: number | null): Sheet | undefined {
  const { site, log, assays } = h
  const length = measuredLength(h)
  if (!length || length <= 0 || site.dip === null || Math.abs(site.dip) > 90) return
  const slope = site.dip * RAD
  const point = (d: number): XY => [d * Math.cos(slope), d * Math.sin(slope)]
  const marks: SheetMark[] = [
    { kind: 'trace', color: '#111111', points: [point(0), point(length)], key: 'Straight profile' },
  ]
  for (const rock of log) {
    if (rock.from >= length) continue
    const group = GROUPS[rock.group]
    marks.push({
      kind: 'band',
      points: [point(rock.from), point(Math.min(length, rock.to))],
      color: group.color,
      key: group.label,
      unit: rock.unit,
      note: `${rock.from}–${rock.to} m · ${rock.unit}`,
      source: rock.source,
    })
  }
  marks.push(
    { kind: 'collar', points: [point(0)], color: '#ffffff', label: site.name },
    { kind: 'label', points: [point(length)], color: '#151515', label: `End ${length} m` },
  )
  if (metal !== null) {
    const hits = assays
      .filter((a) => (a.values[metal] ?? 0) > 0 && a.to <= length)
      .sort((a, b) => Number(b.values[metal]) - Number(a.values[metal]))
      .slice(0, 8)
    for (const s of hits) {
      marks.push({
        kind: 'dot',
        points: [point((s.from + s.to) / 2)],
        color: '#b2212f',
        radius: 4,
        key: `${METALS[metal].column} · highest detections`,
        label: `${formatGrade(metal, Number(s.values[metal]))} · ${s.from} m`,
        span: [s.from, s.to],
        note: `${s.evidence?.tag ?? site.name} · ${s.from}–${s.to} m`,
        source: s.evidence?.source,
        certificate: labPage(s.evidence, metal),
      })
    }
  }
  return {
    kind: 'section',
    title: `Drill profile · ${site.name}`,
    profile: {
      heading: site.name,
      columns: metal === null ? 'Geology only' : METALS[metal].label + ' and start depth (m)',
      details: [
        ...(site.grid
          ? [`${site.grid.datum} / UTM ${site.grid.zone}`, `${site.grid.easting} E     ${site.grid.northing} N`]
          : []),
        ...(site.azimuth !== null ? [`Azimuth    ${site.azimuth}°${site.localAzimuth ? ' local' : ''}`] : []),
        `Dip    ${site.dip}°`,
        `End of hole    ${length} m`,
      ],
    },
    grid: 'Horizontal and vertical metres from collar',
    marks,
    source: site.source,
    note: `Dip ${site.dip}°. Straight dip-plane model. Rock groups follow the package. Depths run along the hole.${metal === null ? '' : ' Up to eight highest detections labelled by start depth.'}${site.position ? ' ' + site.position : ''}`,
  }
}

export interface OffsetReview {
  id: string
  name: string
  source?: string
  along?: number
  offset?: number
  status:
    | 'In section'
    | 'Outside limit'
    | 'Missing elevation'
    | 'Disputed position'
    | 'Check direction'
    | 'Missing depth'
}

export interface SectionReview {
  rows: OffsetReview[]
  origin: string
  bearing: number
  limit?: number
  sheet?: Sheet
}

/** Signed distances from the selected collar and plane in the full plan's coordinate frame.
 * Apply the filter only after choosing the grid and origin. A collar can stay on
 * the plan even when no defensible straight trace can be drawn. */
export function reviewSection(
  all: readonly ReportHole[],
  center: ReportHole,
  bearing: number,
  limit?: number,
): SectionReview | undefined {
  if (
    center.site.excludePosition ||
    !Number.isFinite(bearing) ||
    (limit !== undefined && (!Number.isFinite(limit) || limit < 0))
  )
    return
  const holes = all.filter((h) => !h.site.excludePosition)
  if (!holes.length) return
  const { grid, at } = coordinates(holes)
  const [x, y] = at(center.site)
  const sin = Math.sin(bearing * RAD),
    cos = Math.cos(bearing * RAD)
  const marks: SheetMark[] = []
  let count = 0,
    far = 0
  const review: SectionReview = { rows: [], origin: center.site.name, bearing, limit }
  const collars: SheetMark[] = []
  for (const h of all) {
    const { site, log } = h
    const row: OffsetReview = { id: site.id, name: site.name, source: site.source, status: 'Disputed position' }
    review.rows.push(row)
    if (site.excludePosition) continue
    const [e, n] = at(site)
    const start = (e - x) * sin + (n - y) * cos
    const off = (e - x) * cos - (n - y) * sin
    row.along = start
    row.offset = off
    const z = site.elevation,
      dip = site.dip
    const length = measuredLength(h)
    if (z === null) {
      row.status = 'Missing elevation'
      continue
    }
    if (!(length > 0)) {
      row.status = 'Missing depth'
      continue
    }
    if (dip === null || Math.abs(dip) > 90 || site.bends || (!endOf(h, [0, 0]) && Math.abs(dip) !== 90)) {
      row.status = 'Check direction'
      continue
    }
    if (limit !== undefined && Math.abs(off) > limit + 1e-8) {
      row.status = 'Outside limit'
      continue
    }
    row.status = 'In section'
    const along = Math.cos(((site.azimuth ?? 0) - bearing) * RAD) * Math.cos(dip * RAD)
    const point = (d: number): XY => [start + along * d, z + d * Math.sin(dip * RAD)]
    far = Math.max(far, Math.abs(off))
    count++
    collars.push({
      kind: 'collar',
      points: [point(0)],
      color: '#111111',
      label: site.name,
      note: `${off.toFixed(1)} m from plane (right positive)`,
      source: site.source,
    })
    marks.push({
      kind: 'trace',
      color: '#111111',
      points: [point(0), point(length)],
      key: 'Straight trace',
      note: site.name,
    })
    for (const rock of log) {
      if (rock.from >= length) continue
      const group = GROUPS[rock.group]
      marks.push({
        kind: 'band',
        points: [point(rock.from), point(Math.min(rock.to, length))],
        color: group.color,
        key: group.label,
        note: `${site.name} · ${rock.unit} · ${rock.from}–${rock.to} m`,
        source: rock.source,
      })
    }
  }
  if (!count) return review
  // X and X′ are the same two points on the plan and the section. Give even a
  // single vertical hole a finite horizontal frame and always include the origin.
  let near = 0,
    end = 0,
    low = Infinity,
    high = -Infinity
  for (const m of marks)
    if (m.kind === 'trace') {
      for (const [u, v] of m.points) {
        near = Math.min(near, u)
        end = Math.max(end, u)
        low = Math.min(low, v)
        high = Math.max(high, v)
      }
    }
  const pad = Math.max(5, 0.08 * (end - near), 0.32 * (high - low))
  near -= pad
  end += pad
  function station(distance: number): XY {
    return [x + distance * sin, y + distance * cos]
  }
  for (const mark of [...marks, ...collars]) mark.points = mark.points.map(([u, v]) => [u - near, v])
  review.sheet = {
    kind: 'section',
    title: `Section X–X′ along ${bearing}° · ${center.site.name}`,
    ends: [station(near), station(end)],
    letters: ['X', 'X′'],
    grid,
    marks: [...marks, ...collars],
    note: `Projected ${count} of ${all.length} collars.${limit === undefined ? '' : ` Collar limit ±${limit} m.`}${all.length > holes.length ? ' Disputed coordinates excluded.' : ''} Straight traces from recorded directions and elevations. Largest collar offset ${far.toFixed(1)} m. Station zero at X. The plane passes through ${center.site.name} at ${(-near).toFixed(1)} m from X.`,
  }
  return review
}

export function projectSection(all: readonly ReportHole[], center: ReportHole, bearing: number, limit?: number) {
  return reviewSection(all, center, bearing, limit)?.sheet
}
