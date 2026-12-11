// @ts-check
// What the native fingerprint, and so the runtime version an over-the-air update must match, is
// made of (README, "Updates"). `@expo/fingerprint` reads this file when `expo-updates` fingerprints a
// build and when `eas update` fingerprints an update; `npm run native:fingerprint` prints the result.
//
// It hashes the app config (permission texts, plugins, the variant's identifiers and channel), the
// autolinked native packages and their config plugins, and the app's assets the config names. It
// never hashes JavaScript: neither `src/` here nor the road designer's modules Metro bundles from
// `../../src`, so a fix to either reaches builds already in the field.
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

// The cable-layout module (README, "The cable-layout module") is a local module, so its folder is
// hashed, the generated C included: a new `cable_layout.wasm` reaches the phone only through new C
// (`npm run native:cable-c`), which moves the fingerprint. Android's build output is not hashed.
/** @type {import('expo/fingerprint').Config} */
module.exports = {
  sourceSkips,
  ignorePaths: ['modules/cable-layout/android/build/**/*', 'modules/cable-layout/android/.cxx/**/*'],
}
