import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { indexWeights, scoredAreas } from '@/lib/cityAccess/indexWeights'
import { AREA_SCORE_USES, areaScoreHref, readAreaScores, type AreaScores } from './areaScores'
import type { AreaMeasureFile } from './areaMeasures'

const scores: AreaScores = {
  title: 'Far from care & snow',
  level: 'da',
  scores: [0, 37.4, 100, null],
  low: true,
  lab: 'src=census&level=da&w=0,1',
}
const counts = { da: 4, db: 9 }
const paramsOf = (href: string) => new URLSearchParams(href.split('?')[1])

describe('an index in another page’s link', () => {
  const href = areaScoreHref(AREA_SCORE_USES[0], scores)

  it('comes back as it was, to the nearest half point', () => {
    expect(href).toMatch(/^\/dev\/access\?view=build&index=da\./)
    const read = readAreaScores(paramsOf(href), counts)!
    expect(read).toMatchObject({ title: scores.title, level: 'da', low: true, lab: scores.lab })
    expect(read.scores[3]).toBeNull()
    expect(read.scores[1]).toBeCloseTo(37.4, 0)
    expect([read.scores[0], read.scores[2]]).toEqual([0, 100])
  })

  it('is nothing when it is missing, broken or for other areas', () => {
    expect(readAreaScores(new URLSearchParams(), counts)).toBeNull()
    expect(readAreaScores(new URLSearchParams({ index: 'ct.AAAA' }), counts)).toBeNull()
    expect(readAreaScores(new URLSearchParams({ index: 'da.A' }), counts)).toBeNull()
    expect(readAreaScores(paramsOf(href), { ...counts, da: 5 })).toBeNull()
  })

  it('is packed in the order the page reads it in', () => {
    const read = (path: string) => JSON.parse(readFileSync(`public${path}`, 'utf8')) as unknown
    const { levels } = read(AREA_SCORE_USES[0].areas) as AreaMeasureFile
    const { blocks } = read('/data/city-access/prince-george.json') as { blocks: { id: string[] } }
    const areas = scoredAreas(blocks)
    expect(levels.da!.codes).toEqual(areas.da)
    expect(levels.db!.codes).toEqual(areas.db)
  })
})

describe('how much people count by an index', () => {
  const blocks = { id: ['59530001001', '59530001002', '59530002001'], people: [10, 20, 30] }
  it('goes by their area’s score, or the other way round, and leaves out areas with none', () => {
    const by = { level: 'da', scores: [80, null] } as const
    expect(indexWeights(blocks, { ...by, scores: [80, null], low: false })).toEqual({
      weights: [0.8, 0.8, 0],
      without: 30,
    })
    expect(indexWeights(blocks, { ...by, scores: [80, null], low: true }).weights[0]).toBeCloseTo(0.2)
    expect(indexWeights(blocks, { level: 'db', scores: [0, 50, 100], low: false }).weights).toEqual([0, 0.5, 1])
  })
})
