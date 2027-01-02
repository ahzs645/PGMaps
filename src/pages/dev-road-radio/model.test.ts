import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  all,
  asRow,
  channelMatches,
  matches,
  mergeNotes,
  pointSource,
  printedLabel,
  printedMismatch,
  readCatalogue,
  readNotes,
} from './model'

const data = JSON.parse(readFileSync(new URL('./catalogue.json', import.meta.url), 'utf8'))
const atlas = readCatalogue(data)
const search = (q: string) => atlas.entries.filter(matches(atlas, { ...all, q }))
describe('Road radio source index', () => {
  it('keeps the checked release complete, including sheets without coordinates', () => {
    expect([
      atlas.districts.size,
      atlas.sheets.size,
      atlas.channels.size,
      atlas.entries.length,
      atlas.labels.length,
    ]).toEqual([23, 27, 49, 607, 1251])
    expect(atlas.data.channels.filter((c) => c.exclusion)).toHaveLength(19)
    expect(new Set(atlas.labels.map((r) => r.sheet?.id)).size).toBe(25)
    expect(atlas.entries.filter((r) => r.alternate)).toHaveLength(19)
    expect(atlas.entries.filter((r) => r.printed)).toHaveLength(183)
    expect(
      atlas.entries
        .filter((r) => printedMismatch(atlas, r))
        .map((r) => r.name)
        .sort(),
    ).toEqual(['Pike', 'Red Creek', 'Shinish', 'Wolfe Belgie'])
    expect(atlas.entries.filter((r) => r.status === 'Conflict')).toHaveLength(26)
    expect(atlas.entries.filter((r) => r.status === 'Proposed')).toHaveLength(23)
    expect([atlas.data.codes.length, atlas.data.roads.length, atlas.data.signs.length]).toEqual([17, 114, 14])
    expect(pointSource(atlas.entries).features).toHaveLength(0)
    expect(pointSource(atlas.labels).features).toHaveLength(1251)
  })
  it('preserves conflicting versions and the Kluskus split, without inferring a position', () => {
    expect(
      search('Kluskus')
        .map((r) => r.channel)
        .sort(),
    ).toEqual(['RR-14', 'RR-21', 'RR-24'])
    const branch = search('Kluskus 500')[0]
    expect(branch).toMatchObject({ status: 'Conflict', channel: 'RR-24', alternate: 'RR-18' })
    expect(branch.sheet?.alternate).toMatch(/^https:/)
    const match = printedLabel(atlas.labels, branch)!
    expect(match.id).toBe('M15-007')
    expect(printedLabel([match, { ...match, id: 'additional' }], branch)).toBeUndefined()
    expect(branch.point).toBeUndefined()
    expect(search('150.710')).toContain(branch)
    expect(search('Pike').find((r) => r.name === 'Pike')).toMatchObject({ channel: 'RR-01', printed: '151.08' })
    expect(atlas.channels.get('RR-01')?.mhz).toBe('150.080')
  })
  it('searches exact channel numbers, regions and federal frequencies separately from historic codes', () => {
    expect(atlas.data.channels.filter((c) => channelMatches(c, 'rr 1')).map((c) => c.code)).toEqual(['RR-01'])
    expect(search('RR-1')).toEqual(search('rr01'))
    expect(search('RR-1').every((r) => [r.channel, r.alternate].includes('RR-01'))).toBe(true)
    expect(search('Weldwood 1')).toEqual([])
    expect(atlas.labels.filter(matches(atlas, { ...all, district: 'DPG' }))).toHaveLength(182)
    expect(search('Hayden FSR')[0].channel).toBe('RR-12')
  })
  it('rejects broken joins and unknown versions', () => {
    for (const change of [{ channels: [] }, { version: 2 }, { sheets: [...data.sheets, data.sheets[0]] }]) {
      expect(() => readCatalogue({ ...data, ...change })).toThrow()
    }
  })
  it('requires review for a changed frequency or edition and keeps site channels off the road map', () => {
    for (const change of [{ printed: '155.000' }, { channel: 'LD-01' }, { alternate: 'RR-01' }]) {
      expect(() => readCatalogue({ ...data, entries: [{ ...data.entries[0], ...change }] })).toThrow()
    }
  })
})
describe('Personal notebooks', () => {
  const example = {
    id: 'note-123',
    channel: 'RR-01',
    date: '2026-12-31',
    name: 'Example road',
    district: 'DPG',
    note: 'Sign at km 5',
  }
  const open = (note: unknown) => readNotes({ version: 1, notes: [note] }, atlas)
  it('allows notes with or without coordinates and refuses to merge conflicting copies', () => {
    const notes = open(example)
    expect(asRow(notes[0]).status).toBe('Personal note')
    expect(mergeNotes(notes, notes)).toEqual(notes)
    expect(() => mergeNotes(notes, open({ ...example, name: 'Other road' }))).toThrow()
    expect(pointSource(notes.map(asRow)).features).toHaveLength(0)
    expect(pointSource(open({ ...example, point: [-122.7, 53.9] }).map(asRow)).features).toHaveLength(1)
  })
  it('rejects malformed files and cannot promote a personal note to a published record', () => {
    for (const patch of [
      { channel: 'LD-1' },
      { channel: 'RR-36' },
      { district: 'XXX' },
      { date: '2026-02-29' },
      { point: [51, -120] },
      { status: 'Planning only' },
    ])
      expect(() => open({ ...example, ...patch })).toThrow()
  })
})
