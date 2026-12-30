/**
 * PGMaps Desktop's main process: the composition only. Each part lives by its area, as in
 * T3 Code's desktop app: `app/` (configuration, diagnostics, smoke), `electron/` (the app's
 * scheme), `window/` (window, trust, menu), `ipc/` (the checked handlers, one file per method),
 * `lidar/` (the tile cache), `jobs/` and `workers/` (utility processes).
 */
import { app, BrowserWindow, dialog, ipcMain, net, protocol, session, shell } from 'electron'
import path from 'node:path'
import { readLiveFile, boundedReader } from '../../../vendor/bcdatamapper/datascrapers/live/sources.mjs'
import { createBcDataFiles, type BcCatalogue } from './electron/bcDataFiles.ts'
import { powerSources, readPowerSource } from '../../../vendor/bcdatamapper/datascrapers/bc/power/sources.mjs'
import { createBcDataMapperHandler } from './electron/bcDataMapper.ts'
import {
  BC_DATA_MAPPER_HOST,
  DESKTOP_CHANNELS,
  DESKTOP_SCHEME,
  LIDAR_BC_CACHE_HOST,
} from '../../../src/lib/desktop/contract.ts'
import { readDesktopConfig } from './app/DesktopConfig.ts'
import { desktopDiagnostics } from './app/DesktopDiagnostics.ts'
import { runSmoke } from './app/DesktopSmoke.ts'
import { rendererSandbox } from './app/rendererSandbox.ts'
import { APP_HOST, createAssetHandler } from './electron/assetHandler.ts'
import { createDesktopIpc, noPayload } from './ipc/DesktopIpc.ts'
import { installLidarBc } from './ipc/methods/lidarBc.ts'
import { installWholeCatchments } from './ipc/methods/wholeCatchments.ts'
import { createTreeAtlasJob } from './jobs/TreeAtlasJob.ts'
import { createLidarBcCacheHandler } from './lidar/lidarBcCacheHandler.ts'
import { createLidarBcTileCache } from './lidar/LidarBcTileCache.ts'
import { setApplicationMenu } from './window/DesktopApplicationMenu.ts'
import { createDesktopWindow } from './window/DesktopWindow.ts'
import { isTrustedPage, pageOrigin } from './window/trustedOrigin.ts'

app.setName('PGMaps Desktop')
declare const __BC_DATA_CATALOGUE__: BcCatalogue
const config = readDesktopConfig()
const nativeFetch: typeof fetch = (url, init) => net.fetch(url as string, init)
const bcFiles = createBcDataFiles({
  catalogue: __BC_DATA_CATALOGUE__,
  local: config.dev ? path.resolve(config.bundle, '../../../public/data') : path.join(config.assets, 'data'),
  bundled: path.join(app.isPackaged ? process.resourcesPath : config.bundle, 'bc-data'),
  online: () => net.isOnline(),
  live: (name, signal) => readLiveFile(name, { signal, fetch: nativeFetch }),
  published: async (url, signal) => new Uint8Array(await (await boundedReader(nativeFetch, signal)(url)).arrayBuffer()),
})
let win: BrowserWindow | null = null
let quitting = false

// A stable, private origin makes BrowserRouter, root-relative WASM/worker assets and IndexedDB
// work without file:// or a listening HTTP server.
protocol.registerSchemesAsPrivileged([
  {
    scheme: DESKTOP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
      allowServiceWorkers: true,
      codeCache: true,
    },
  },
])

const window = () => (win && !win.isDestroyed() ? win : null)
const tileCache = createLidarBcTileCache({
  folder: path.join(app.getPath('userData'), 'lidarbc-tiles'),
  fetcher: (input, init) => net.fetch(input as string, init),
})
const atlas = createTreeAtlasJob({
  entry: path.join(config.workers, 'tree-atlas.cjs'),
  window,
  isQuitting: () => quitting,
  onChange: () => refreshMenu(),
})

function refreshMenu() {
  setApplicationMenu({
    navigate: (route) => void navigate(route),
    atlas,
    useCurrentData: bcFiles.enabled,
    setCurrentData: (enabled) => {
      bcFiles.setEnabled(enabled)
      refreshMenu()
    },
    showDataSources: () => {
      const current = window()
      if (current)
        void dialog.showMessageBox(current, {
          type: 'info',
          title: 'BCDataMapper',
          message: 'Recent data sources',
          detail:
            'Live uses the provider. Published uses the latest hosted snapshot. Saved and fallback use the copies included with Desktop. Changes apply on the next read.\n\n' +
            (bcFiles.report() || 'No data read yet.'),
        })
    },
    showDiagnostics: () => void showDiagnostics().catch(console.error),
    showTileCache: () => void shell.openPath(path.join(app.getPath('userData'), 'lidarbc-tiles')),
    clearTileCache: () => void clearTileCache().catch(console.error),
  })
}

async function navigate(route: string) {
  const current = window()
  if (!current) return
  try {
    await current.loadURL(pageOrigin(config.dev) + route)
  } catch (error) {
    if (!quitting) console.error(error)
  }
}

async function showDiagnostics() {
  const current = window()
  if (!current) return
  const info = await desktopDiagnostics(config)
  await dialog.showMessageBox(current, {
    type: 'info',
    title: 'Desktop and GPU diagnostics',
    message: 'PGMaps Desktop',
    detail: JSON.stringify(info, null, 2).slice(0, 14000),
  })
}

async function clearTileCache() {
  const current = window()
  if (!current) return
  const { files, bytes } = await tileCache.summary()
  const { response } = await dialog.showMessageBox(current, {
    type: 'question',
    message: 'Clear the LidarBC tile cache?',
    detail: `${files} tiles, ${(bytes / 1e9).toFixed(2)} GB. They download again the next time an area needs them.`,
    buttons: ['Cancel', 'Clear'],
    defaultId: 0,
    cancelId: 0,
  })
  if (response === 1) await tileCache.clear()
}

async function createWindow() {
  const current = createDesktopWindow({ ...config, isQuitting: () => quitting })
  win = current
  current.on('closed', () => {
    if (win === current) win = null
  })
  refreshMenu()
  await current.loadURL(pageOrigin(config.dev) + '/')
  if (config.smoke) {
    await runSmoke(current, {
      origin: pageOrigin(config.dev),
      atlas: config.smokeAtlas,
      network: config.smokeNetwork,
      verifyAtlas: atlas.verify,
      sandbox: () =>
        rendererSandbox({
          pid: current.webContents.getOSProcessId(),
          noSandboxSwitch: app.commandLine.hasSwitch('no-sandbox'),
          metrics: () => app.getAppMetrics(),
        }),
    })
    app.quit()
  }
}

const isTrustedSender = (event: Electron.IpcMainInvokeEvent) => {
  const current = window()
  return (
    !!current &&
    event.sender === current.webContents &&
    !!event.senderFrame &&
    event.senderFrame === current.webContents.mainFrame &&
    isTrustedPage(event.senderFrame.url, config.dev)
  )
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  let lidarBc: ReturnType<typeof installLidarBc> | null = null
  let catchments: ReturnType<typeof installWholeCatchments> | null = null
  app.on('second-instance', () => {
    const current = window()
    if (!current) return
    if (current.isMinimized()) current.restore()
    current.show()
    current.focus()
  })
  app
    .whenReady()
    .then(async () => {
      session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
      session.defaultSession.setPermissionCheckHandler(() => false)
      const assets = config.dev ? null : await createAssetHandler(config.assets)
      const bcData = createBcDataMapperHandler(
        pageOrigin(config.dev),
        (key, options) => readPowerSource(key, { ...options, fetch: nativeFetch }),
        powerSources,
        bcFiles,
      )
      const tiles = createLidarBcCacheHandler(tileCache, (origin) => origin === pageOrigin(config.dev))
      protocol.handle(DESKTOP_SCHEME, (request) => {
        const host = new URL(request.url).hostname
        if (host === BC_DATA_MAPPER_HOST) return bcData(request)
        if (host === LIDAR_BC_CACHE_HOST) return tiles(request)
        if (host === APP_HOST && assets) return assets(request)
        return new Response(null, { status: 404 })
      })
      const ipc = createDesktopIpc(ipcMain, isTrustedSender)
      ipc.handle(DESKTOP_CHANNELS.diagnostics, noPayload, () => desktopDiagnostics(config))
      lidarBc = installLidarBc(ipc, tileCache, (busy) => window()?.setProgressBar(busy ? 2 : -1))
      catchments = installWholeCatchments(ipc, path.join(config.workers, 'whole-catchments.cjs'))
      await createWindow()
    })
    .catch((error) => {
      console.error(error)
      if (!config.smoke) dialog.showErrorBox('PGMaps could not start', String(error))
      app.exit(1)
    })
  app.on('activate', () => {
    if (!win && !quitting)
      void createWindow().catch((error) => dialog.showErrorBox('PGMaps startup error', String(error)))
  })
  const stopJobs = () => {
    atlas.cancel()
    lidarBc?.cancelAll()
    catchments?.cancelAll()
  }
  app.on('window-all-closed', () => {
    // Jobs must not become invisible if the user closes the last window.
    stopJobs()
    if (process.platform !== 'darwin' || config.smoke) app.quit()
  })
  app.on('before-quit', () => {
    quitting = true
    stopJobs()
  })
}
