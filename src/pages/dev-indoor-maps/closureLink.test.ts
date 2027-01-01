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
it('keeps a trip restriction when a matching notice is scheduled for a different date', () => {
  const at = { lift: 'Lift 04' }
  const planned = { id: 'repairs', name: 'Lift 04', at, from: '2027-04-01', to: '2027-04-10' }
  const rules = { ...shippedRules, outages: [planned] }
  const constrained = withClosures(rules, [{ ...at, local: true }, at])
  expect(constrained.outages).toHaveLength(2)
  expect(constrained.outages[1]).toMatchObject({ at, source: 'visitor' })
  expect(constrained.outages[1].at).toEqual(at)
  expect(rules.outages).toEqual([planned])
  expect(withClosures(rules, []).outages).toEqual([planned])
  expect(closureParam({ ...at })).toBe('lift:Lift 04')
})
