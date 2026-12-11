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
// Watch only the wheel canvas, pure distance calculations and terrain math. Both resolve the app's own React.
const wheel = path.join(repoRoot, 'vendor/spinnerwheel/packages/spinner-wheel/src')
const terrain = path.join(repoRoot, 'packages/geo-toolkit/src/terrain')
const calculations = path.join(repoRoot, 'packages/geo-toolkit/src/calculations')

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(projectRoot)

config.watchFolders = [...new Set([...(config.watchFolders ?? []), sharedSrc, wheel, calculations, terrain])]
config.resolver.nodeModulesPaths = [path.join(projectRoot, 'node_modules')]

const defaultResolve = config.resolver.resolveRequest
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = defaultResolve ?? context.resolveRequest
  if (moduleName === '@pgmaps/geo-toolkit/calculations/geo')
    return resolve(context, path.join(calculations, 'geo.ts'), platform)
  if (moduleName.startsWith('@/')) return resolve(context, path.join(sharedSrc, moduleName.slice(2)), platform)
  if (moduleName === '@pgmaps/geo-toolkit/terrain/terrain')
    return resolve(context, path.join(terrain, 'terrain.ts'), platform)
  const fromShared = [sharedSrc, wheel].some((root) => context.originModulePath.startsWith(root + path.sep))
  if (fromShared && !moduleName.startsWith('.') && !path.isAbsolute(moduleName))
    return resolve({ ...context, originModulePath: path.join(projectRoot, 'index.ts') }, moduleName, platform)
  return resolve(context, moduleName, platform)
}

module.exports = config
