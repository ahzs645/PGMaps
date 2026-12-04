'use strict'

const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, session, shell, utilityProcess } = require('electron')
const { existsSync, mkdirSync, mkdtempSync, readFileSync } = require('node:fs')
const { mkdtemp, readFile, rm } = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { SCHEME, URL_ROOT, isAppUrl, createAssetHandler } = require('./protocol.cjs')

const dev = !app.isPackaged && process.argv.includes('--dev')
const smoke = process.argv.includes('--smoke-test')
const smokeAtlas = smoke && process.argv.includes('--smoke-atlas')
const DEV_ORIGIN = 'http://127.0.0.1:5173'
const root = path.resolve(__dirname, '../../..')
const assets = app.isPackaged ? path.join(process.resourcesPath, 'web') : path.join(root, 'dist')
const native = app.isPackaged ? path.join(process.resourcesPath, 'native') : path.join(__dirname, '../generated')
let win
let active
let choosingFolder = false
let quitting = false

app.setName('PGMaps Desktop')
if (smoke || dev) {
  const profile = smoke ? mkdtempSync(path.join(os.tmpdir(), 'pgmaps-smoke-')) : path.join(app.getPath('appData'), 'PGMaps Desktop Development')
  mkdirSync(profile, { recursive: true })
  app.setPath('userData', profile)
}

// A stable, private origin makes BrowserRouter, root-relative WASM/worker assets
// and IndexedDB work without file:// or a listening HTTP server.
protocol.registerSchemesAsPrivileged([{
  scheme: SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, allowServiceWorkers: true, codeCache: true },
}])

function trusted(url) {
  if (!dev) return isAppUrl(url)
  try { return new URL(url).origin === DEV_ORIGIN } catch { return false }
}

function assertSender(event) {
  if (!win || win.isDestroyed() || event.sender !== win.webContents ||
      !event.senderFrame || event.senderFrame !== win.webContents.mainFrame ||
      !trusted(event.senderFrame.url)) throw Error('Untrusted desktop IPC sender')
}

function openLink(url) {
  try {
    const parsed = new URL(url)
    // No file:, custom application handlers, credentials, or shell commands.
    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) return
    void shell.openExternal(parsed.href).catch(console.error)
  } catch {}
}

async function diagnostics() {
  let gpuInfo
  try { gpuInfo = await app.getGPUInfo('basic') } catch (error) { gpuInfo = { error: error.message } }
  let build = null
  try { build = JSON.parse(readFileSync(path.join(native, 'build-info.json'), 'utf8')) } catch {}
  return {
    app: app.getVersion(), electron: process.versions.electron, chromium: process.versions.chrome,
    platform: process.platform, arch: process.arch, mode: dev ? 'development' : 'built',
    logicalCpus: os.cpus().length, totalRamBytes: os.totalmem(),
    gpuFeatureStatus: app.getGPUFeatureStatus(), gpuInfo, build,
  }
}

async function showDiagnostics() {
  if (!win || win.isDestroyed()) return
  const info = await diagnostics()
  await dialog.showMessageBox(win, {
    type: 'info', title: 'Desktop and GPU diagnostics', message: 'PGMaps Desktop',
    detail: JSON.stringify(info, null, 2).slice(0, 14000),
  })
}

function refreshMenu() {
  const items = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [
      { label: 'Home', click: () => void navigate('/') },
      { label: 'Visual quality', click: () => void navigate('/dev/forestry/visual-quality') },
      { label: 'Road design', click: () => void navigate('/dev/forestry/road-design') },
      { label: 'LiDAR canopy', click: () => void navigate('/dev/lidar/canopy') },
      { type: 'separator' }, { role: 'close' },
    ]},
    { role: 'editMenu' }, { role: 'viewMenu' },
    { label: 'Local compute', submenu: [
      { label: 'Generate procedural tree atlas…', enabled: !active && !choosingFolder, click: () => void startAtlas() },
      { label: 'Cancel tree atlas job', enabled: !!active, click: () => cancelAtlas() },
      { type: 'separator' },
      { label: 'Desktop and GPU diagnostics', click: () => void showDiagnostics().catch(console.error) },
    ]},
    { role: 'windowMenu' },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(items))
}

async function navigate(route) {
  if (win && !win.isDestroyed()) {
    try { await win.loadURL((dev ? DEV_ORIGIN : URL_ROOT) + route) }
    catch (error) { if (!quitting) console.error(error) }
  }
}

function cancelAtlas() {
  if (!active || active.cancelled) return
  active.cancelled = true
  active.child.kill()
}

async function startAtlas() {
  if (active || choosingFolder || !win || win.isDestroyed() || quitting) return
  choosingFolder = true
  refreshMenu()
  try {
    const entry = path.join(native, 'tree-atlas.cjs')
    if (!existsSync(entry)) throw Error('Native worker not built. Run npm --prefix apps/desktop run build:worker.')
    const selection = await dialog.showOpenDialog(win, {
      title: 'Choose a parent folder for generated PGMaps tree assets',
      properties: ['openDirectory', 'createDirectory'],
    })
    if (selection.canceled || !selection.filePaths[0] || quitting) return
    // No overwriting previous runs. A final manifest distinguishes a complete run.
    const output = await mkdtemp(path.join(selection.filePaths[0], 'PGMaps-tree-atlas-'))
    if (quitting) return
    const child = utilityProcess.fork(entry, ['--pgmaps-output', output], { serviceName: 'PGMaps tree atlas', stdio: 'pipe' })
    const job = { child, output, cancelled: false, log: '' }
    active = job
    const append = (buffer) => { job.log = (job.log + buffer.toString()).slice(-8000) }
    child.stdout?.on('data', append)
    child.stderr?.on('data', append)
    win.setTitle('PGMaps Desktop — generating tree atlas')
    win.setProgressBar(2)
    let finished = false
    const done = async (code) => {
      if (finished) return
      finished = true
      if (active === job) active = null
      if (quitting || !win || win.isDestroyed()) return
      win.setProgressBar(-1)
      win.setTitle('PGMaps Desktop')
      refreshMenu()
      const complete = !job.cancelled && code === 0 && existsSync(path.join(output, 'manifest.json'))
      const result = await dialog.showMessageBox(win, {
        type: complete ? 'info' : 'warning',
        message: complete ? 'Procedural tree atlas generated' : (job.cancelled ? 'Tree atlas cancelled' : 'Tree atlas generation failed'),
        detail: output + (complete ? '\nThe manifest records the source revision, layout and checksums.' : '\nIncomplete output must not be treated as a usable asset pack.\n' + job.log),
        buttons: ['Close', 'Open output folder'], defaultId: 0, cancelId: 0,
      })
      if (result.response === 1) await shell.openPath(output)
    }
    child.once('exit', code => void done(code).catch(console.error))
    child.once('error', error => { append(Buffer.from(String(error))) })
  } catch (error) {
    if (!quitting && win && !win.isDestroyed()) dialog.showErrorBox('Local compute error', String(error))
  } finally {
    choosingFolder = false
    if (!quitting) refreshMenu()
  }
}

// Exercise the actual utility process in the desktop smoke (no user files or dialogs).
async function verifyUtilityAtlas() {
  const output = await mkdtemp(path.join(os.tmpdir(), 'pgmaps-native-smoke-'))
  const child = utilityProcess.fork(path.join(native, 'tree-atlas.cjs'), ['--pgmaps-output', output], { serviceName: 'PGMaps atlas smoke', stdio: 'pipe' })
  let log = ''
  const append = bytes => { log = (log + bytes.toString()).slice(-8000) }
  child.stdout?.on('data', append)
  child.stderr?.on('data', append)
  child.on('error', error => append(Buffer.from(String(error))))
  try {
    const code = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { child.kill(); reject(Error('Utility atlas timed out')) }, 600000)
      child.once('exit', code => { clearTimeout(timer); resolve(code) })
    })
    if (code !== 0) throw Error('Utility atlas exited ' + code + '\n' + log)
    const manifest = JSON.parse(await readFile(path.join(output, 'manifest.json'), 'utf8'))
    if (manifest.schema !== 'pgmaps-procedural-tree-atlas-v1' || manifest.files.length !== 5) throw Error('Utility atlas manifest invalid')
  } finally {
    await rm(output, { recursive: true, force: true }).catch(console.error)
  }
}

async function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 960, minWidth: 800, minHeight: 600,
    title: 'PGMaps Desktop', backgroundColor: '#eef2f5', show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      webSecurity: true, allowRunningInsecureContent: false, webviewTag: false,
      backgroundThrottling: false,
    },
  })
  const current = win
  current.webContents.on('will-attach-webview', event => event.preventDefault())
  current.webContents.on('will-navigate', (event, legacyUrl) => {
    const url = event.url || legacyUrl
    if (trusted(url)) return
    event.preventDefault()
    openLink(url)
  })
  current.webContents.on('will-redirect', (event, legacyUrl) => {
    if (!trusted(event.url || legacyUrl)) event.preventDefault()
  })
  current.webContents.setWindowOpenHandler(({ url }) => {
    if (trusted(url)) setImmediate(() => { if (!current.isDestroyed()) void current.loadURL(url).catch(console.error) })
    else openLink(url)
    return { action: 'deny' }
  })
  current.once('ready-to-show', () => { if (!smoke) current.show() })
  current.on('closed', () => { if (win === current) win = null })
  current.webContents.on('render-process-gone', (_event, details) => {
    if (quitting || current.isDestroyed()) return
    if (smoke) return app.exit(1)
    void dialog.showMessageBox(current, {
      type: 'warning', message: 'PGMaps renderer stopped', detail: details.reason,
      buttons: ['Reload', 'Close'], defaultId: 0, cancelId: 1,
    }).then(({ response }) => {
      if (response === 0 && !current.isDestroyed()) current.webContents.reload()
      else if (!current.isDestroyed()) current.close()
    }).catch(console.error)
  })
  refreshMenu()
  await current.loadURL((dev ? DEV_ORIGIN : URL_ROOT) + '/')
  if (smoke) {
    const result = await current.webContents.executeJavaScript(
      "new Promise((resolve,reject)=>{let n=0;const t=setInterval(()=>{if(document.querySelector('#root')?.childElementCount && window.pgmapsDesktop?.version===1){clearInterval(t);resolve({mounted:true,webgpu:!!navigator.gpu,secure:isSecureContext,bridge:window.pgmapsDesktop.version})}else if(++n>120){clearInterval(t);reject(Error('React mount/bridge timed out'))}},250)})"
    )
    if (!result.mounted || !result.secure || result.bridge !== 1) throw Error('Desktop smoke failed: ' + JSON.stringify(result))
    const info = await current.webContents.executeJavaScript('window.pgmapsDesktop.getDiagnostics()')
    if (!info.electron) throw Error('Desktop diagnostics IPC did not return an Electron version')
    // Check the local protocol in Chromium itself, not only through the Node handler.
    const asset = await current.webContents.executeJavaScript(
      "fetch('/manifest.json').then(async r=>({ok:r.ok,json:!!(await r.json()),type:r.headers.get('content-type')}))"
    )
    if (!asset.ok || !asset.json || !asset.type?.includes('json')) throw Error('Desktop manifest fetch failed')
    await current.loadURL(URL_ROOT + '/dev/forestry/visual-quality')
    const deepRoute = await current.webContents.executeJavaScript("location.pathname === '/dev/forestry/visual-quality'")
    if (!deepRoute) throw Error('Desktop direct route failed')
    if (smokeAtlas) await verifyUtilityAtlas()
    console.log('PGMaps desktop smoke:', JSON.stringify({ ...result, deepRoute, atlas: smokeAtlas, gpuFeatureStatus: info.gpuFeatureStatus }))
    app.quit()
  }
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (!win || win.isDestroyed()) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  })
  app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    session.defaultSession.setPermissionCheckHandler(() => false)
    if (!dev) protocol.handle(SCHEME, await createAssetHandler(assets))
    ipcMain.handle('pgmaps:diagnostics', event => { assertSender(event); return diagnostics() })
    await createWindow()
  }).catch(error => {
    console.error(error)
    if (!smoke) dialog.showErrorBox('PGMaps could not start', String(error))
    app.exit(1)
  })
  app.on('activate', () => {
    if (!win && !quitting) void createWindow().catch(error => dialog.showErrorBox('PGMaps startup error', String(error)))
  })
  app.on('window-all-closed', () => {
    // Jobs must not become invisible if the user closes the last window.
    cancelAtlas()
    if (process.platform !== 'darwin' || smoke) app.quit()
  })
  app.on('before-quit', () => { quitting = true; cancelAtlas() })
}
