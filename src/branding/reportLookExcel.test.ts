import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { coloursLook, lookTable } from './reportLook'
import { excelColour, excelLook, excelTable, excelTitle, type ExcelLook } from './reportLookExcel'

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
const excel = (style: string): ExcelLook =>
  excelLook({
    brand: {
      look: { ...coloursLook({ colours }), table: lookTable({ documentation: { tables: { style } } }, { colours }) },
      profile: { colours } as never,
    },
  })!

function sheet() {
  const book = new ExcelJS.Workbook()
  const ws = book.addWorksheet('T')
  const head = ws.addRow(['Check', 'Result'])
  const body = [ws.addRow(['Licence', 'Yes']), ws.addRow(['Permit', 'No'])]
  return { ws, head, body }
}

describe('excelTable', () => {
  it('has no look with the report look off', () => {
    expect(excelLook({ brand: { profile: { colours } as never }, reportLook: false })).toBeNull()
    expect(excelLook(null)).toBeNull()
  })

  it('leaves a sheet alone with no look', () => {
    const { head, body } = sheet()
    excelTable(null, { head, body, columns: 2 })
    expect(head.getCell(1).value).toBe('Check')
    expect(head.getCell(1).fill).toBeUndefined()
  })

  it('sets a ruled design: capital labels, a head rule and body rules, no fills', () => {
    const { head, body } = sheet()
    excelTable(excel('ruled'), { head, body, columns: 2 })
    expect(head.getCell(1).value).toBe('CHECK')
    expect(head.getCell(1).font.color?.argb).toBe(excelColour('#555555'))
    expect(head.getCell(1).border.bottom?.style).toBeDefined()
    expect(head.getCell(1).fill).toBeUndefined()
    expect(body[0].getCell(2).font.color?.argb).toBe(excelColour('#111111'))
  })

  it('fills a banded design’s head', () => {
    const { head, body } = sheet()
    excelTable(excel('banded'), { head, body, columns: 2 })
    expect(head.getCell(1).fill).toMatchObject({ type: 'pattern', pattern: 'solid' })
  })

  it('colours a title in the heading colour', () => {
    const { ws } = sheet()
    const cell = ws.addRow(['Block 7']).getCell(1)
    cell.font = { bold: true, size: 13 }
    excelTitle(cell, excel('ruled'))
    expect(cell.font).toMatchObject({
      bold: true,
      size: 13,
      color: { argb: excelColour(coloursLook({ colours }).colours.heading) },
    })
  })
})
