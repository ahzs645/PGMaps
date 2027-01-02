import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { all, readCatalogue, readNotes } from './model'
import { candidatesAt, readPack, layerData, compareEditions } from './layerModel'
import { unpack } from './local'
const atlas = readCatalogue(JSON.parse(readFileSync(new URL('./catalogue.json', import.meta.url), 'utf8')))
const feature = {
  type: 'Feature',
  geometry: {
    type: 'LineString',
    coordinates: [
      [-123, 54],
      [-122, 53],
    ],
  },
  properties: {
    sheet: 12,
    date: '2022-03-03',
    kind: 'road',
    id: '12-road-1',
    status: 'Candidate',
    labels: [],
    channel: 'RR-01',
    method: 'Test',
  },
}
const data = { type: 'FeatureCollection', version: 1, features: [feature] }
describe('Road radio review layers', () => {
  it('imports validated geometry with a known edition and respects filters', async () => {
    const pack = await unpack(new TextEncoder().encode(JSON.stringify(data)).buffer, atlas)
    const filtered = (channel: string) => layerData(atlas, undefined, pack, { ...all, channel }, [], [], 2)
    expect(candidatesAt([-123, 54], pack.features)).toHaveLength(1)
    expect(candidatesAt([-126, 54], pack.features)).toHaveLength(0)
    expect(filtered('RR-01').road).toHaveLength(1)
    expect(filtered('RR-02').road).toHaveLength(0)
    expect(filtered('').zone).toEqual([])
  })
  it('rejects duplicate IDs, unclosed areas, wrong sheet dates, invalid channels and implausible coordinates', () => {
    const open = (p: object = {}, g: object = {}) =>
      readPack(
        {
          ...data,
          features: [
            { ...feature, properties: { ...feature.properties, ...p }, geometry: { ...feature.geometry, ...g } },
          ],
        },
        atlas,
      )
    expect(() => readPack({ ...data, features: [feature, feature] }, atlas)).toThrow()
    expect(() => open({ date: '2017' })).toThrow()
    expect(() => open({ channel: 'LD-1' })).toThrow()
    expect(() => open({ labels: ['M02-001'] })).toThrow()
    expect(() =>
      open(
        {},
        {
          coordinates: [
            [0, 0],
            [-122, 53],
          ],
        },
      ),
    ).toThrow()
    expect(() =>
      open(
        { kind: 'zone', id: '12-zone-1' },
        {
          type: 'Polygon',
          coordinates: [
            [
              [-122, 50],
              [-122, 51],
              [-123, 50],
              [-123, 51],
            ],
          ],
        },
      ),
    ).toThrow()
  })
  it('compares district editions without replacing the planning bank', () => {
    expect(compareEditions(atlas.labels, 0).find((r) => r.id === 'M15-007')?.channel).toBe('RR-24')
    const then = compareEditions(atlas.labels, 1)
    const later = compareEditions(atlas.labels, 2)
    expect(later).toHaveLength(18)
    expect(later.filter((r, i) => r.channel !== then[i].channel)).toHaveLength(16)
    expect(atlas.records.get('M15-007')?.channel).toBe('RR-24')
    expect(later.find((r) => r.id === 'M15-007')?.channel).toBe('RR-18')
  })
  it('maps only located observations and keeps discrepancy, time and sign reference on export', () => {
    const note = {
      id: 'note-test',
      name: 'FSR',
      point: [-122, 54],
      district: 'DPG',
      date: '2025-01-02',
      time: '12:45',
      channel: 'RR-02',
      sign: 'other',
      finding: 'Different channel',
      fromKm: 0,
      toKm: 3,
      note: 'Checked',
    }
    const read = (n: object) => readNotes({ version: 1, notes: [{ ...note, ...n }] }, atlas)
    const result = layerData(
      atlas,
      undefined,
      undefined,
      all,
      [],
      [...read({}), ...read({ point: undefined, id: 'note-unplaced' })],
      2,
    )
    expect(result.sign).toHaveLength(1)
    expect(result.field[0]).toMatchObject(note)
    expect(() => read({ fromKm: 4 })).toThrow()
    expect(() => read({ photo: 'data:text/html,xyz' })).toThrow()
    expect(() => read({ time: '25:90' })).toThrow()
  })
})
