/** A snapshot of the open selection, shared by its figures, report and CSV. */
import { csvValue } from '@/lib/csv'
import type { SectionReview } from './drawings'
import { checkHole } from './checks'
import { type Span, overlaps, uncovered } from './intervals'
import { type ReportHole, printedGold } from './intersections'
import { gradeByRock } from './summary'
import { METALS, type Assay } from './sites'

export const availableMetals = (holes: readonly ReportHole[]) =>
  METALS.flatMap((_, m) => (holes.some((h) => h.assays.some((a) => a.values[m] != null)) ? [m] : []))

export function reading(a: Assay, metal: number) {
  const v = a.values[metal]
  if (v == null) return ''
  const limit = a.evidence?.limits?.[metal]
  return v > 0 ? v : limit ? `<${limit}` : 'Not detected'
}

function coverage(spans: readonly Span[], length: number | null) {
  const depth = length && length > 0 ? length : spans.reduce((v, s) => Math.max(v, s.to), 0)
  const gaps = uncovered(
    spans.filter((s) => s.from < depth),
    depth,
    0,
  )
  const sum = (parts: Span[]) => parts.reduce((s, p) => s + p.to - p.from, 0)
  return {
    metres: Math.max(0, depth - sum(gaps)),
    gaps: length && length > 0 ? gaps : [],
    overlap: sum(overlaps(spans, 0)),
  }
}

export function reportData(holes: readonly ReportHole[], metal: number | null) {
  if (!holes.length || holes.some((h) => h.site.report !== holes[0].site.report))
    throw Error('Choose holes from one report.')
  const sites = holes.map((h) => h.site)
  const status = holes.map((h) => {
    const rows = metal === null ? [] : h.assays.filter((a) => a.values[metal] != null)
    const assays = coverage(rows, h.site.length)
    const log = coverage(h.log, h.site.length)
    const findings = checkHole(h.site, h, sites)
    const detected = metal === null ? [] : rows.filter((s) => Number(s.values[metal]) > 0)
    const top =
      metal === null
        ? undefined
        : detected.reduce<Assay | undefined>(
            (best, a) => (!best || Number(a.values[metal]) > Number(best.values[metal]) ? a : best),
            undefined,
          )
    return { hole: h, assays, log, findings, top, measured: rows.length, censored: rows.length - detected.length }
  })
  const { property, report } = sites[0]
  const total = (get: (st: (typeof status)[number]) => number) => status.reduce((n, s) => n + get(s), 0)
  const printed = metal === 0 ? printedGold(holes) : []
  const gold = printed.filter((p) => p.grade !== undefined).sort((a, b) => Number(b.grade) - Number(a.grade))
  const warnings = status.flatMap((st) => [
    ...(st.hole.site.position ? [{ hole: st.hole.site.name, message: st.hole.site.position }] : []),
    ...st.findings.map((f) => ({ hole: st.hole.site.name, message: f.text })),
  ])
  return {
    property,
    report,
    holes,
    metal,
    status,
    printed,
    gold,
    warnings,
    rock: metal === null ? [] : gradeByRock(holes, metal),
    element: metal === null ? undefined : METALS[metal],
    knownLength: total((s) => Number((s.hole.site.length ?? 0) > 0)),
    drilled: total((s) => Math.max(0, s.hole.site.length ?? 0)),
    logged: total((s) => s.log.metres),
    sampled: total((s) => s.assays.metres),
    measured: total((s) => s.measured),
    censored: total((s) => s.censored),
    different: total((s) => s.hole.assays.filter((a) => a.evidence?.check === 'different').length),
    invalidDepths: total((s) => s.hole.invalidDepths ?? 0),
    invalidGrades: total((s) => s.hole.invalidGrades ?? 0),
    pages: new Set(
      holes
        .flatMap((h) => [
          h.site.source,
          ...h.log.map((r) => r.source),
          ...h.assays.flatMap((a) => [
            a.evidence?.source,
            a.evidence?.certificate,
            a.evidence?.summary,
            ...(a.evidence?.panels ?? []),
          ]),
        ])
        .filter(Boolean),
    ).size,
  }
}
export type ReportData = ReturnType<typeof reportData>

/** Along and offset are signed distances in the same frame used by the drawing.
 * Along is relative to the chosen collar, independent of the drawing's leading margin. */
export function offsetCsv(report: string, projection: SectionReview) {
  const rows: unknown[][] = [
    [
      'report',
      'axis_degrees',
      'origin_collar',
      'limit_each_side_m',
      'hole_id',
      'hole',
      'along_from_origin_m',
      'offset_right_m',
      'decision',
      'source',
    ],
  ]
  for (const r of projection.rows)
    rows.push([
      report,
      projection.bearing,
      projection.origin,
      projection.limit ?? '',
      r.id,
      r.name,
      r.along === undefined ? '' : Number(r.along.toFixed(6)),
      r.offset === undefined ? '' : Number(r.offset.toFixed(6)),
      r.status,
      r.source ?? '',
    ])
  return rows.map((row) => row.map(csvValue).join(',')).join('\r\n') + '\r\n'
}

/** The complete usable rows, including rows not plotted. Preserve the distinction between a limit and no value. */
export function evidenceCsv(data: ReportData): string {
  const rows: string[] = []
  const add = (row: unknown[]) => rows.push(row.map(csvValue).join(','))
  add([
    'report',
    'hole_id',
    'hole',
    'row',
    'from_m',
    'to_m',
    'unit',
    'sample',
    'source',
    'certificate',
    'gold_check',
    'recovery_pct',
    ...METALS.map((m) => m.column + '_ppm'),
    'reported_id',
    'expected_samples',
    'printed_Au_ppm',
    'calculated_Au_ppm',
    'printed_recovery_pct',
    'calculated_recovery_pct',
    'summary',
    'issue',
    'position',
    'longitude',
    'latitude',
    'elevation_m',
    'azimuth_deg',
    'dip_deg',
    'length_m',
    'invalid_depths',
    'invalid_grades',
    'exclude_position',
    'easting_m',
    'northing_m',
    'zone',
    'datum',
    ...METALS.map((m) => 'certificate_' + m.column),
  ])
  for (const { site, log, assays, invalidDepths, invalidGrades } of data.holes) {
    const id = [site.report, site.id.slice(1), site.name]
    const meta = [site.position, site.lon, site.lat, site.elevation, site.azimuth, site.dip, site.length]
    const tail = (a?: Assay) => [
      site.excludePosition ? 'yes' : '',
      site.grid?.easting,
      site.grid?.northing,
      site.grid?.zone,
      site.grid?.datum,
      ...METALS.map((_, i) => a?.evidence?.panels?.[i]),
    ]
    const none = Array(METALS.length).fill('')
    const details = new Map(printedGold([{ site, log, assays }]).map((item) => [item.id, item]))
    add([
      ...id,
      'collar',
      '',
      '',
      '',
      '',
      site.source,
      '',
      '',
      '',
      ...none,
      ...Array(8).fill(''),
      ...meta,
      invalidDepths,
      invalidGrades,
      ...tail(),
    ])
    for (const rock of log)
      add([
        ...id,
        'log',
        rock.from,
        rock.to,
        rock.unit,
        '',
        rock.source,
        '',
        '',
        '',
        ...none,
        ...Array(8).fill(''),
        ...meta,
        '',
        '',
        ...tail(),
      ])
    for (const assay of assays) {
      const e = assay.evidence
      const group = e?.intersection ? details.get(e.intersection) : undefined
      add([
        ...id,
        'assay',
        assay.from,
        assay.to,
        '',
        e?.tag,
        e?.source,
        e?.certificate,
        e?.check,
        e?.recovery,
        ...METALS.map((_, i) => reading(assay, i)),
        e?.intersection,
        e?.components,
        e?.reportedAu,
        group?.grade,
        e?.reportedRecovery,
        group?.recovery,
        e?.summary,
        group?.issue,
        ...meta,
        '',
        '',
        ...tail(assay),
      ])
    }
  }
  return rows.join('\r\n') + '\r\n'
}
