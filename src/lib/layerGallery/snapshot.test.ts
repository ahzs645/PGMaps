import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { galleryLayer, GALLERY_LAYERS } from './catalogue'
import { parseGalleryLayer } from './parse'
import { snapshotColor, snapshotLegend } from './snapshot'
import { readIdentify } from './wms'

const folder = 'vendor/bcdatamapper/datascrapers/bc/power/output/'
const source = (id: string) => JSON.parse(readFileSync('src/lib/layerGallery/sources/' + id + '.json', 'utf8'))

describe('BCDataMapper reference layers', () => {
  it('keeps the review, gallery, query choices and pinned files in sync', () => {
    const { sources } = JSON.parse(readFileSync(folder + 'sources.json', 'utf8')) as {
      sources: { use: string; layers: string[]; url: string; endpoint: string }[]
    }
    expect(sources).toHaveLength(48)
    for (const s of sources) {
      expect(s.url).toMatch(/^https:\/\//)
      expect(s.endpoint).toMatch(/^https:\/\//)
      if (s.use === 'Restricted') expect(s.layers).toEqual([])
    }
    const ids = sources.flatMap((s) => s.layers.map((l) => 'power-' + l)).sort()
    const layers = GALLERY_LAYERS.filter((l) => l.id.startsWith('power-'))
    expect(layers.map((l) => l.id).sort()).toEqual(ids)
    expect(layers).toHaveLength(18)
    for (const layer of layers) {
      const a = layer.access
      if (a.kind !== 'snapshot') throw Error(layer.id)
      const name = layer.id.slice('power-'.length)
      expect(a.path).toBe('/data/bc-power/' + name + '.geojson.gz')
      expect(a.styles[0].id).toBe('snapshot')
      if (a.live) expect(a.live).toBe(name)
      expect(snapshotLegend(a, layer.label).length).toBeGreaterThan(0)
    }
    expect(layers.filter((l) => l.access.kind === 'snapshot' && l.access.live)).toHaveLength(8)
  })
  it('rejects remote URLs, traversal, mismatched reads and private fields', () => {
    for (const patch of [
      { path: 'https://example.org/f.json' },
      { path: '/data/x/../poles.geojson.gz' },
      { live: 'pg-lights' },
      { identify: [{ field: 'CLIENT_NAME', label: 'Client' }] },
    ]) {
      const row = source('power-pg-poles')
      Object.assign(row.access, patch)
      expect(parseGalleryLayer(row).layer).toBeNull()
    }
  })
  it('preserves raw voltage on shared ways and leaves the provincial voltage field out', () => {
    const lines = galleryLayer('power-lines')!.access
    if (lines.kind !== 'snapshot') throw Error('Missing lines')
    expect(snapshotColor(lines)).toContain('230000')
    expect(snapshotLegend(lines, 'Lines').at(-1)?.label).toBe('Unknown voltage')
    const features = JSON.parse(gunzipSync(readFileSync(folder + 'lines.geojson.gz')).toString()).features
    const shared = features.find((f: { properties: { VOLTAGE?: string } }) => f.properties.VOLTAGE?.includes(';'))
    const [{ rows }] = readIdentify({ features: [shared] }, lines.identify)
    expect(rows).toContainEqual({ label: 'Voltage (V)', value: shared.properties.VOLTAGE })
    expect(rows.map((row) => row.label)).not.toContain('BAND')
    for (const id of ['transmission-lines', 'power-transmission']) {
      const access = galleryLayer(id)!.access
      if (access.kind !== 'wms' && access.kind !== 'snapshot') throw Error(id)
      expect(access.identify.map((f) => f.field)).not.toContain('VOLTAGE')
    }
  })
})
