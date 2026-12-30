import { describe, expect, it } from 'vitest'
import { draftToPack, joinPages, linesOf, readLogPage, rowsOf, rowsProblem, type Word } from './scanned'

/** Words at their column in the text, one line each. */
const page = (lines: string[], sure?: number): Word[] =>
  lines.flatMap((line, row) =>
    [...line.matchAll(/\S+/g)].map((match) => ({
      text: match[0],
      left: match.index * 10,
      right: (match.index + match[0].length) * 10,
      top: row * 20,
      bottom: row * 20 + 12,
      sure,
    })),
  )

const LOG = page([
  'Diamond Drill Log        Hole Number: AB-07',
  'From (metres)   To   Rock                          From    To     Sample  Width',
  '   0.00     4.00 Casing                            4.00    5.50   S0001   1.50',
  '   4.00    16.60 Argillite with                    5.50    7.00   S0002   1.50',
  'siltstone                                          7.00    8.50   S0003   1.50',
  '   7.70     7.90 Lost core                         8.50   10.00   S0004   1.50',
  '  16.60    40.80 Greywacke',
])

describe('a typed log page', () => {
  it('reads the rock column, not the samples beside it', () => {
    expect(rowsOf(LOG)).toEqual([
      { from: 0, to: 4, text: 'Casing', doubt: '' },
      { from: 4, to: 16.6, text: 'Argillite with', doubt: '' },
      { from: 16.6, to: 40.8, text: 'Greywacke', doubt: '' },
    ])
  })
  it('finds the name and units', () => {
    expect(readLogPage(LOG)).toMatchObject({ hole: 'AB-07', units: 'm' })
    expect(readLogPage(page(['Depth in feet', '0 10 Clay'])).units).toBe('ft')
    expect(readLogPage(page(['feet and metres'])).units).toBeNull()
  })
  it('reads nothing where only samples are listed', () => {
    expect(rowsOf(page(['1.00 2.00 S0001 1.00', '2.00 3.00 S0002 1.00', '3.00 4.00 S0003 1.00']))).toEqual([])
    expect(rowsOf([])).toEqual([])
  })
  it('takes a dash between depths', () => {
    expect(rowsOf(page(['0 - 12 Gravel', '12 to 20 Till']))).toMatchObject([
      { from: 0, to: 12 },
      { from: 12, to: 20 },
    ])
  })
  it('says what to check', () => {
    const rows = rowsOf(page(['0 1O Gravel', '12 20 Till', '18 25 Shale']))
    expect(rows.map(({ doubt }) => doubt)).toEqual(['depths hard to read', 'nothing from 10', 'overlaps the row above'])
    expect(rowsOf(page(['0 10 Gravel'], 0.4))[0].doubt).toBe('depths hard to read')
  })
  it('keeps words on their line when some sit a little lower', () => {
    const words = page(['0 10 Gravel'])
    words[1].top += 3
    words[1].bottom += 3
    expect(linesOf(words)).toHaveLength(1)
  })
})

describe('a hole from its pages', () => {
  it('counts a bed carried over once', () => {
    const row = { from: 0, to: 9, text: 'Till', doubt: '' }
    expect(joinPages([[row], [row, { ...row, from: 9, to: 12 }]])).toHaveLength(2)
  })
  it('refuses rows that are not a log', () => {
    expect(rowsProblem([])).toMatch('no rows')
    expect(rowsProblem([{ from: 5, to: 5, text: '' }])).toMatch('does not go down')
    expect(rowsProblem([{ from: NaN, to: 5, text: '' }])).toMatch('needs a depth')
    expect(
      rowsProblem([
        { from: 4, to: 9, text: '' },
        { from: 0, to: 5, text: '' },
      ]),
    ).toMatch('overlap at 4')
    expect(rowsProblem([{ from: 0, to: 5, text: '' }])).toBeNull()
  })
  it('turns feet into metres and a dip downward', () => {
    const hole = draftToPack({
      name: 'A',
      lon: -120,
      lat: 50,
      elevation: null,
      azimuth: 90,
      dip: 60,
      units: 'ft',
      rows: [
        { from: 10, to: 100, text: 'Granite' },
        { from: 0, to: 10, text: 'Gravel' },
      ],
    })
    expect(hole).toMatchObject({ dip: -60, depth: 30.48 })
    expect(hole.log).toMatchObject([
      { from: 0, to: 3.05, unit: 'Gravel', group: 0 },
      { from: 3.05, to: 30.48, unit: 'Granite', group: 4 },
    ])
  })
})
