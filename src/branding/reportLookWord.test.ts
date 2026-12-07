import type { TableBlock, TableCell, ThemeInput } from 'document-kit'
import { describe, expect, it } from 'vitest'
import { coloursLook, lookTable } from './reportLook'
import { parseBrandRecord } from './model'
import { brandedDocument, designedTable, fontTheme, wordFonts, wordLook } from './reportLookWord'

const colours = {
  ink: '#111111',
  paper: '#FFFFFF',
  primary: '#0B5FFF',
  muted: '#555555',
  light: '#EEEEEE',
  reverse: '#FFFFFF',
  line: '#CCCCCC',
  rule: '#DDDDDD',
}
const look = (style: string) => ({
  ...coloursLook({ colours }),
  table: lookTable({ documentation: { tables: { style } } }, { colours }),
})
const table: TableBlock = {
  type: 'table',
  columnWidths: [1, 1],
  borders: { insideVertical: { style: 'single', width: 0.75, color: 'cbd5e1' } },
  rows: [
    { role: 'header', cells: [{ content: { type: 'text', text: 'Term', bold: true }, shading: 'f1f5f9' }, 'Meaning'] },
    { cells: ['Small', '0–1.5'] },
    { cells: ['Large', { content: '7–18', shading: 'fdf2f2' }] },
  ],
}
const cell = (t: TableBlock, r: number, c: number) => t.rows[r]!.cells[c] as TableCell

describe('designedTable', () => {
  it('draws a ruled table cell by cell: capital heads over an ink rule, a line under each row, no sides', () => {
    const t = designedTable(table, wordLook(look('ruled')))
    expect(t.borders?.insideVertical).toEqual({ style: 'none' })
    const head = cell(t, 0, 0)
    expect(head.text).toMatchObject({ allCaps: true, bold: false, color: '555555', characterSpacing: 0.48 })
    // The head's own bold run gives way to the design.
    expect(head.content).toEqual({ type: 'text', text: 'Term' })
    expect(head.shading).toBeUndefined()
    expect(head.borders?.bottom).toEqual({ style: 'single', width: 1, color: '111111' })
    expect(cell(t, 1, 0).borders?.bottom).toEqual({ style: 'single', width: 0.5, color: 'cccccc' })
    expect(cell(t, 1, 0).borders?.left).toEqual({ style: 'none' })
    // Text flush to the table's edges; a plain cell's own fill is the writer's and gives way too.
    expect(cell(t, 1, 0).padding).toEqual({ left: 0 })
    expect(cell(t, 2, 1).shading).toBeUndefined()
  })

  it('bands a banded table and fills its head; a matrix keeps its own tints', () => {
    const banded = designedTable(table, wordLook(look('banded')))
    expect(cell(banded, 0, 1).shading).toBe('0b5fff')
    expect(cell(banded, 2, 0).shading).toBe('eeeeee')
    const matrix = designedTable(table, wordLook(look('banded')), { matrix: true, neutral: new Set(['f1f5f9']) })
    expect(cell(matrix, 2, 1).shading).toBe('fdf2f2')
  })

  it('leaves a table as it is without a look', () => {
    expect(designedTable(table, null)).toBe(table)
    expect(designedTable(table, wordLook({ ...coloursLook({ colours }), table: undefined }))).toBe(table)
  })
})

describe('brandedDocument', () => {
  it('sets the theme’s colours and every table in the look', () => {
    const given: { theme?: ThemeInput; sections: { body: unknown[] }[] } = {
      theme: { headings: [{ size: 12 }] },
      sections: [{ body: [table, { type: 'paragraph', content: 'x' }] }],
    }
    const doc = brandedDocument(given, look('ruled'))
    expect(doc.theme?.headings?.[0]).toEqual({ size: 12, color: '111111' })
    expect(doc.theme?.table?.headerFill).toBe('')
    expect((doc.sections[0]!.body[0] as TableBlock).borders?.insideHorizontal).toEqual({ style: 'none' })
    expect(doc.sections[0]!.body[1]).toEqual({ type: 'paragraph', content: 'x' })
  })
})

describe('wordFonts', () => {
  const face = (family: string) => ({
    schema: 'brandkit/consumer-profile/1',
    id: 'b',
    name: 'B',
    version: '1',
    colours,
    typography: Object.fromEntries(
      ['body', 'heading', 'label'].map((role) => [role, { family, weight: 400, style: 'normal', fallback: 'Arial' }]),
    ),
    logos: Object.fromEntries(
      ['primary', 'black', 'reverse'].map((k) => [
        k,
        {
          svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0H1V1Z"/></svg>',
          viewBox: [0, 0, 1, 1],
        },
      ]),
    ),
    provenance: { source: 's', status: 's' },
  })
  const brand = parseBrandRecord({
    key: 'b',
    profile: face('Brand Sans'),
    fonts: [
      { family: 'Brand Sans', weight: 400, style: 'normal', file: 'a.ttf', dataUrl: 'data:font/ttf;base64,AAEC' },
    ],
    notices: [],
  })

  it('embeds the brand’s faces only with its fonts on, and sets the theme in them', () => {
    expect(wordFonts({ brand, typography: true, pdfFonts: false })).toBeNull()
    const fonts = wordFonts({ brand, typography: true, pdfFonts: true })!
    expect(fonts.body).toBe('Brand Sans')
    expect([...(fonts.faces[0]!.bytes as Uint8Array)]).toEqual([0, 1, 2])
    const theme = fontTheme({ body: { font: 'Arial', size: 9, color: '000000' }, headings: [{ size: 12 }] }, fonts)
    expect(theme.body?.font).toBe('Brand Sans')
    expect(theme.headings?.[0]?.font).toBe('Brand Sans')
  })
})
