import type { LayerSpecification, Map as MapLibre } from 'maplibre-gl'
import { expect, it, vi } from 'vitest'
import { applyMapScheme, weatherStyle } from './basemap'

/** The parts of a map that hold its layers' paint and its tile addresses. */
function mapOf(style: ReturnType<typeof weatherStyle>) {
  const layers = new Map<string, LayerSpecification>(style.layers.map((layer) => [layer.id, structuredClone(layer)]))
  const tiles = new Map<string, string[]>()
  const setStyle = vi.fn()
  const map = {
    setStyle,
    getStyle: () => ({ ...style, layers: [...layers.values()] }),
    getLayer: (id: string) => layers.get(id),
    getPaintProperty: (id: string, key: string) => (layers.get(id)?.paint as Record<string, unknown>)?.[key],
    setPaintProperty: (id: string, key: string, value: unknown) =>
      Object.assign(layers.get(id)!, { paint: { ...layers.get(id)!.paint, [key]: value } }),
    getSource: (id: string) => ({ setTiles: (next: string[]) => tiles.set(id, next) }),
  }
  return { map: map as unknown as MapLibre, layers, tiles, setStyle }
}

it('repaints a dark map as a light one without replacing its style', () => {
  const { map, layers, tiles, setStyle } = mapOf(weatherStyle(false))
  const before = layers.get('studio-lakes')!
  applyMapScheme(map, true)
  const light = weatherStyle(true)
  for (const layer of light.layers) expect(layers.get(layer.id)).toEqual(layer)
  expect(layers.get('studio-lakes')).toBe(before)
  expect(tiles.get('studio-streets')![0]).toContain('World_Light_Gray_Base')
  expect(tiles.get('studio-local-labels')![0]).toContain('World_Light_Gray_Reference')
  expect(setStyle).not.toHaveBeenCalled()
  applyMapScheme(map, false)
  for (const layer of weatherStyle(false).layers) expect(layers.get(layer.id)).toEqual(layer)
})
