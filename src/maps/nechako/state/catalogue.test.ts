import { AsyncResult } from 'effect/reactivity'
import { describe, expect, it } from 'vitest'
import { settled, settledValue, testRegistry } from '@/lib/state/testing'
import type { PortalSource } from '../data/portalTypes'
import { SNAPSHOT_SERVICES, snapshotFileAtom, snapshotLayersAtom } from './catalogue'
import { nechakoReadsAtom, type NechakoReads } from './workspace'

const source = (name: string): PortalSource => ({ name, type: 'WMS', resource: `https://${name}.test/wms` })

function readsOf(files: Record<string, unknown>, capabilities: NechakoReads['capabilities']) {
  const asked: string[] = []
  const reads: NechakoReads = {
    showcaseBase: '/data/nechako-showcase/',
    json: async (path) => {
      asked.push(path)
      if (!(path in files)) throw Error(`Failed to fetch ${path}: 404`)
      return files[path]
    },
    boundary: () => Promise.reject(Error('no boundary in this test')),
    capabilities,
  }
  return { reads, asked }
}

describe('the bundled snapshot', () => {
  it('reads a file once a visit for every panel, and keeps it when the panels go', async () => {
    const { reads, asked } = readsOf({ '/data/nechako-showcase/manifest.json': { counts: {} } }, async () => {
      throw Error('unused')
    })
    const registry = testRegistry({ initialValues: [[nechakoReadsAtom, reads]] })
    const showcase = registry.mount(snapshotFileAtom('manifest.json'))
    const inventory = registry.mount(snapshotFileAtom('manifest.json'))
    expect(await settledValue(registry, snapshotFileAtom('manifest.json'))).toEqual({ counts: {} })
    showcase()
    inventory()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(await settledValue(registry, snapshotFileAtom('manifest.json'))).toEqual({ counts: {} })
    expect(asked).toEqual(['/data/nechako-showcase/manifest.json'])
  })

  it('reads a failed file again on retry', async () => {
    const files: Record<string, unknown> = {}
    const { reads, asked } = readsOf(files, async () => {
      throw Error('unused')
    })
    const registry = testRegistry({ initialValues: [[nechakoReadsAtom, reads]] })
    const index = snapshotFileAtom('public-projects/index.json')
    expect(AsyncResult.isFailure(await settled(registry, index))).toBe(true)
    files['/data/nechako-showcase/public-projects/index.json'] = { projects: [] }
    registry.refresh(index)
    expect(await settledValue(registry, index)).toEqual({ projects: [] })
    expect(asked).toHaveLength(2)
  })

  it("gives every service's layers it could read and names each one it could not", async () => {
    const services = [{ source: source('alpha') }, { source: source('beta') }, { source: source('gamma') }]
    const { reads } = readsOf({ [`/data/nechako-showcase/${SNAPSHOT_SERVICES}`]: services }, async (asked) => {
      if (asked.name === 'beta') throw Error('Failed to fetch beta.xml: 404')
      return { layers: [], featureInfoFormats: [], mapFormats: [asked.name] }
    })
    const registry = testRegistry({ initialValues: [[nechakoReadsAtom, reads]] })
    const layers = await settledValue(registry, snapshotLayersAtom)
    expect(layers.services.map((service) => service.capabilities.mapFormats[0])).toEqual(['alpha', 'gamma'])
    expect(layers.failures).toEqual(['beta: Error: Failed to fetch beta.xml: 404'])
  })

  it('fails the layer catalogue only when services.json does', async () => {
    const { reads } = readsOf({}, async () => {
      throw Error('unused')
    })
    const registry = testRegistry({ initialValues: [[nechakoReadsAtom, reads]] })
    expect(AsyncResult.isFailure(await settled(registry, snapshotLayersAtom))).toBe(true)
  })
})
