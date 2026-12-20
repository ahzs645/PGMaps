/**
 * A registry as big as gq's live one (281 symbols on 63 layers at the pinned commit; 211 the road
 * style library offers): the committed excerpt plus `count` plain polygon layers, so tests can
 * check what a library capped at 200 styles does with it without committing the whole file.
 */
export function withFillerLayers(registryText: string, count: number): string {
  const registry = JSON.parse(registryText) as { layers: Record<string, unknown> }
  for (let i = 0; i < count; i++)
    registry.layers[`filler_${String(i).padStart(3, '0')}`] = {
      type: 'polygon',
      source_layer: `whse_test.filler_${i}`,
      fill: { color: '#dcecf4', opacity: 0.7 },
      stroke: { color: '#1f78b4', width: 0.2 },
    }
  return JSON.stringify(registry)
}
