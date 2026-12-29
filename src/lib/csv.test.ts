import { describe, expect, it } from 'vitest'
import { csvPlain, csvValue } from './csv'
import { parseCsvRows } from './parseCsv'

const names = ['Spur 12', 'a,"b"', 'two\nlines', 'one\rreturn', '', '-12.5']

describe('csvPlain', () => {
  it('quotes only where it has to', () => {
    expect(names.map(csvPlain)).toEqual(['Spur 12', '"a,""b"""', '"two\nlines"', '"one\rreturn"', '', '-12.5'])
    expect([null, undefined, -1, true].map(csvPlain)).toEqual(['', '', '-1', 'true'])
  })
})

describe('csvValue', () => {
  it('quotes text and leaves numbers bare', () => {
    expect(['Spur 12', -12.5, NaN, null, undefined].map(csvValue)).toEqual(['"Spur 12"', '-12.5', '', '', ''])
  })
})

describe('both', () => {
  it('put text a spreadsheet would run behind an apostrophe', () => {
    for (const formula of ['=SUM(1,2)', ' +cmd', '@x', '\t=1'])
      for (const cell of [csvPlain, csvValue])
        expect(parseCsvRows(`${cell(formula)},x`)[0][0].trimStart()).toMatch(/^'/)
  })

  it('read back as written', () => {
    for (const cell of [csvPlain, csvValue])
      expect(parseCsvRows(['x', ...names.slice(0, 3)].map(cell).join(','))[0]).toEqual(['x', ...names.slice(0, 3)])
  })
})
