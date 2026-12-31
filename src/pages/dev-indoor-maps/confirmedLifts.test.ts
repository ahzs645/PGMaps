import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import confirmed from './confirmed-lifts.json'
import { withoutConfirmed } from './confirmedLifts'
import placement from './floor-placement.json'

const files = unzipSync(new Uint8Array(readFileSync('scripts/indoor-maps/visitor.zip')))
const worker = strFromU8(files[Object.keys(files).find((name) => name.includes('route.worker'))!])

describe('lifts that have been checked', () => {
  it('are all that the packaged network calls uncertain', () => {
    const uncertain = [...worker.matchAll(/\{[^{}]*"name":"([^"]+)"[^{}]*"uncertain":true[^{}]*\}/g)].map((m) => m[1])
    expect([...new Set(uncertain)].sort()).toEqual([...confirmed].sort())
  })
  it('are left out of a trip’s warnings, as the packaged directions word them', () => {
    const floor = ' has a floor conflict in the source. Verify the landing before travel.'
    const campus =
      'Access from the main campus depends on a lift with an unconfirmed landing. Check lift service and the landing before travel.'
    for (const text of [floor, campus]) expect(worker).toContain(text)
    const other = ['Lift Elsewhere' + floor, 'Cross a 20 mm raised threshold.']
    expect(withoutConfirmed([...confirmed.map((name) => name + floor), campus, ...other])).toEqual(other)
  })
  it('land at the same height on the map, and have the ordinary badge', () => {
    const lifts = (['1', '2', '3'] as const).flatMap((floor) => placement.main[floor].lifts)
    const shown = lifts.filter(([name]) => confirmed.includes(String(name)))
    expect(shown).toHaveLength(6)
    for (const [name, , , , uncertain] of shown) expect(uncertain, String(name)).toBe(0)
  })
})
