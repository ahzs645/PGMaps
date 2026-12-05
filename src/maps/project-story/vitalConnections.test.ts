import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { normalizeProjectPackage } from '@/lib/projectPackages'

const variants = ['ferry', 'flood', 'pipelines', 'rail', 'roads', 'transmission']

describe('Vital Connections public-data previews', () => {
  it.each(variants)('normalizes %s, resolves scene layers and checks bundled source integrity', (variant) => {
    const slug = `vital-connections-${variant}`
    const data = JSON.parse(readFileSync(`public/data/projects/${slug}.json`, 'utf8'))
    const project = normalizeProjectPackage(data)
    expect(project?.slug).toBe(slug)
    expect(project?.status).toBe('Public-data preview')
    const workspace = project?.workspace
    if (workspace?.type !== 'story-map' || !project) throw Error('Expected a story map')
    expect(workspace.layers.length).toBeGreaterThan(0)
    for (const scene of project.scenes) {
      expect(scene.visibleLayerIds?.length).toBeGreaterThan(0)
      for (const id of scene.visibleLayerIds ?? []) expect(workspace.layers.some((layer) => layer.id === id)).toBe(true)
    }
    for (const layer of workspace.layers) {
      const source = layer.data
      if (!source) throw Error('A mapped layer has no source')
      if (!source.startsWith('/')) {
        expect(variant).toBe('flood')
        const url = new URL(source)
        expect(url.hostname).toBe('services1.arcgis.com')
        expect(url.searchParams.get('f')).toBe('geojson')
        expect(url.searchParams.get('outSR')).toBe('4326')
        continue
      }
      const collection = JSON.parse(readFileSync(`public${source}`, 'utf8'))
      expect(collection.type).toBe('FeatureCollection')
      expect(collection.features.length).toBeGreaterThan(0)
      const ids = new Set<string>()
      for (const feature of collection.features) {
        expect(feature.geometry.type).toMatch(/^(Point|(Multi)?LineString)$/)
        if (feature.geometry.type === 'Point') {
          expect(layer.geometry).toBe('point')
          expect(layer.fillOpacity).toBeGreaterThan(0)
        }
        const id = feature.properties.id
        expect(ids.has(id)).toBe(false)
        ids.add(id)
        const lines =
          feature.geometry.type === 'Point'
            ? [[feature.geometry.coordinates, feature.geometry.coordinates]]
            : feature.geometry.type === 'LineString'
              ? [feature.geometry.coordinates]
              : feature.geometry.coordinates
        for (const line of lines) {
          if (
            line.length < 2 ||
            !line.every(
              ([x, y]: number[]) =>
                Number.isFinite(x) && Number.isFinite(y) && x >= -140 && x <= -110 && y >= 47 && y <= 62,
            )
          )
            throw Error(`Invalid coordinates in ${source} feature ${id}`)
        }
      }
    }
  })

  it('represents the road surface categories as distinct line layers without dropping or duplicating any IDs', () => {
    const data = (suffix: string) =>
      JSON.parse(readFileSync(`public/data/projects/vital-connections-roads${suffix}.geojson`, 'utf8')).features as {
        properties: { id: string; surface: string }
      }[]
    const all = data('')
    const groups = ['Paved', 'Unpaved']
    const split = groups.flatMap((surface) => {
      const features = data(`-${surface.toLowerCase()}`)
      expect(features.length).toBeGreaterThan(0)
      expect(features.every((f) => f.properties.surface === surface)).toBe(true)
      return features
    })
    expect(split.map((f) => f.properties.id).sort()).toEqual(all.map((f) => f.properties.id).sort())
  })
})
