/**
 * The live map's "fully rendered" moment (`onDidFinishRenderingMapFully`: every tile it asked for has landed and
 * been drawn), passed to whoever waits for it without a re-render of the map: the forecast's hand-off shows its
 * incoming time when it comes.
 */
type Listener = () => void
const listeners = new Set<Listener>()

/** Called by the map when it has finished rendering fully. */
export function mapRendered() {
  for (const listener of [...listeners]) listener()
}

export function onMapRendered(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
