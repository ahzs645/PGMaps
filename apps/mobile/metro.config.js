// Metro for PGMaps Field. The app imports the road designer's own DOM-free modules from the web
// app's source (../../src) rather than copying them, as T3 Code's mobile app reaches its shared
// packages: the shared folder is watched, `@/…` resolves into it, and a package a shared module
// imports resolves from this app's node_modules, so the bundle never depends on the repository
// root being installed and never loads a second React.
const path = require('node:path')
const { getDefaultConfig } = require('expo/metro-config')

const projectRoot = __dirname
const repoRoot = path.resolve(projectRoot, '../..')
const sharedSrc = path.join(repoRoot, 'src')
// Share the pure toolkit and climate decoder without pulling web React or Deck.gl into the app.
const scales = path.join(repoRoot, 'packages/geo-toolkit/src/scales')
const mapScale = path.join(repoRoot, 'packages/geo-toolkit/src/map')
const scoring = path.join(repoRoot, 'packages/geo-toolkit/src/index-lab')
const format = path.join(repoRoot, 'packages/geo-toolkit/src/format')
const csv = path.join(repoRoot, 'packages/geo-toolkit/src/export')
const storyMath = path.join(repoRoot, 'packages/geo-toolkit/src/stories')
const climate = path.join(repoRoot, 'vendor/bcdatamapper/datascrapers/climate/climatedata-ca/bc-climate')
const wheel = path.join(repoRoot, 'vendor/spinnerwheel/packages/spinner-wheel/src')
const terrain = path.join(repoRoot, 'packages/geo-toolkit/src/terrain')
const calculations = path.join(repoRoot, 'packages/geo-toolkit/src/calculations')

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(projectRoot)

config.watchFolders = [
  ...new Set([
    ...(config.watchFolders ?? []),
    sharedSrc,
    path.join(repoRoot, 'packages/map-apps/src'),
    path.join(repoRoot, 'public/media'),
    wheel,
    calculations,
    terrain,
    scales,
    mapScale,
    scoring,
    format,
    csv,
    storyMath,
    climate,
  ]),
]
config.resolver.nodeModulesPaths = [path.join(projectRoot, 'node_modules')]

const defaultResolve = config.resolver.resolveRequest
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = defaultResolve ?? context.resolveRequest
  if (
    moduleName === '@expo/dom-webview' &&
    /expo\/(?:build|src)\/dom\/webview\/ExpoDOMWebView\.[jt]s$/.test(context.originModulePath)
  )
    return resolve(context, path.join(projectRoot, 'src/widgets/EmbeddedWebView.tsx'), platform)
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
  if (moduleName === './storyDiagrams.js' && context.originModulePath.startsWith(storyMath + path.sep))
    return resolve(context, path.join(storyMath, 'diagrams/storyDiagrams.ts'), platform)
  if (moduleName === '@pgmaps/geo-toolkit/scales/color')
    return resolve(context, path.join(scales, 'color.ts'), platform)
  if (moduleName === '@pgmaps/geo-toolkit/map-scale')
    return resolve(context, path.join(mapScale, 'map-scale.ts'), platform)
  if (moduleName === '@pgmaps/geo-toolkit/index-lab/scoring')
    return resolve(context, path.join(scoring, 'scoring.ts'), platform)
  if (moduleName === '@pgmaps/geo-toolkit/format') return resolve(context, path.join(format, 'index.ts'), platform)
  if (moduleName === '@pgmaps/geo-toolkit/export') return resolve(context, path.join(csv, 'csv.ts'), platform)
  if (moduleName === '@pgmaps/geo-toolkit/stories/storyScene')
    return resolve(context, path.join(storyMath, 'storyScene.ts'), platform)
  if (moduleName === 'bc-climate/deckgl.mjs') return resolve(context, path.join(climate, 'deckgl.mjs'), platform)
  if (moduleName === '@pgmaps/geo-toolkit/calculations/geo')
    return resolve(context, path.join(calculations, 'geo.ts'), platform)
  if (moduleName.startsWith('@/')) return resolve(context, path.join(sharedSrc, moduleName.slice(2)), platform)
  if (moduleName === '@pgmaps/geo-toolkit/terrain/terrain' || moduleName === '@pgmaps/geo-toolkit/terrain')
    return resolve(context, path.join(terrain, 'terrain.ts'), platform)
  const fromShared = [sharedSrc, wheel, storyMath].some((root) => context.originModulePath.startsWith(root + path.sep))
  if (fromShared && !moduleName.startsWith('.') && !path.isAbsolute(moduleName))
    return resolve({ ...context, originModulePath: path.join(projectRoot, 'index.ts') }, moduleName, platform)
  return resolve(context, moduleName, platform)
}

module.exports = config
