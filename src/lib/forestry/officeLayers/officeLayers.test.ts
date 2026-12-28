import { describe, expect, it } from 'vitest'
import type { Fetch } from '../wfsReads'
import { cleanAddress, layerList, MOST_LAYERS, parseLayers, parseList, type OfficeLayer } from './model'
import { findLayers, MOST_RECORDS, readOffice, ServerFailure } from './server'

const layer: OfficeLayer = {
  id: 'a',
  name: 'Sites',
  kind: 'arcgis',
  url: 'https://maps.example.ca/arcgis/rest/services/Sites/FeatureServer/0',
  use: 'out',
}
/** A server that answers from the address asked, and keeps every address it was asked. */
function server(answer: (url: URL) => unknown, status = 200) {
  const asked: URL[] = []
  const fetch: Fetch = async (address) => {
    const url = new URL(address)
    asked.push(url)
    const body = answer(url)
    return {
      ok: status < 400,
      status,
      json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
      text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
    } as Awaited<ReturnType<Fetch>>
  }
  return { fetch, asked }
}
const point = (x: number) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [x, 54] }, properties: {} })

describe('an office layer’s address', () => {
  it('is kept whole, over https, with no key, name or password in it', () => {
    expect(cleanAddress(' maps.example.ca/x/FeatureServer/0#top ').href).toBe(
      'https://maps.example.ca/x/FeatureServer/0',
    )
    expect(cleanAddress('http://localhost:8080/a.geojson').protocol).toBe('http:')
    expect(() => cleanAddress('http://maps.example.ca/x')).toThrow(/https/)
    expect(() => cleanAddress('https://me:secret@maps.example.ca/x')).toThrow(/user name and password/)
    expect(() => cleanAddress('https://maps.example.ca/x?token=abc')).toThrow(/key box/)
    expect(() => cleanAddress('javascript:alert(1)')).toThrow()
  })

  it('reads back only what it can use, once each, up to the most the map has room for', () => {
    expect(
      parseLayers([layer, { ...layer, name: 'Again' }, { ...layer, id: 'b', url: 'http://plain.example' }]),
    ).toEqual([{ ...layer, name: 'Again' }])
    expect(parseLayers(Array.from({ length: 20 }, (_, i) => ({ ...layer, id: `l${i}` })))).toHaveLength(MOST_LAYERS)
    expect(parseLayers('nonsense')).toEqual([])
  })

  it('goes out in a list with no ids, and comes back the same from a relative address', () => {
    const { id, ...rest } = layer
    expect(id).toBeTruthy()
    expect(parseList(JSON.parse(layerList([layer])), 'https://office.example/list.json')).toEqual([rest])
    const list = { format: 'pgmaps-office-layers/v1', layers: [{ name: 'Local', kind: 'file', url: 'sites.geojson' }] }
    expect(parseList(list, 'https://office.example/maps/list.json')?.[0]).toMatchObject({
      url: 'https://office.example/maps/sites.geojson',
      use: 'reference',
    })
    expect(parseList({ layers: [] }, 'https://office.example/')).toBeNull()
  })
})

describe('finding the layers at an address', () => {
  it('lists an ArcGIS service’s layers without its groups, sending a key only to the server', async () => {
    const { fetch, asked } = server(() => ({
      layers: [
        { id: 0, name: 'All', type: 'Group Layer', subLayerIds: [1] },
        { id: 1, name: 'Sites', type: 'Feature Layer', subLayerIds: null },
      ],
    }))
    const found = await findLayers('https://maps.example.ca/arcgis/rest/services/S/FeatureServer', { fetch, key: 'k' })
    expect(found).toEqual([
      { name: 'Sites', kind: 'arcgis', url: 'https://maps.example.ca/arcgis/rest/services/S/FeatureServer/1' },
    ])
    expect(asked[0].searchParams.get('token')).toBe('k')
  })

  it('says when a key is wanted, whether by status or inside an answer', async () => {
    for (const { fetch } of [
      server(() => ({}), 403),
      server(() => ({ error: { code: 499, message: 'Token Required' } })),
    ])
      await expect(findLayers(layer.url, { fetch })).rejects.toMatchObject({ needsKey: true })
  })

  it('reads a WFS’s names and titles', async () => {
    const { fetch } = server(
      () =>
        '<w:WFS_Capabilities><FeatureTypeList><FeatureType><Name>gis:sites</Name><Title>Sites &amp; trails</Title></FeatureType></FeatureTypeList></w:WFS_Capabilities>',
    )
    expect(await findLayers('https://geo.example.ca/wfs', { fetch })).toEqual([
      { name: 'Sites & trails', kind: 'wfs', url: 'https://geo.example.ca/wfs', typeName: 'gis:sites' },
    ])
  })

  it('explains an unreachable server, a web page and a folder of services', async () => {
    const down: Fetch = () => Promise.reject(new TypeError('Failed to fetch'))
    await expect(findLayers(layer.url, { fetch: down })).rejects.toThrow(/office network/)
    const page = server(() => '<html></html>')
    await expect(findLayers('https://office.example/a.geojson', { fetch: page.fetch })).rejects.toThrow(ServerFailure)
    await expect(findLayers('https://x.example/arcgis/rest/services', { fetch: page.fetch })).rejects.toThrow(
      /whole server/,
    )
  })
})

describe('reading an office layer round an area', () => {
  it('reads every page and asks for shapes in the box, not for the records’ own fields', async () => {
    const { fetch, asked } = server((url) => {
      const from = Number(url.searchParams.get('resultOffset'))
      return {
        type: 'FeatureCollection',
        features: Array.from({ length: from ? 1 : 1000 }, () => point(-122)),
        properties: { exceededTransferLimit: !from },
      }
    })
    const read = await readOffice(layer, [-123, 53, -122, 54], { fetch })
    expect(read.features).toHaveLength(1001)
    expect(read.part).toBe(false)
    expect(asked[0].searchParams.get('geometry')).toBe('-123.00000,53.00000,-122.00000,54.00000')
    expect(asked[0].searchParams.get('outFields')).not.toBe('*')
  })

  it('stops at the most it reads and says it is part', async () => {
    const { fetch } = server(() => ({
      type: 'FeatureCollection',
      features: Array.from({ length: 1000 }, () => point(-122)),
      properties: { exceededTransferLimit: true },
    }))
    const read = await readOffice(layer, [-123, 53, -122, 54], { fetch })
    expect(read).toMatchObject({ part: true })
    expect(read.features).toHaveLength(MOST_RECORDS)
  })

  it('keeps only a file’s shapes that reach the box', async () => {
    const { fetch } = server(() => ({ type: 'FeatureCollection', features: [point(-122.5), point(-110)] }))
    const url = 'https://office.example/sites.geojson'
    const read = await readOffice({ kind: 'file', url }, [-123, 53, -122, 55], { fetch })
    expect(read.features).toHaveLength(1)
  })
})
