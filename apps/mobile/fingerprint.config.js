// @ts-check
// What the native fingerprint, and so the runtime version an over-the-air update must match, is
// made of (README, "Updates"). `@expo/fingerprint` reads this file when `expo-updates` fingerprints a
// build and when `eas update` fingerprints an update; `npm run native:fingerprint` prints the result.
//
// It hashes the app config (permission texts, plugins, the variant's identifiers and channel), the
// autolinked native packages and their config plugins, and the app's assets the config names. It
// never hashes JavaScript: neither `src/` here nor the road designer's modules Metro bundles from
// `../../src`, so a fix to either reaches builds already in the field.
const fs = require('node:fs')
const path = require('node:path')
const { SourceSkips } = require('expo/fingerprint')

// The `balanced` preset Expo uses by default, plus two sources that are not native:
// - `package.json` scripts. Expo hashes them because a script may patch native code at install;
//   none here does (`prebuild` regenerates `ios/` and `android/` from the hashed config), and adding
//   a script such as `native:fingerprint` must not cut every build in the field off from updates.
// - `.gitignore`, which says what git keeps, not what a build holds.
const sourceSkips =
  SourceSkips.PackageJsonAndroidAndIosScriptsIfNotContainRun |
  SourceSkips.ExpoConfigVersions |
  SourceSkips.ExpoConfigRuntimeVersionIfString |
  SourceSkips.EasJson |
  SourceSkips.Easignore |
  SourceSkips.AutolinkingConfigPaths |
  SourceSkips.PackageJsonScriptsAll |
  SourceSkips.GitIgnore

// The cable-layout module (README, "The cable-layout module") is left out of autolinking by default,
// so the fingerprint does not see it. Once it is linked, its folder is hashed as a local module; its
// native libraries are built from `crates/cable-layout`, outside this app, so the crate's source is
// added too, and the libraries built from it (git-ignored, different on every machine) are not.
const packageJson = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'))
const cableLinked = !(packageJson.expo?.autolinking?.exclude ?? []).includes('pgmaps-cable-layout')

/** @type {import('expo/fingerprint').Config} */
module.exports = {
  sourceSkips,
  ignorePaths: [
    'modules/cable-layout/ios/CableLayoutNative.xcframework/**/*',
    'modules/cable-layout/android/libs/**/*',
    'modules/cable-layout/android/build/**/*',
    'modules/cable-layout/android/.cxx/**/*',
  ],
  extraSources: cableLinked
    ? [
        { type: 'dir', filePath: '../../crates/cable-layout/src', reasons: ['cableLayoutCrate'] },
        { type: 'file', filePath: '../../crates/cable-layout/Cargo.toml', reasons: ['cableLayoutCrate'] },
      ]
    : [],
}
