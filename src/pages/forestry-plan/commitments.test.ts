import { describe, expect, it } from 'vitest'
import plan24 from '../../../packages/legal-rules/catalogue/fsp/bc.fsp.24.json'
import { parseFspText } from '@/lib/legal/fspText'
import type { FspUnit } from '@/lib/legal/ground/fspUnits'
import type { GroundRead } from '@/lib/legal/ground/groundRecord'
import type { Answer } from './answers'
import { commitmentsOf } from './commitments'
import type { Topic, Verdict } from './rulings'

const text = parseFspText(plan24)
const units = [{ fspId: '24', fduId: '1', sharePercent: 100 }] as unknown as FspUnit[]
const answers = (given: Partial<Record<Topic, Verdict>>) =>
  Object.entries(given).map(([topic, verdict]) => ({ topic, verdict, words: '' })) as unknown as Answer[]
const ground = (status: string, features: unknown[] = []) =>
  ({ instruments: [{ instrument: 'omineca-ada-sra', status, features }] }) as unknown as GroundRead
const about = (heading: RegExp, given: Answer[], read?: GroundRead) =>
  commitmentsOf(text, '26', units, { answers: given, ground: read }).list.find((c) => heading.test(c.heading))!

describe('a stewardship plan’s commitments for one block', () => {
  it('applies the settlement reserve limit only where one is mapped', () => {
    const heading = /^Agriculture development areas/
    expect(about(heading, [], ground('read')).verdict).toBe('none')
    // A map that was not read is never taken as clear.
    expect(about(heading, [], ground('failed')).verdict).toBe('settle')
    expect(about(heading, []).verdict).toBe('settle')
    expect(about(heading, answers({ access: 'short' }), ground('read', [{}])).verdict).toBe('short')
    expect(about(heading, answers({ access: 'meets' }), ground('read', [{}])).verdict).toBe('meets')
  })

  it('leaves what is measured over a whole unit to the reader, whatever the block answers', () => {
    const all = answers({ size: 'meets', beside: 'meets', access: 'meets', wildlife: 'meets', oldGrowth: 'meets' })
    expect(about(/young forest patch/, all, ground('read'))).toMatchObject({
      verdict: 'settle',
      words: expect.stringContaining('whole reporting unit'),
    })
  })

  it('goes by the latest amendment held, and says which', () => {
    expect(commitmentsOf(text, '27', units, { answers: [] }).held).toBe(26)
    expect(commitmentsOf(text, '25', units, { answers: [] }).held).toBe(25)
    expect(commitmentsOf(text, undefined, units, { answers: [] }).list).toEqual([])
  })
})
