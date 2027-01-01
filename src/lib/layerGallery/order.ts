/**
 * Where gallery layers sit in a map's stack: together, directly under an anchor layer the tool names
 * (the road plan's first engineering layer, the visual quality plan's first label), in the gallery's
 * order with the first on top. DOM and network free.
 */

/** The map layer id a gallery layer is drawn under (its hand-off's second layer adds `-handoff`). */
export const galleryMapLayerId = (prefix: string, id: string) => `${prefix}${id}`

/**
 * The `moveLayer(layer, before)` calls that put `ids` (top first; those the style does not hold are
 * passed over) directly under `anchor`, or none when they already sit there. Only gallery layers move,
 * so another tool's rule that keeps its own overlays under the anchor settles beneath them.
 */
export function belowAnchorMoves(
  layers: ReadonlyArray<{ id: string }>,
  ids: readonly string[],
  anchor: string,
): [layer: string, before: string][] {
  const order = layers.map((layer) => layer.id)
  const anchorIndex = order.indexOf(anchor)
  if (anchorIndex < 0) return []
  const present = ids.filter((id) => id !== anchor && order.includes(id))
  if (!present.length) return []
  const below = order.slice(anchorIndex - present.length, anchorIndex)
  if (below.length === present.length && below.every((id, i) => id === present[present.length - 1 - i])) return []
  return present.map((id, i) => [id, i === 0 ? anchor : present[i - 1]])
}

/** The first label layer of a style (where basemap labels start), or undefined in a style without one. */
export function firstSymbolLayerId(layers: ReadonlyArray<{ id: string; type: string }>): string | undefined {
  return layers.find((layer) => layer.type === 'symbol')?.id
}
