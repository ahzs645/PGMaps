import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { entryName, findEntries, guidePlace, type GuidePacket } from './guide'
import type { Campus } from './campus'

const guide: GuidePacket = JSON.parse(readFileSync(new URL('./guide.json', import.meta.url), 'utf8'))
const { directory, site } = guide

describe('UNBC schematic guide', () => {
  it('uses the same building names and distinct marker identities on the two sheets', () => {
    expect(site.entries.map((e) => e.code)).toEqual(['3', '4', '5', '6', '7', '8', '9', '10', '14'])
    expect(site.entries.map(entryName)).toEqual(directory.entries.filter((e) => e.kind === 'building').map(entryName))
    expect(directory.entries.filter((e) => e.kind === 'place').map((e) => e.code)).toEqual(
      Array.from({ length: 33 }, (_, i) => String(i + 1)),
    )
    expect(
      directory.entries
        .filter((e) => e.kind === 'theatre')
        .map((e) => e.code)
        .join(''),
    ).toBe('ABCDEFGHI')
    expect(new Set(directory.entries.map((e) => e.id)).size).toBe(51)
  })
  it('searches service names, padded room numbers and ambiguous numeric keys', () => {
    const search = (q: string) => findEntries(directory.entries, q).map((e) => e.id)
    expect(search('Bookstore')).toEqual(['p6'])
    expect(search('07-238')).toEqual(['pB'])
    expect(search('6')).toEqual(['b6', 'p6'])
    expect(search('B')).toEqual(['pB'])
    expect(search('office indigenous')).toEqual(['p30'])
  })
  it('asks the visitor only for reviewed room and floor pairs without guessing other services', () => {
    const calls: string[] = []
    const provider: Campus['directory'] = {
      count: 0,
      get: () => undefined,
      search: () => [],
      pick: (id, floor) => {
        calls.push(id + '/' + floor)
        return undefined
      },
    }
    for (const e of directory.entries) expect(guidePlace(e, provider)).toBeUndefined()
    expect(calls).toEqual([
      '03-1079/2',
      '07-240/1',
      '07-204/1',
      '06-213/2',
      '07-238/1',
      '07-212/1',
      '07-150/1',
      '07-152/1',
      '07-158/1',
      '09-200/1',
      '08-164/1',
      '08-166/1',
    ])
  })
})
