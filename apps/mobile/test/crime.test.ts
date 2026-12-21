import { expect, it } from 'vitest'
import { crimeWeight, readCrimeHistory } from '@/maps/pgdata/crimeData'
import { readDataset } from '../src/maps/datasets'
function report(id: number) {
  return { geometry: { coordinates: [-122, 53] }, properties: { OBJECTID: id, Date: Date.UTC(2024, 0, id) } }
}
it('paginates on stable offsets, reporting missing, duplicated and invalid rows as partial', async () => {
  const offsets: number[] = []
  const result = await readCrimeHistory(async <T>(url: string) => {
    const params = new URL(url).searchParams
    if (params.get('returnCountOnly')) return { count: 4002 } as T
    const n = Number(params.get('resultOffset'))
    offsets.push(n)
    if (n === 2000) throw Error('Lost connection')
    return { features: n ? [report(3), report(1), { properties: {} }] : [report(1)] } as T
  }, new AbortController().signal)
  expect(offsets.sort()).toEqual([0, 2000, 4000])
  expect(result.incidents.map((i) => i.id)).toEqual([3, 1])
  expect(result.partial).toBe(true)
  expect(result.coverage).toContain('2024-01-01 – 2024-01-03')
  expect(crimeWeight(10000)).toBeCloseTo(0.36)
})
it('refuses empty responses when the source had reports', async () => {
  await expect(
    readCrimeHistory(async <T>() => ({ count: 1, features: [] }) as T, new AbortController().signal),
  ).rejects.toThrow(/Unable/)
})
it.skipIf(process.env.PGMAPS_LIVE_MAPS !== '1')(
  'reads the entire published incident history in Field',
  async () => {
    const dataset = await readDataset('crime', AbortSignal.timeout(42000))
    console.log(dataset.note)
    expect(dataset.places.length).toBeGreaterThan(2000)
    expect(dataset.crime?.partial).toBe(false)
  },
  45000,
)
