import { loadBoundarySearchCatalog } from '@/lib/studyArea/searchCatalog'
import { createBoundarySearch } from '@/lib/studyArea/searchIndex'
import type { BoundarySearchAsk, BoundarySearchReply } from './boundarySearchProtocol'

/** The catalogue stays here: reading it, and searching it on every key, held up the page. */
let catalogue: Promise<ReturnType<typeof createBoundarySearch>> | null = null
let newestPage = 0

self.onmessage = async ({ data: ask }: MessageEvent<BoundarySearchAsk & { id: number }>) => {
  const { id } = ask
  const reply = (message: BoundarySearchReply) => self.postMessage(message)
  try {
    if (ask.type === 'page') newestPage = id
    catalogue ??= loadBoundarySearchCatalog().then(createBoundarySearch)
    const search = await catalogue
    if (ask.type === 'open') return reply({ id, type: 'open', facets: search.facets })
    if (ask.type === 'targets') return reply({ id, type: 'targets', targets: search.targets(ask.query, ask.filters) })
    // Let the keys typed meanwhile arrive: only the newest is searched, and nobody waits for the others.
    await new Promise((resolve) => setTimeout(resolve))
    if (id !== newestPage) return
    reply({ id, type: 'page', result: search.page(ask.query, ask.filters, ask.page, ask.pageSize) })
  } catch (error) {
    // The next ask reads it again.
    catalogue = null
    reply({
      id,
      type: 'error',
      error: (error instanceof Error && error.message) || 'Unable to load the boundary search catalog.',
    })
  }
}
