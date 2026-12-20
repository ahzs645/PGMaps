import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { shownRead } from '@/lib/state/results'
import { settled, testRegistry } from '@/lib/state/testing'
import { catalogueSearchAtom, uavCatalogueAtom } from './catalogue'

const fixture = JSON.parse(
  readFileSync(new URL('../../../lib/lidar/stacCatalogue.fixture.json', import.meta.url), 'utf8'),
) as Record<'elevation' | 'pointcloud' | 'uav', unknown[]>

const disposers: (() => void)[] = []
afterEach(() => disposers.splice(0).forEach((d) => d()))

/** Answers each collection from the fixture and records what was asked. */
function catalogueFetch() {
  const asked: string[] = []
  const fetch = async (_url: string, init?: RequestInit) => {
    const collection = JSON.parse(String(init?.body)).collections[0] as string
    asked.push(collection)
    const features =
      collection === 'stac-elevation-bc'
        ? fixture.elevation
        : collection === 'stac-pointcloud-bc'
          ? fixture.pointcloud
          : fixture.uav
    return Response.json({ features, links: [] })
  }
  return { asked, fetch }
}

describe('LiDAR catalogue reads', () => {
  it('searches an area once per request, and a retry reads again', async () => {
    const { asked, fetch } = catalogueFetch()
    const registry = testRegistry({ fetch })
    disposers.push(() => registry.dispose())
    const request = { area: { bbox: [-122.8, 53.88, -122.7, 53.95] as [number, number, number, number] }, attempt: 0 }
    const found = shownRead(await settled(registry, catalogueSearchAtom(request)))
    expect(found.error).toBe('')
    expect(found.data?.acquisitions.map((a) => a.delivery)).toEqual(['093/093g/2024', '093/093g/2019', 'albers 2 m'])
    await settled(registry, catalogueSearchAtom({ ...request }))
    expect(asked).toHaveLength(2)
    await settled(registry, catalogueSearchAtom({ ...request, attempt: 1 }))
    expect(asked).toHaveLength(4)
  })

  it('prints why an area is refused', async () => {
    const registry = testRegistry({ fetch: catalogueFetch().fetch })
    disposers.push(() => registry.dispose())
    const wide = { area: { bbox: [-125, 53, -122, 55] as [number, number, number, number] }, attempt: 0 }
    expect(shownRead(await settled(registry, catalogueSearchAtom(wide))).error).toMatch(/^Zoom in/)
  })

  it('reads the UAV collection', async () => {
    const registry = testRegistry({ fetch: catalogueFetch().fetch })
    disposers.push(() => registry.dispose())
    const read = shownRead(await settled(registry, uavCatalogueAtom(0)))
    expect(read.data?.images.map((i) => i.kind).sort()).toEqual(['dsm', 'dtm', 'orthophoto'])
  })
})
