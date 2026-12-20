import { windowHoldsView, type ViewWindow } from '@pgmaps/geo-toolkit/map/view-window'
import { minOrder, parseStreams, streamUrl } from '../sources'

type Streams = ReturnType<typeof parseStreams>
type ReadStreams = (url: string, signal: AbortSignal) => Promise<Parameters<typeof parseStreams>[0]>

/** FWA supplies full reaches at fixed precision. Reuse only a complete answer
 * covering the entire new buffer with the same server-side order filter.
 * Keeping the array identity also avoids rebuilding MapLibre's source on zoom. */
export function createStreamRead(load: ReadStreams) {
  const recent: { window: ViewWindow; data: Streams }[] = []
  return async (window: ViewWindow, signal: AbortSignal): Promise<Streams> => {
    const {
      bounds: [west, south, east, north],
      level,
    } = window
    const zoom = Number(level)
    const url = streamUrl({ bounds: { west, south, east, north }, zoom })
    if (!url) return { streams: [], partial: false }
    const match = recent.find(
      (entry) =>
        minOrder(Number(entry.window.level)) === minOrder(zoom) && windowHoldsView(entry.window.bounds, window.bounds),
    )
    if (match) return match.data
    const response = await load(url, signal)
    signal.throwIfAborted()
    const data = parseStreams(response)
    if (!data.partial) {
      recent.unshift({ window, data })
      if (recent.length > 3) recent.pop()
    }
    return data
  }
}
