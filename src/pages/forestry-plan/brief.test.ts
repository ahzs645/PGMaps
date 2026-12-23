import { describe, expect, it } from 'vitest'
import { brief } from './brief'
import type { Note } from './selection'

const say = (tool: Note['tool'], summary: string) => brief({ tool, summary })

describe('a check in short', () => {
  it('reads the records the tools save', () => {
    expect(say('road-design', 'Road project Wansa · active route Main · 620 m · screening only')).toEqual({
      line: 'Main · 620 m',
      cell: '620 m',
    })
    expect(say('standards-unit-builder', 'Productive 37.12 ha of 39.40 ha gross · permanent access 2.28 ha').cell).toBe(
      '37.1 ha',
    )
    expect(say('timber-volume', '12,036 m³ over 39.18 ha · Net merchantable volume.').line).toBe('12,036 m³')
    expect(say('thlb-impact', '26.31 ha known THLB (0.00 official, 26.31 proxy). 0.00 ha unknown.').cell).toBe(
      '26.3 ha',
    )
    expect(say('eca', 'Willow (DataBC) · 2037 ECA 11.2% → 11.7% · 12 ha in basin')).toEqual({
      line: '2037 ECA 11.2% → 11.7%',
      cell: '11.7%',
    })
    expect(
      say('visual-quality', '2031 · Tabor · Highway 16 at 40 m · 3.27% cumulative perspective alteration').cell,
    ).toBe('3.3%')
    expect(
      say('impact', 'Order · 2041 without → with block · 9 → 8 patches · 309.24 → 348.77 ha young forest.'),
    ).toEqual({
      line: '309.24 → 348.77 ha young forest',
      cell: '+39.5 ha',
    })
  })
  it('reads the ones worked out here, by the most cleared of several basins', () => {
    expect(say('thlb-impact', 'About 26.3 of 39.4 ha likely harvestable · 39.4 ha of managed forest').line).toBe(
      'About 26.3 of 39.4 ha',
    )
    const basins = 'A: 8.1% ECA in 2031, 8.0% without this block · B: 12.4% ECA in 2031, 11.0% without this block'
    expect(say('eca', basins)).toEqual({ line: '2031 ECA 12.4%, the highest of 2 basins', cell: '12.4%' })
    // The one over its limit, though the other is more cleared.
    const limits =
      '7: 20.0% ECA in 2031 (limit 19%), 19.0% without this block · 8: 24.0% ECA in 2031 (limit 25%), 23.0% without this block'
    expect(say('eca', limits)).toEqual({
      line: '2031 ECA 20.0% of a 19% limit, the closest to its limit of 2 basins',
      cell: '20.0% of 19%',
    })
    expect(say('fuel-types', 'C-3 24.8 ha, C-7 8.48 ha · growing season')).toEqual({
      line: 'C-3 24.8 ha and 1 other type',
      cell: 'C-3',
    })
    expect(say('fuel-types', 'C-3 26.5 ha · growing season').line).toBe('C-3 26.5 ha')
    expect(say('visual-quality', 'Seen from 2 of 5 provincial viewpoints within 10 km · Tabor').cell).toBe('2 of 5')
  })
  it('says what a figure leaves out', () => {
    expect(say('thlb-impact', '0.00 ha known THLB (0.00 official, 0.00 proxy). 38.90 ha unknown.')).toEqual({
      line: 'THLB: 38.9 ha not known',
      cell: 'Not known',
    })
    expect(say('timber-volume', '3,100 m³ over 10.20 ha · Net. 28.00 ha missing, 0.00 ha excluded.')).toEqual({
      line: '3,100 m³, with 28 ha not in it',
      cell: 'at least 3,100 m³',
    })
    expect(say('fuel-types', 'No inventory stands on this block').cell).toBe('Not known')
    expect(say('fuel-types', 'not typed 12.0 ha, C-3 8.00 ha · growing season').cell).toBe('Not typed')
  })
  it('gives the first part of a record it does not know', () => {
    expect(say('eca', 'Reduced cut · 2026')).toEqual({ line: 'Reduced cut', cell: 'Done' })
  })
})
