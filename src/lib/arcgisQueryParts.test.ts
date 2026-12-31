import { describe, expect, it } from 'vitest'

import { isArcgisQueryUrl, readQueryInPages, readQueryInParts, splitIds } from './arcgisQueryParts'

const URL_ = 'https://maps.example.ca/arcgis/rest/services/x/MapServer/24/query?where=1%3D1&outFields=ID&f=geojson'

function feature(id: number) {
  return { type: 'Feature', properties: { ID: id }, geometry: { type: 'Point', coordinates: [id, 0] } }
}

/** A service holding `ids`, answering an id inventory and `objectIds` runs. */
function service(ids: number[], options: { cut?: boolean; drop?: boolean } = {}) {
  const asked: string[] = []
  const read = async (url: string) => {
    asked.push(url)
    const params = new URL(url).searchParams
    if (params.get('returnIdsOnly') === 'true') return { objectIdFieldName: 'OBJECTID', objectIds: ids }
    const run = (params.get('objectIds') ?? '').split(',').map(Number)
    return {
      type: 'FeatureCollection',
      features: run.slice(0, options.drop ? -1 : undefined).map(feature),
      ...(options.cut && { properties: { exceededTransferLimit: true } }),
    }
  }
  return { asked, read }
}

describe('isArcgisQueryUrl', () => {
  it('takes only an HTTPS layer query', () => {
    expect(isArcgisQueryUrl(URL_)).toBe(true)
    expect(isArcgisQueryUrl('https://x.ca/arcgis/rest/services/y/FeatureServer/0/query')).toBe(true)
    expect(isArcgisQueryUrl(URL_.replace('https:', 'http:'))).toBe(false)
    expect(isArcgisQueryUrl('https://x.ca/data/areas.geojson')).toBe(false)
    expect(isArcgisQueryUrl('/data/areas.geojson')).toBe(false)
  })
})

describe('splitIds', () => {
  it('splits in order into even runs, never an empty one', () => {
    expect(splitIds([1, 2, 3, 4, 5, 6, 7], 3)).toEqual([
      [1, 2],
      [3, 4],
      [5, 6, 7],
    ])
    expect(splitIds([1, 2], 6)).toEqual([[1], [2]])
  })
})

describe('readQueryInParts', () => {
  it('reads every record once, in parts that keep the query', async () => {
    const ids = Array.from({ length: 700 }, (_, i) => 700 - i)
    const { asked, read } = service(ids)
    const collection = await readQueryInParts(URL_, 6, read, new AbortController().signal)
    expect(collection.features.map((f) => f.properties?.ID).sort((a, b) => a - b)).toEqual([...ids].reverse())
    expect(asked).toHaveLength(7)
    const inventory = new URL(asked[0]!).searchParams
    expect(inventory.get('f')).toBe('json')
    for (const part of asked.slice(1)) {
      const params = new URL(part).searchParams
      expect(params.get('where')).toBe('1=1')
      expect(params.get('f')).toBe('geojson')
      expect(params.has('returnIdsOnly')).toBe(false)
    }
  })

  it('refuses a part cut short or a count that differs', async () => {
    const signal = new AbortController().signal
    await expect(readQueryInParts(URL_, 3, service([1, 2, 3], { cut: true }).read, signal)).rejects.toThrow(
      'cut the answer short',
    )
    await expect(readQueryInParts(URL_, 2, service([1, 2, 3, 4], { drop: true }).read, signal)).rejects.toThrow(
      'returned 2 of its 4 records',
    )
  })

  it('reads an empty layer as empty', async () => {
    const read = async () => ({ objectIdFieldName: 'OBJECTID', objectIds: null })
    expect(await readQueryInParts(URL_, 6, read, new AbortController().signal)).toEqual({
      type: 'FeatureCollection',
      features: [],
    })
  })
})

describe('reading a query by page', () => {
  const paged = (total: number, lose = 0) => {
    const asked: URLSearchParams[] = []
    const read = async (url: string) => {
      const params = new URL(url).searchParams
      asked.push(params)
      if (params.get('returnCountOnly')) return { count: total }
      const offset = Number(params.get('resultOffset') ?? 0)
      const size = Number(params.get('resultRecordCount') ?? 2000)
      const ids = Array.from({ length: Math.min(size, total - offset) - lose }, (_, i) => offset + i)
      // A full page always says more is to come; the count is what decides.
      return {
        type: 'FeatureCollection',
        features: ids.map(feature),
        properties: { exceededTransferLimit: offset + size < total },
      }
    }
    return { asked, read }
  }
  const signal = new AbortController().signal

  it('counts once, then reads every page in a fixed order', async () => {
    const { asked, read } = paged(5)
    const { features } = await readQueryInPages(URL_, read, signal, 2)
    expect(features.map((f) => f.properties!.ID)).toEqual([0, 1, 2, 3, 4])
    expect(asked).toHaveLength(4)
    expect(asked.slice(1).every((params) => params.get('orderByFields') === 'OBJECTID')).toBe(true)
  })

  it('asks for a single page plainly, for services that cannot page, and nothing when the count is zero', async () => {
    const one = paged(2)
    await readQueryInPages(URL_, one.read, signal, 2)
    expect(one.asked[1].has('resultOffset')).toBe(false)
    const none = paged(0)
    expect((await readQueryInPages(URL_, none.read, signal)).features).toEqual([])
    expect(none.asked).toHaveLength(1)
  })

  it('refuses an answer short of the count', async () => {
    await expect(readQueryInPages(URL_, paged(5, 1).read, signal, 2)).rejects.toThrow('of its 5 records')
  })
})
