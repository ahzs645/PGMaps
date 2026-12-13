import { strToU8, Zip, ZipDeflate } from 'fflate'
import { toCsv } from '@pgmaps/geo-toolkit/export'
import { workbookColumnWidth, workbookSheetName } from '@/lib/mapApps/table'
import type { Cell, DisplayedColumns, ResultRow } from '@/lib/mapApps/resultTable'

export function resultCsv(rows: ResultRow[], columns: DisplayedColumns) {
  return toCsv<ResultRow>(
    columns.map(({ label, index }) => ({ header: label, value: (row) => row.cells[index] })),
    rows,
    { bom: true },
  )
}

const sheetNS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const packages = 'http://schemas.openxmlformats.org/package/2006'
const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.'

function xml(text: string) {
  // Excel reserves _xHHHH_ for encoded characters, even in inline strings.
  return text
    .replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_')
    .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '\uFFFD')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\r/g, '&#13;')
}

function letter(n: number): string {
  let name = ''
  for (let i = n + 1; i > 0; i = Math.floor((i - 1) / 26)) name = String.fromCharCode(65 + ((i - 1) % 26)) + name
  return name
}
function cell(at: string, value: Cell, header = false) {
  if (value === null || value === '') return ''
  if (typeof value === 'number') return Number.isFinite(value) ? '<c r="' + at + '"><v>' + value + '</v></c>' : ''
  if (value.length > 32767) throw Error('A cell exceeds the Excel text limit. Use Share CSV to keep the full text.')
  // A value beginning with "=" is text too. Never emit formula elements.
  return (
    '<c r="' +
    at +
    '" t="inlineStr"' +
    (header ? ' s="1"' : '') +
    '><is><t xml:space="preserve">' +
    xml(value) +
    '</t></is></c>'
  )
}

/** A single Open XML sheet. Feed bounded chunks to the phone's existing ZIP
 * writer so a large inventory doesn't require an in-memory workbook or DOM. */
export async function resultWorkbook(
  rows: ResultRow[],
  columns: DisplayedColumns,
  title: string,
  pause: () => Promise<void>,
) {
  if (rows.length > 1048575) throw Error('Too many rows for one sheet. Filter the table or use Share CSV.')
  const parts: Uint8Array[] = []
  const zip = new Zip((error, part) => {
    if (error) throw error
    parts.push(part)
  })
  function add(path: string, text: string) {
    const entry = new ZipDeflate(path, { level: 1 })
    zip.add(entry)
    entry.push(strToU8(text), true)
  }
  const links = (body: string) => '<Relationships xmlns="' + packages + '/relationships">' + body + '</Relationships>'
  const link = (id: number, kind: string, target: string) =>
    '<Relationship Id="rId' + id + '" Type="' + office + '/' + kind + '" Target="' + target + '"/>'
  add(
    '[Content_Types].xml',
    '<Types xmlns="' +
      packages +
      '/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="' +
      type +
      'sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="' +
      type +
      'worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="' +
      type +
      'styles+xml"/></Types>',
  )
  add('_rels/.rels', links(link(1, 'officeDocument', 'xl/workbook.xml')))
  add(
    'xl/workbook.xml',
    '<workbook xmlns="' +
      sheetNS +
      '" xmlns:r="' +
      office +
      '"><sheets><sheet name="' +
      xml(workbookSheetName(title)) +
      '" sheetId="1" r:id="rId1"/></sheets></workbook>',
  )
  add(
    'xl/_rels/workbook.xml.rels',
    links(link(1, 'worksheet', 'worksheets/sheet1.xml') + link(2, 'styles', 'styles.xml')),
  )
  add(
    'xl/styles.xml',
    '<styleSheet xmlns="' +
      sheetNS +
      '">' +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
  )
  const sheet = new ZipDeflate('xl/worksheets/sheet1.xml', { level: 1 })
  zip.add(sheet)
  const letters = columns.map((_, i) => letter(i))
  const range = 'A1:' + letters[letters.length - 1] + (rows.length + 1)
  let buffer =
    '<worksheet xmlns="' +
    sheetNS +
    '"><dimension ref="' +
    range +
    '"/>' +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' +
    columns
      .map(
        (c, i) =>
          '<col min="' +
          (i + 1) +
          '" max="' +
          (i + 1) +
          '" width="' +
          workbookColumnWidth(c.width) +
          '" customWidth="1"/>',
      )
      .join('') +
    '</cols><sheetData><row r="1">' +
    columns.map((c, i) => cell(letters[i] + 1, c.label, true)).join('') +
    '</row>'
  for (let i = 0; i < rows.length; i++) {
    const n = i + 2
    buffer +=
      '<row r="' + n + '">' + columns.map((c, j) => cell(letters[j] + n, rows[i].cells[c.index])).join('') + '</row>'
    if (buffer.length >= 65536) {
      sheet.push(strToU8(buffer))
      buffer = ''
      await pause()
    }
  }
  sheet.push(strToU8(buffer + '</sheetData><autoFilter ref="' + range + '"/></worksheet>'), true)
  zip.end()
  return parts
}
