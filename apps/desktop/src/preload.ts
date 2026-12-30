/**
 * The page's whole view of the app: `window.pgmapsDesktop`, the bridge in
 * `src/lib/desktop/contract.ts`. No raw ipcRenderer, filesystem, shell or command execution; the
 * main process checks the sender and every payload again.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import {
  createBcDataResolver,
  DESKTOP_BRIDGE_VERSION,
  DESKTOP_CHANNELS as C,
  isLidarBcCacheUrl,
  type DesktopBridge,
  type LidarBcFetchedTile,
  type LidarBcFetchProgress,
} from '../../../src/lib/desktop/contract.ts'

declare const __BC_DATA_PATHS__: string[]

const bridge: DesktopBridge = {
  bcDataUrl: createBcDataResolver(__BC_DATA_PATHS__),
  version: DESKTOP_BRIDGE_VERSION,
  getDiagnostics: () => ipcRenderer.invoke(C.diagnostics),
  lidarBc: {
    fetch: async (request) => {
      const tiles = (await ipcRenderer.invoke(C.lidarBcFetch, request)) as LidarBcFetchedTile[]
      if (!Array.isArray(tiles) || !tiles.every((t) => isLidarBcCacheUrl(t?.cacheUrl)))
        throw Error('The desktop app answered with an unexpected tile list.')
      return tiles
    },
    cancel: (requestId) => ipcRenderer.invoke(C.lidarBcCancel, requestId),
    onProgress: (listener) => {
      const forward = (_event: IpcRendererEvent, progress: LidarBcFetchProgress) => listener(progress)
      ipcRenderer.on(C.lidarBcProgress, forward)
      return () => {
        ipcRenderer.removeListener(C.lidarBcProgress, forward)
      }
    },
    cacheSummary: () => ipcRenderer.invoke(C.lidarBcCacheSummary),
  },
  wholeCatchments: {
    measure: (request) => ipcRenderer.invoke(C.wholeCatchments, request),
    cancel: (requestId) => ipcRenderer.invoke(C.wholeCatchmentsCancel, requestId),
  },
}

contextBridge.exposeInMainWorld('pgmapsDesktop', Object.freeze(bridge))
