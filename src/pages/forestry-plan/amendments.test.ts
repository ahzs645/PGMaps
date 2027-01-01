import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseFspText } from '@/lib/legal/fspText'
import { amendmentTimeline, effectOf } from './amendments'

const plan = (id: number) =>
  parseFspText(
    JSON.parse(
      readFileSync(new URL(`../../../packages/legal-rules/catalogue/fsp/bc.fsp.${id}.json`, import.meta.url), 'utf8'),
    ),
  )
const numbers = (id: number, current?: string) =>
  amendmentTimeline(plan(id), current).entries.map((e) => e.map((r) => r.amendment))

describe('amendmentTimeline', () => {
  it('lists the newest first by when each took effect, not by number', () => {
    expect(numbers(24, '27')).toEqual([[27], [26], [25]])
    // Amendment 8 of FSP 109 started before 7, and 4 has no date.
    expect(numbers(109)).toEqual([[13], [12], [11], [10], [9, 7, 8], [6], [4]])
  })

  it('keeps a run with dates only together, and the one in force on its own', () => {
    expect(numbers(11, '61').map((e) => e.length)).toEqual([1, 1, 16, 1])
    expect(numbers(11)[0]).toEqual([15])
    expect(numbers(1000)[0]).toEqual([3])
  })

  it('gives when each took effect and when the term ends', () => {
    const text = plan(24)
    expect(text.revisions.map(effectOf)).toEqual(['2023-02-03', '2025-02-24', '2025-04-28'])
    expect(amendmentTimeline(text).ends?.value).toBe('2028-02-02')
    expect(amendmentTimeline(plan(828)).ends).toBeUndefined()
  })

  it('refuses a change that rests on no page of a published plan', () => {
    const text = plan(24)
    text.revisions[1].changes![0].page = 900
    expect(() => parseFspText(text)).toThrow('page of a catalogued PDF')
  })
})
