import { describe, expect, it } from 'vitest'

import { isArcgisQueryUrl, readQueryInParts, splitIds } from './arcgisQueryParts'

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
