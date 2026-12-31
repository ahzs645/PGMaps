import type { Block, Document, ImageData, Section, TextRun } from 'document-kit'
import { REPORT_THEME, heading, link, p, small, t, table } from '@/lib/documentKit/blocks'
import { labPage } from '@/lib/drillholes/evidence'
import type { ReportData } from '@/lib/drillholes/reportData'
import { chosenParts, type ReportSelection } from './selection'

const ROWS = 60
const num = (v?: number | null, precision = 2) =>
  v == null ? '—' : v.toLocaleString('en-CA', { maximumFractionDigits: precision })
const depth = (a?: number, b?: number) => (a === undefined || b === undefined ? '—' : `${num(a, 3)}–${num(b, 3)}`)
const note = (s: string) => p(small(s, { color: '484848' }))
const cap = (n: number): Block[] =>
  n > ROWS ? [note(`First ${ROWS} of ${num(n)} entries. The evidence CSV retains all usable log and sample rows.`)] : []
const page = (src?: string, what = 'p.'): TextRun =>
  src ? link(`${what} ${src.split('=').at(-1)}`, src, { size: 9, color: '105D70' }) : small('—')
function overview({ data: d, title, made }: ReportSelection, showPositions = true): Block[] {
  const report = /^\d{1,7}$/.test(d.report)
    ? link(`AR ${d.report}`, `https://apps.nrs.gov.bc.ca/pub/aris/Detail/${d.report}`)
    : t(d.report)
  const metal = d.element
  const head = [
    heading(1, title),
    p([report, t(`   ·   ${d.property}${made ? '   ·   Package ' + made : ''}`)]),
    heading(
      2,
      `${num(d.holes.length)} ${d.holes.length === 1 ? 'hole' : 'holes'}   /   ${num(d.drilled)} m with recorded lengths`,
    ),
    p(
      `Geology covers ${num(d.logged)} m.${d.knownLength < d.holes.length ? ` ${d.holes.length - d.knownLength} holes have no known length.` : ''}${metal ? ` ${metal.label} results cover ${num(d.sampled)} m. Of ${num(d.measured)} results, ${num(d.censored)} are below detection.` : ' No metal readings are available.'}`,
    ),
    note(
      `Coverage counts overlapping depths once and stops at the recorded end where known. Depths are along the hole. Blank readings are unknown. A non-detect is distinct from a measured zero. Grades are in ppm. For gold, 1 ppm equals 1 g/t.`,
    ),
    note(
      `${num(d.pages)} source pages referenced in the collar, log and sample data. Skipped ${num(d.invalidDepths)} invalid depth rows and ${num(d.invalidGrades)} unreadable grades. The selected holes have ${num(d.different)} flagged gold differences. Measurements and check labels come from the local package.`,
    ),
    ...(!d.pages
      ? [note('This package does not include physical source pages. Follow the report link for the archive record.')]
      : []),
    heading(2, 'Holes in this selection'),
    table(
      ['Hole', 'Length (m)', 'Logged (m)', metal ? metal.column + ' (m)' : 'Assayed (m)', 'Samples', 'Collar'],
      d.status
        .slice(0, ROWS)
        .map((s) => [
          s.hole.site.name,
          num(s.hole.site.length),
          num(s.log.metres),
          metal ? num(s.assays.metres) : '—',
          metal ? num(s.measured) : '—',
          page(s.hole.site.source),
        ]),
      [23, 16, 16, 16, 15, 14],
    ),
    ...cap(d.status.length),
  ]
  const positions = [...new Set(d.holes.flatMap((h) => (h.site.position ? [h.site.position] : [])))]
  return [
    ...head,
    ...(showPositions ? positions.slice(0, 4).map(note) : []),
    note(
      'A review of the selected records. These drawings do not establish true widths, current title or mineral resources.',
    ),
  ]
}

function highlights(d: ReportData): Block[] {
  return [
    heading(2, 'Printed and recalculated gold'),
    p(
      'A calculated value requires all expected tags with positive results in a continuous interval. Each grade and available recovery is weighted by sample length. The comparison uses the package readings.',
    ),
    table(
      ['ID / hole', 'From–to (m)', 'Au printed / calc. (g/t)', 'Recovery printed / calc. (%)', 'Table', 'Evidence'],
      d.printed
        .slice(0, ROWS)
        .map((h) => [
          h.id + ' · ' + h.hole.name,
          depth(h.from, h.to),
          num(h.printedGrade, 5) + ' / ' + num(h.grade, 5),
          num(h.printedRecovery, 1) + ' / ' + num(h.recovery, 1),
          page(h.summary),
          h.issue ?? (h.allLinked ? 'Matched tags' : 'Check sources'),
        ]),
      [20, 18, 17, 18, 10, 17],
    ),
    ...cap(d.printed.length),
    note(
      'A dash means unavailable. Recoveries over 100% are kept as recorded. Matched tags require both page links and a matching gold check on every component.',
    ),
    heading(2, 'Components and laboratory pages'),
    ...components(d),
  ]
}
function components(d: ReportData): Block[] {
  const a = d.printed.flatMap((h) => h.samples.map((s) => ({ h, s })))
  return [
    table(
      ['ID', 'Sample', 'From–to (m)', 'Au (ppm)', 'Log', 'Lab', 'Gold check'],
      a
        .slice(0, ROWS)
        .map(({ h, s }) => [
          h.id,
          s.evidence.tag ?? '—',
          depth(s.from, s.to),
          s.values[0] === 0 ? 'ND' : num(s.values[0], 6),
          page(s.evidence.source),
          page(labPage(s.evidence, 0)),
          s.evidence.check ?? '—',
        ]),
      [9, 14, 22, 14, 11, 11, 19],
    ),
    ...cap(a.length),
  ]
}
function observations(d: ReportData): Block[] {
  const metal = d.metal
  if (metal === null) return []
  const a = d.status.flatMap(({ hole, top }) => (top ? [{ site: hole.site, top }] : []))
  return [
    heading(2, `Highest ${d.element?.column} detection per hole`),
    note('Single samples only. Ties show the first row in the package. A hole without a detection has no row here.'),
    table(
      ['Hole', 'Sample', 'From–to (m)', 'Grade (ppm)', 'Recovery (%)', 'Log', 'Lab'],
      a
        .slice(0, ROWS)
        .map(({ site, top }) => [
          site.name,
          top.evidence?.tag ?? '—',
          depth(top.from, top.to),
          String(top.values[metal]),
          num(top.evidence?.recovery, 1),
          page(top.evidence?.source),
          page(labPage(top.evidence, metal)),
        ]),
      [17, 14, 21, 14, 12, 11, 11],
    ),
    ...cap(a.length),
  ]
}

type Picture = { svg: string; width: number; height: number; caption?: string }
export interface ReportPictures {
  sheet?: Picture
  charts: Map<string, Picture>
}

/** The file writers receive the same checked document. No figure is drawn from an HTML screenshot. */
export async function drillDocument(
  selection: ReportSelection,
  pictures: ReportPictures,
  raster: (svg: string, width: number) => Promise<Uint8Array>,
): Promise<Document> {
  const { title, data: d, charts, sheet } = selection
  const chosen = chosenParts(selection)
  const figures = charts.filter((c) => chosen.has(c.key))
  // On a short report the coverage chart, the two small tables and the overview
  // fit on one page. Keep the longer component registers with the other figures.
  const compact =
    d.holes.length <= 3 &&
    !chosen.has('highlights') &&
    d.warnings.length <= 4 &&
    d.warnings.reduce((n, w) => n + w.message.length, 0) < 320 &&
    figures[0]?.key === 'coverage' &&
    figures.length % 2 === 1
  const sections: (Omit<Section, 'body'> & { body: Block[] })[] = [
    { body: overview(selection, !(compact && chosen.has('checks'))) },
  ]
  async function figure(pic: Picture, alt: string, width: number): Promise<Block> {
    const image: ImageData = {
      bytes: await raster(pic.svg, Math.max(2020, pic.width * 2)),
      format: 'png',
      svg: pic.svg,
      width: pic.width,
      height: pic.height,
      printWidth: width,
    }
    return { type: 'figure', image, alt, align: 'center' }
  }
  if (sheet && chosen.has('sheet')) {
    if (!pictures.sheet) throw Error('The map or section is missing.')
    const landscape = pictures.sheet.width > pictures.sheet.height
    const contentHeight = landscape ? 435 : 615
    const width = Math.min(landscape ? 635 : 495, (contentHeight * pictures.sheet.width) / pictures.sheet.height)
    const caution = sheet.denominator ? ' This figure is resized. Use the graphic scale.' : ''
    sections.push({
      page: {
        orientation: landscape ? 'landscape' : 'portrait',
        paper: 'letter',
        margins: { left: 40, right: 40, top: 46, bottom: 50, header: 18, footer: 22 },
      },
      body: [
        await figure(pictures.sheet, sheet.title, width),
        p([
          small((pictures.sheet.caption ?? sheet.note) + caution),
          ...(sheet.source ? [t('  '), page(sheet.source, 'Source p.')] : []),
          ...(sheet.plan ? [t('  '), page(sheet.plan.source, 'Plan p.')] : []),
        ]),
      ],
    })
  }
  if (compact) {
    const cover = figures.shift()!
    const pic = pictures.charts.get(cover.key)
    if (!pic) throw Error('Missing coverage chart.')
    const width = Math.min(404, (180 * pic.width) / pic.height)
    sections[0].body.push(await figure(pic, cover.label, width), note(cover.caption))
  }
  for (let i = 0; i < figures.length; i += 2) {
    const body: Block[] = []
    for (const item of figures.slice(i, i + 2)) {
      const pic = pictures.charts.get(item.key)
      if (!pic) throw Error('The figure is missing.')
      const width = Math.min(500, (243 * pic.width) / pic.height)
      body.push(await figure(pic, item.label, width), note(item.caption))
    }
    sections.push({ page: { orientation: 'portrait', paper: 'letter' }, body })
  }
  const tables: Block[] = []
  if (chosen.has('highlights')) tables.push(...highlights(d))
  if (chosen.has('readings')) tables.push(...observations(d))
  if (chosen.has('checks'))
    tables.push(
      heading(2, 'Record checks'),
      table(
        ['Hole', 'Review before using'],
        d.warnings.slice(0, ROWS).map((w) => [w.hole, w.message]),
        [22, 78],
      ),
      ...cap(d.warnings.length),
    )
  if (tables.length) {
    if (compact) sections[0].body.push(...tables)
    else if (figures.length % 2) sections[sections.length - 1].body.push(...tables)
    else sections.push({ page: { orientation: 'portrait', paper: 'letter' }, body: tables })
  }
  return { metadata: { title }, theme: REPORT_THEME, sections }
}
