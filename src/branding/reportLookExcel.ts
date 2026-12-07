/**
 * A report look (`reportLook.ts`) on an Excel workbook a writer built with exceljs: titles in the look's heading
 * colour, notes muted, and a table's head and rows in its table design (`tableDesign`, cell by cell through
 * `tableCell`), as the PDF, the Word file and the HTML draw them. DOM-free; exceljs is the writer's.
 *
 * Excel carries no faces, so the brand's fonts stay out: a workbook names the faces every reader has. Sheets laid
 * out as someone else's template (a planner's "Other Considerations", the route card tool's sheet) keep that
 * template's look, so a row still pastes into it; only PGMaps' own sheets take the brand.
 */
import type { Border, Cell, Row } from 'exceljs'
import { exportLook, tableCell, tableDesign, type ReportLook, type TableDesign, type TableRule } from './reportLook'

export interface ExcelLook {
  look: ReportLook
  /** The look's table design; null draws a head in the look's fill and rules. */
  design: TableDesign | null
}

/** The look a workbook is written in, for the export brand (`exportLook`), or null for PGMaps' own. */
export function excelLook(selected: Parameters<typeof exportLook>[0] | null): ExcelLook | null {
  const look = exportLook(selected ?? undefined)
  return look ? { look, design: look.table ? tableDesign(look.table) : null } : null
}

/** A CSS colour (`#1a2b3c`) as exceljs takes it (`FF1A2B3C`). */
export const excelColour = (colour: string) => 'FF' + colour.replace(/^#/, '').toUpperCase()

export function excelRule(rule: TableRule | undefined): Partial<Border> | undefined {
  if (!rule) return undefined
  return {
    style: rule.pt >= 1.25 ? 'medium' : rule.pt < 0.5 ? 'hair' : 'thin',
    color: { argb: excelColour(rule.colour) },
  }
}

const solid = (colour: string) => ({
  type: 'pattern' as const,
  pattern: 'solid' as const,
  fgColor: { argb: excelColour(colour) },
})

/** A title cell in the look's heading colour. */
export function excelTitle(cell: Cell, x: ExcelLook | null) {
  if (x) cell.font = { ...cell.font, color: { argb: excelColour(x.look.colours.heading) } }
}

/** A note or caption in the look's muted colour. */
export function excelMuted(cell: Cell, x: ExcelLook | null) {
  if (x) cell.font = { ...cell.font, color: { argb: excelColour(x.look.colours.muted) } }
}

/** The first `columns` cells of a row, from column `from` (1-based). */
const cellsOf = (row: Row, columns: number, from = 1) =>
  Array.from({ length: columns }, (_, i) => row.getCell(from + i))

/**
 * A table the writer laid on a sheet, in the look's design: `head` its head row (none for a label/value list, whose
 * first column is its labels), `body` its rows in order, each `columns` wide from column `from`. A design's labels set
 * the head in capitals (Excel has no letter spacing).
 */
export function excelTable(
  x: ExcelLook | null,
  table: { head?: Row; body: readonly Row[]; columns: number; from?: number },
) {
  if (!x) return
  const { columns, from = 1 } = table
  const d = x.design
  const ink = excelColour(x.look.colours.ink)
  const edge = (i: number, at: { header: boolean; lastRow: boolean; bodyIndex: number }) =>
    d
      ? tableCell(d, { ...at, firstRow: at.header, firstColumn: i === 0, lastColumn: i === columns - 1 })
      : at.header
        ? {
            fill: x.look.colours.fill,
            top: undefined,
            bottom: { pt: 0.75, colour: x.look.colours.rule },
            left: undefined,
            right: undefined,
          }
        : {
            fill: undefined,
            top: undefined,
            bottom: { pt: 0.5, colour: x.look.colours.rule },
            left: undefined,
            right: undefined,
          }
  const paint = (cell: Cell, e: ReturnType<typeof edge>) => {
    if (e.fill) cell.fill = solid(e.fill)
    const border: Partial<Record<'top' | 'bottom' | 'left' | 'right', Partial<Border>>> = {}
    for (const side of ['top', 'bottom', 'left', 'right'] as const) {
      const rule = excelRule(e[side])
      if (rule) border[side] = rule
    }
    cell.border = border
  }
  if (table.head)
    cellsOf(table.head, columns, from).forEach((cell, i) => {
      paint(cell, edge(i, { header: true, lastRow: false, bodyIndex: -1 }))
      const label = !!d?.header.label
      if (label && typeof cell.value === 'string') cell.value = cell.value.toUpperCase()
      cell.font = {
        ...cell.font,
        bold: d ? d.header.bold : true,
        color: { argb: d ? excelColour(d.header.colour) : excelColour(x.look.colours.heading) },
        ...(label ? { size: Math.min(cell.font?.size ?? 11, 9) } : {}),
      }
    })
  table.body.forEach((row, index) => {
    const lastRow = index === table.body.length - 1
    cellsOf(row, columns, from).forEach((cell, i) => {
      paint(cell, edge(i, { header: false, lastRow, bodyIndex: index }))
      const first = d?.first && i === 0 ? d.first : null
      cell.font = {
        ...cell.font,
        ...(first ? { bold: first.bold, color: { argb: excelColour(first.colour) } } : { color: { argb: ink } }),
      }
    })
  })
}
