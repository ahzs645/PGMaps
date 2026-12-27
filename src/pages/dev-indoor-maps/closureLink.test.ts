import { describe, expect, it } from 'vitest'
import { closureParam, readClosures, withClosures } from './closureLink'
import { shippedRules } from './shippedRules'

const read = (query: string) => readClosures(new URLSearchParams(query))

describe('closures in a link', () => {
  it('come back as they were written', () => {
    const closed = [{ lift: 'Lift 05 Library East' }, { stairs: '07-1' }]
    const query = new URLSearchParams(closed.map((at) => ['out', closureParam(at)]))
    expect(readClosures(query)).toEqual(closed)
  })
  it('leaves out what is not a lift or a stair, and any said twice', () => {
    expect(read('out=lift:Lift+04&out=lift:Lift+04&out=door:03-1&out=lift:&out=%3Cb%3E')).toEqual([{ lift: 'Lift 04' }])
  })
  it('stops at a dozen', () => {
    expect(read(Array.from({ length: 40 }, (_, i) => 'out=lift:Lift+' + i).join('&'))).toHaveLength(12)
  })
  it('changes no rule without any', () => {
    expect(withClosures(shippedRules, undefined)).toBe(shippedRules)
    expect(withClosures(shippedRules, [{ lift: 'Lift 04' }]).outages).toHaveLength(shippedRules.outages.length + 1)
  })
})
