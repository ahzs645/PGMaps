/** The browser passes in an immutable selection and an optional snapshot of its chart. */
import { csvRows } from '@pgmaps/geo-toolkit/export'
import { pivotAggregations, type ReportField, type ReportResult } from '@pgmaps/geo-toolkit/visualizations'
import {
  document,
  section,
  table,
  headerRow,
  paragraph,
  heading,
  figure,
  type Block,
  type ImageData,
} from 'document-kit'
import { columnLetters, writeWorkbook, type SheetSpec, type Cell, type ChartSpec } from 'document-kit/xlsx'
import { kitDocumentHtml, kitDocumentDocx, kitDocumentPdf } from '@/branding/kitDocumentFiles'
import type { ReportFormat } from './formats'

export type ReportFileInput = {
  title: string
  context?: string
  result: ReportResult
  day: string
  chart?: ImageData
  continuation?: ImageData[]
}
const caption = (r: ReportResult) =>
  [r.measure.label, r.measure.unit, pivotAggregations[r.recipe.pivot.aggregation]].filter(Boolean).join(' · ')
const columnNames = (r: ReportResult) => r.pivot.columns.map((c) => (r.columnHeading ? c.label : r.measure.label))
const details = ({ title, context, day, result: r }: ReportFileInput) =>
  [
    title,
    r.dataset.label,
    caption(r),
    context,
    day + ' · ' + r.rows.length + ' of ' + r.dataset.rows.length + ' records',
    r.dataset.description,
    r.recipe.query.trim() && 'Filter   ' + r.recipe.query.trim(),
    r.recipe.note,
    r.recipe.chart === 'box' ? 'Box plots show the median, quartiles and observed range of the original records.' : '',
  ].filter((s): s is string => !!s)

export function reportCsv(r: ReportResult) {
  return csvRows(
    [
      [r.rowHeading, ...columnNames(r)],
      ...r.pivot.rows.map((row, i) => [row.label, ...r.pivot.cells[i].map((c) => c.value)]),
    ],
    { bom: true },
  )
}

const header = (cells: string[]) => ({ height: 30, cells: cells.map((value) => ({ value, style: 'header' })) })
function mask({ unit, decimals }: ReportField) {
  const digits = '#,##0' + (decimals ? '.' + '0'.repeat(decimals) : '')
  if (unit === 'CAD' || unit === '$') return '"$"' + digits
  if (unit === '%') return digits + '%'
  return digits + (unit ? ' " ' + unit.replace(/"/g, '') + '"' : '')
}
const dataCell = (value: Cell, field: ReportField): Cell =>
  typeof value === 'number' && (field.unit || field.decimals)
    ? {
        value: field.unit === '%' ? value / 100 : value,
        style: { numFmt: mask(field) },
      }
    : value

const aggregates = {
  single: 'max',
  mean: 'average',
  stddev: 'stdDev',
  variance: 'var',
  min: 'min',
  max: 'max',
  count: 'count',
  sum: 'sum',
} as const
/** Native Excel pivots cannot express median or use the same field as an axis and a measure here. */
export function nativePivot(r: ReportResult): SheetSpec['pivot'] {
  const { rows, columns, aggregation, measure, subtotals } = r.recipe.pivot
  if (
    !r.rows.length ||
    !rows.length ||
    caption(r).length > 255 ||
    aggregation === 'median' ||
    subtotals ||
    [...rows, ...columns].includes(measure) ||
    (r.rows.length + 1) * r.dataset.fields.length > 1_000_000 ||
    r.dataset.fields.some(
      (f) => f.unit === '%' && ([...rows, ...columns].includes(f.key) || aggregation === 'variance'),
    ) ||
    [...rows, ...columns].some((k) => r.rows.some((row) => row[k] === ''))
  )
    return
  return {
    source: 'Records',
    rows,
    columns,
    value: measure,
    aggregate: aggregates[aggregation],
    numFmt: mask(r.measure),
    caption: caption(r),
    headerStyle: 'header',
  }
}

export function reportWorkbook(input: ReportFileInput) {
  const { result: r, chart } = input
  const { pivot, dataset, measure, recipe } = r
  const columns = columnNames(r)
  const summary = [
    header([r.rowHeading, ...columns]),
    ...pivot.rows.map((row, i) => ({
      cells: [row.label, ...pivot.cells[i].map((c) => dataCell(c.value, measure))],
    })),
  ]
  const native = nativePivot(r)
  const legend = native
    ? 'Pivot reads the filtered Records. Refresh it after editing. Summary is the issued snapshot.'
    : 'Summary contains the calculated values. This layout is exported as a fixed table.'
  const notes = [
    ...details(input),
    legend,
    ...dataset.fields.map((f) => [f.key, f.label, f.unit].filter(Boolean).join(' · ')),
  ]
  const charts: ChartSpec[] = []
  const last = summary.length
  if (['bars', 'stacked', 'lines'].includes(recipe.chart) && !recipe.pivot.subtotals) {
    charts.push({
      at: 'A' + (last + 3),
      width: 516,
      height: 240,
      title: caption(r),
      type: recipe.chart === 'lines' ? 'line' : 'column',
      stacked: recipe.chart === 'stacked',
      legend: 'bottom',
      yAxis: { numFmt: mask(measure), gridLines: true },
      series: columns.map((name, j) => {
        const col = columnLetters(j + 1)
        return { name, categories: 'A2:A' + last, values: col + '2:' + col + last }
      }),
    })
  }
  const sheets: SheetSpec[] = [
    {
      name: 'Summary',
      freeze: 'B2',
      columns: [36, ...columns.map((c) => Math.min(52, Math.max(20, c.length + 2)))],
      rows: summary,
      charts,
      images:
        !charts.length && chart
          ? [
              {
                data: chart.bytes,
                at: 'A' + (last + 3),
                width: 510,
                height: (510 * (chart.height ?? 1)) / (chart.width ?? 1),
                altText: caption(r),
              },
            ]
          : [],
    },
    {
      name: 'Details',
      columns: [95],
      rows: [
        header(['Report details']),
        ...notes.map((value) => ({
          height: Math.max(22, Math.min(408, 16 * (Math.ceil(value.length / 75) + value.split('\n').length - 1))),
          cells: [{ value, style: 'note' }],
        })),
      ],
    },
    {
      name: 'Records',
      freeze: 'B2',
      columns: dataset.fields.map((f) => Math.min(50, Math.max(19, f.key.length + 3))),
      rows: [
        header(dataset.fields.map((f) => f.key)),
        ...r.rows.map((row) => dataset.fields.map((f) => dataCell(row[f.key] ?? null, f))),
      ],
    },
  ]
  if (native) sheets.push({ name: 'Pivot', pivot: native })
  const file = writeWorkbook({
    styles: {
      header: { font: { bold: true, color: 'FFFFFF' }, fill: '096959', alignment: { wrap: true, vertical: 'center' } },
      note: { font: { color: '173942' }, alignment: { wrap: true, vertical: 'center' } },
    },
    sheets,
  })
  if (file.losses.length) throw Error('The workbook writer could not preserve ' + file.losses[0].detail)
  return file.bytes
}

export function reportDocument(input: ReportFileInput, embedded = false) {
  const { result: r, chart, title } = input
  const [, , ...notes] = details(input)
  const body: Block[] = [heading(1, title), heading(2, r.dataset.label), ...notes.map((s) => paragraph(s))]
  const tables: Block[] = []
  const columns = columnNames(r)
  // Repeat the row label on each column group rather than shrinking a wide table to illegibility.
  for (let col = 0; col < columns.length; col += 5) {
    const band = columns.slice(col, col + 5)
    tables.push(
      table(
        [
          headerRow([r.rowHeading, ...band]),
          ...r.pivot.rows.map((row, i) => ({
            cells: [row.label, ...r.pivot.cells[i].slice(col, col + 5).map((c) => r.format(c.value))],
          })),
        ],
        {
          columnWidths: [1.65, ...band.map(() => 1)],
          columnAlign: ['left', ...band.map(() => 'right' as const)],
          spaceAfter: 12,
          repeatHeader: true,
        },
      ),
    )
  }
  const plot = chart
    ? [chart, ...(input.continuation ?? [])].map((image, i) =>
        figure(image, {
          alt: caption(r) + (i ? ' · continued ' + (i + 1) : ''),
          align: 'center',
          fit: { width: 512, height: 365, upscale: true },
        }),
      )
    : []
  if (!plot.length || r.recipe.layout === 'table-first') body.push(...tables, ...plot)
  else body.push(...plot, ...(r.recipe.layout === 'chart-only' ? [] : tables))
  if (embedded)
    body.push(
      paragraph('The embedded workbook contains the filtered source records. The Word report is a separate snapshot.'),
    )
  return document(
    [section(body, { page: { paper: 'letter', margins: { left: 40, right: 40, top: 58, bottom: 50 } } })],
    { metadata: { title } },
  )
}

export async function buildReportFile(input: ReportFileInput, format: ReportFormat) {
  if (format === 'csv') return reportCsv(input.result)
  if (format === 'xlsx') return reportWorkbook(input)
  const embed = format === 'embedded'
  const doc = reportDocument(input, embed)
  if (format === 'html') return kitDocumentHtml(doc)
  if (format === 'pdf') {
    const { bytes, notes } = await kitDocumentPdf(doc, input.day)
    if (notes) throw Error(notes)
    return bytes
  }
  return kitDocumentDocx(doc, input.day, embed ? { name: 'Report.xlsx', bytes: reportWorkbook(input) } : undefined)
}
