/**
 * The app window: sandboxed, context-isolated, no webviews. Navigation stays on trusted pages;
 * any other link opens in the system browser, if it is a plain http(s) link.
 */
import { app, BrowserWindow, dialog, shell } from 'electron'
import path from 'node:path'
import { externalLink, isTrustedPage } from './trustedOrigin.ts'

export function openExternal(url: string) {
  const link = externalLink(url)
  if (link) void shell.openExternal(link).catch(console.error)
}

export function createDesktopWindow({
  dev,
  smoke,
  bundle,
  isQuitting,
}: {
  dev: boolean
  smoke: boolean
  bundle: string
  isQuitting: () => boolean
}): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 800,
    minHeight: 600,
    title: 'PGMaps Desktop',
    backgroundColor: '#eef2f5',
    show: false,
    webPreferences: {
      preload: path.join(bundle, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      backgroundThrottling: false,
    },
  })
  const trusted = (url: string) => isTrustedPage(url, dev)
  win.webContents.on('will-attach-webview', (event) => event.preventDefault())
  win.webContents.on('will-navigate', (event) => {
    if (trusted(event.url)) return
    event.preventDefault()
    openExternal(event.url)
  })
  win.webContents.on('will-redirect', (event) => {
    if (!trusted(event.url)) event.preventDefault()
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (trusted(url))
      setImmediate(() => {
        if (!win.isDestroyed()) void win.loadURL(url).catch(console.error)
      })
    else openExternal(url)
    return { action: 'deny' }
  })
  win.once('ready-to-show', () => {
    if (!smoke) win.show()
  })
  win.webContents.on('render-process-gone', (_event, details) => {
    if (isQuitting() || win.isDestroyed()) return
    if (smoke) return app.exit(1)
    void dialog
      .showMessageBox(win, {
        type: 'warning',
        message: 'PGMaps renderer stopped',
        detail: details.reason,
        buttons: ['Reload', 'Close'],
        defaultId: 0,
        cancelId: 1,
      })
      .then(({ response }) => {
        if (response === 0 && !win.isDestroyed()) win.webContents.reload()
        else if (!win.isDestroyed()) win.close()
      })
      .catch(console.error)
  })
  return win
}
