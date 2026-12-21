const { CodeGenerator, withPodfile } = require('expo/config-plugins')

// Prepare the SDK only on the iOS builder. A config read, Metro or an Android
// build must never start Bazel. The app, RN binding and bridge need one SDK.
const tag = 'pgmaps-native-terrain'
function terrainPodfile(contents, revision) {
  const src = CodeGenerator.removeGeneratedContents(contents, tag) ?? contents
  if (!revision) return src
  if (!/^[0-9a-f]{40}$/.test(revision)) throw Error('Invalid MapLibre revision')
  if (!src.includes('$MLRN.post_install(installer)')) throw Error('Missing MapLibre post-install hook')
  return CodeGenerator.mergeContents({
    tag,
    src,
    anchor: /post_install do \|installer\|/,
    offset: 1,
    comment: '#',
    newSrc: `    terrain_sdk = File.join(Dir.home, 'Library/Caches/PGMapsTerrain/MapLibre-iOS-${revision}')
    builder = File.expand_path('../plugins/maplibre-ios.sh', __dir__)
    if system('/bin/bash', builder, '${revision}', terrain_sdk)
      $MLRN_SPM_SPEC = {
        url: "file://#{terrain_sdk}", requirement: { kind: "exactVersion", version: "7.1.0" }, product_name: "MapLibre"
      }
      target = installer.pods_project.targets.find { |t| t.name == 'PGMapsMapData' }
      # Reuse the binding's processed framework. A second pod with the SPM
      # product creates a duplicate MapLibre signature when Xcode archives.
      binding_target = installer.pods_project.targets.find { |t| t.name == 'MapLibreReactNative' }
      target.add_dependency(binding_target)
      target.build_configurations.each do |build|
        build.build_settings['FRAMEWORK_SEARCH_PATHS'] = ['$(inherited)', '"$(PODS_CONFIGURATION_BUILD_DIR)/MapLibreReactNative"']
        build.build_settings['SWIFT_ACTIVE_COMPILATION_CONDITIONS'] = '$(inherited) PGMAPS_NATIVE_TERRAIN'
      end
    else
      Pod::UI.warn 'Field could not prepare native 3D. Using the standard MapLibre SDK and in-app 3D viewer.'
    end`,
  }).contents
}

module.exports = (config, { revision }) =>
  withPodfile(config, (mod) => {
    mod.modResults.contents = terrainPodfile(mod.modResults.contents, revision)
    return mod
  })
module.exports.terrainPodfile = terrainPodfile
