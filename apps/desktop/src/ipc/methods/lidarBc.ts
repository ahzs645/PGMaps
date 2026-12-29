/** The LidarBC tile fetch, its cancel, progress events and the cache's size. */
import {
  DESKTOP_CHANNELS,
  parseLidarBcFetchRequest,
  parseRequestId,
  type LidarBcFetchProgress,
} from '../../../../../src/lib/desktop/contract.ts'
import type { LidarBcTileCache } from '../../lidar/LidarBcTileCache.ts'
import { noPayload, type DesktopIpc } from '../DesktopIpc.ts'

export function installLidarBc(ipc: DesktopIpc, cache: LidarBcTileCache, onBusy: (busy: boolean) => void) {
  const active = new Map<string, AbortController>()
  ipc.handle(DESKTOP_CHANNELS.lidarBcFetch, parseLidarBcFetchRequest, async ({ requestId, urls }, event) => {
    if (active.has(requestId)) throw Error('That request is already running.')
    const controller = new AbortController()
    active.set(requestId, controller)
    onBusy(true)
    try {
      return await cache.fetch(urls, {
        signal: controller.signal,
        onProgress: (progress) => {
          if (!event.sender.isDestroyed())
            event.sender.send(DESKTOP_CHANNELS.lidarBcProgress, {
              ...progress,
              requestId,
            } satisfies LidarBcFetchProgress)
        },
      })
    } finally {
      active.delete(requestId)
      onBusy(active.size > 0)
    }
  })
  ipc.handle(DESKTOP_CHANNELS.lidarBcCancel, parseRequestId, (requestId) => {
    active.get(requestId)?.abort()
  })
  ipc.handle(DESKTOP_CHANNELS.lidarBcCacheSummary, noPayload, () => cache.summary())
  return {
    /** Stops every download, e.g. on quit. */
    cancelAll: () => {
      for (const controller of active.values()) controller.abort()
    },
  }
}
