// Metro for PGMaps Field. The app imports the road designer's own DOM-free modules from the web
// app's source (../../src) rather than copying them, as T3 Code's mobile app reaches its shared
// packages: the shared folder is watched, `@/…` resolves into it, and a package a shared module
// imports resolves from this app's node_modules, so the bundle never depends on the repository
// root being installed and never loads a second React.
const path = require('node:path')
const fs = require('node:fs')
const { getDefaultConfig } = require('expo/metro-config')

const shared = require('./shared-paths.json')

const projectRoot = __dirname
const repoRoot = path.resolve(projectRoot, '../..')
// What the app takes from outside itself is listed once, in shared-paths.json: the pure toolkit modules and the
// climate decoder (without web React or Deck.gl), each a module id resolved to one file; `@/…`, the web app's
// source; and the folders Metro watches for them. tsconfig.json and the repository's .easignore are held to the same
// list by `npm run paths:check`.
const fromRepo = (relative) => path.join(repoRoot, relative)
const storyMath = fromRepo('packages/geo-toolkit/src/stories')
const toolkitSource = fromRepo('packages/geo-toolkit/src')
const sharedModules = new Map(shared.modules.filter((m) => m.only !== 'types').map((m) => [m.id, fromRepo(m.file)]))
const sharedPrefixes = shared.prefixes.map((p) => ({ id: p.id, dir: fromRepo(p.dir) }))
// A package a module in one of these folders imports resolves from this app's node_modules.
const packagesFromApp = shared.packagesFromApp.map(fromRepo)

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(projectRoot)

// The visitor shares Vite's ?raw imports. Keep the public drawings as text,
// outside the native JS bundle, and never resolve arbitrary paths from the viewer.
const indoor = fromRepo('src/pages/dev-indoor-maps')
const directory = path.join(projectRoot, '.expo/indoor')
fs.mkdirSync(directory, { recursive: true })
const skiAssets = require('./plugins/skiAssets')(directory)
config.resolver.assetExts.push('ski', 'pmtiles', 'pbf')
if (!config.resolver.assetExts.includes('gz')) config.resolver.assetExts.push('gz')
if (!config.resolver.assetExts.includes('bin')) config.resolver.assetExts.push('bin')
const raw = new Map()
for (const name of ['prince-george-bia-9507.geojson', 'prince-george-schedule-j.geojson'])
  addRaw(fromRepo('packages/legal-rules/spatial/' + name), name)

for (const name of [
  'unbc-187676.geojson',
  'unbc-187677.geojson',
  'unbc-187629.geojson',
  'unbc-roads.geojson',
  'trails.json',
  'campus-paths.json',
  'approaches.json',
  'facility-floors.json',
  'facility-cells.json',
  'locker-banks.json',
  'model-numbers.json',
]) {
  addRaw(path.join(indoor, name), name)
}
// Keep trail files as text until Ski Hills opens. The DOM ride uses the game's own scoped stylesheet.
for (const name of ['hart.json', 'revelstoke.json', 'revelstoke-report.json'])
  addRaw(fromRepo('src/pages/dev-ski-hills/data/' + name), 'ski-' + name)
addRaw(fromRepo('vendor/hart-ski-hill/src/ride.css'), 'ski-ride.css')
// Match Vite's inline asset in the offline DOM ride, with no requests to the hill server.
const powder = fromRepo('vendor/hart-ski-hill/src/game/powder.mp3')
addModule(powder + '?inline', 'ski-powder', 'data:audio/mpeg;base64,' + fs.readFileSync(powder, 'base64'))
for (const folder of Object.keys(require('./src/ski/packages.json').packages))
  for (const name of ['forest', 'roads', 'buildings'])
    addRaw(
      fromRepo('vendor/hart-ski-hill/public/hills/' + folder + '/' + name + '.geojson'),
      'ski-' + folder + '-' + name,
    )

function addRaw(input, name) {
  addModule(input + '?raw', name, fs.readFileSync(input, 'utf8'))
}

function addModule(request, name, value) {
  const file = path.join(directory, name + '.js')
  const source = 'export default ' + JSON.stringify(value)
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== source) fs.writeFileSync(file, source)
  raw.set(request, file)
}

config.watchFolders = [...new Set([...(config.watchFolders ?? []), ...shared.watch.map(fromRepo)])]
config.resolver.nodeModulesPaths = [path.join(projectRoot, 'node_modules')]

const expoUiUniversal = path.join(projectRoot, 'node_modules/@expo/ui/build/universal')
const expoUiSwaps = [
  {
    from: /@expo\/ui\/(?:build|src)\/universal\/Picker\/index\.[jt]s$/,
    request: './Picker',
    file: 'ExpoUiPicker.android.tsx',
  },
  {
    from: /@expo\/ui\/(?:build|src)\/universal\/ListItem\/index\.[jt]s$/,
    request: './ListItem',
    file: 'ExpoUiListItem.android.tsx',
  },
  {
    from: /@expo\/ui\/(?:build|src)\/universal\/FieldGroup\/[^/]+\.[jt]sx?$/,
    request: './FieldSection',
    file: 'ExpoUiFieldSection.android.tsx',
  },
]
const defaultResolve = config.resolver.resolveRequest
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === 'pgmaps-ski-assets') return { type: 'sourceFile', filePath: skiAssets }
  const resolve = defaultResolve ?? context.resolveRequest
  // shpjs imports its ZIP helper even for parseShp/parseDbf. Only its browser and Node
  // targets are published. Field unpacks the selected archive separately with fflate.
  if (moduleName === 'but-unzip' && context.originModulePath.includes('/shpjs/'))
    return resolve(
      { ...context, unstable_conditionNames: [...context.unstable_conditionNames, 'browser'] },
      moduleName,
      platform,
    )
  if (moduleName.endsWith('?raw') || moduleName.endsWith('?inline')) {
    const request = moduleName.startsWith('@/')
      ? fromRepo('src/' + moduleName.slice(2))
      : path.resolve(path.dirname(context.originModulePath), moduleName)
    const filePath = raw.get(request)
    if (filePath) return { type: 'sourceFile', filePath }
  }
  if (
    moduleName === '@expo/dom-webview' &&
    /expo\/(?:build|src)\/dom\/webview\/ExpoDOMWebView\.[jt]s$/.test(context.originModulePath)
  )
    return resolve(context, path.join(projectRoot, 'src/widgets/EmbeddedWebView.tsx'), platform)
  // @expo/ui modules the app replaces on Android. Each replacement's header says why.
  if (platform === 'android') {
    const swap = expoUiSwaps.find((s) => s.request === moduleName && s.from.test(context.originModulePath))
    if (swap) return { type: 'sourceFile', filePath: path.join(projectRoot, 'src/components/native', swap.file) }
  }
  // The originals the replacements build on, and the icons they draw, which @expo/ui's exports do not name.
  if (moduleName.startsWith('pgmaps-expo-ui/'))
    return resolve(context, path.join(expoUiUniversal, moduleName.slice('pgmaps-expo-ui/'.length)), platform)
  if (moduleName.startsWith('pgmaps-expo-ui-assets/'))
    return resolve(
      context,
      path.join(projectRoot, 'node_modules/@expo/ui/assets', moduleName.slice('pgmaps-expo-ui-assets/'.length)),
      platform,
    )
  if (moduleName === 'pgmaps-native-loading-view')
    return resolve(
      context,
      path.join(projectRoot, 'node_modules/react-native/Libraries/Utilities/DevLoadingView.js'),
      platform,
    )
  // Restrict the preview status adapter to native development HMR entry points.
  if (
    context.dev &&
    (platform === 'ios' || platform === 'android') &&
    moduleName.endsWith('/DevLoadingView') &&
    /react-native\/(?:Libraries\/Utilities\/HMRClient|src\/unstable-internals-do-not-use)\.js$/.test(
      context.originModulePath,
    )
  )
    return resolve(context, path.join(projectRoot, 'src/dev/PreviewLoading.js'), platform)
  // The toolkit's source names its siblings as Node ESM does (`../calculations/astronomy.js`); the file is `.ts`.
  if (
    moduleName.startsWith('.') &&
    moduleName.endsWith('.js') &&
    context.originModulePath.startsWith(toolkitSource + path.sep)
  ) {
    const source = path.resolve(path.dirname(context.originModulePath), moduleName.slice(0, -3) + '.ts')
    if (fs.existsSync(source)) return { type: 'sourceFile', filePath: source }
  }
  if (moduleName === './storyDiagrams.js' && context.originModulePath.startsWith(storyMath + path.sep))
    return resolve(context, path.join(storyMath, 'diagrams/storyDiagrams.ts'), platform)
  const sharedModule = sharedModules.get(moduleName)
  if (sharedModule) return resolve(context, sharedModule, platform)
  const prefix = sharedPrefixes.find((p) => moduleName.startsWith(p.id))
  if (prefix) return resolve(context, path.join(prefix.dir, moduleName.slice(prefix.id.length)), platform)
  const fromShared = packagesFromApp.some((root) => context.originModulePath.startsWith(root + path.sep))
  if (fromShared && !moduleName.startsWith('.') && !path.isAbsolute(moduleName))
    return resolve({ ...context, originModulePath: path.join(projectRoot, 'index.ts') }, moduleName, platform)
  return resolve(context, moduleName, platform)
}

module.exports = config
