#!/bin/bash
# Only run in a fresh Xcode Cloud checkout or the disposable mini rehearsal.
set -euo pipefail
cd "${CI_PRIMARY_REPOSITORY_PATH:?Missing Xcode Cloud checkout}/apps/mobile"
[[ -d xcode-cloud/ci_scripts && ! -e ios && ! -L ios && ! -e node_modules ]] ||
  { echo "Field requires a fresh checkout. Preserve the development client." >&2; exit 1; }
[[ ${CI_BUILD_NUMBER:-} =~ ^[1-9][0-9]*$ ]] || { echo "Missing Apple build number." >&2; exit 1; }

export CI=1 LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 HOMEBREW_NO_AUTO_UPDATE=1
export COCOAPODS_DISABLE_STATS=true EXPO_NO_TELEMETRY=1 EXPO_NO_DOTENV=1
export APP_VARIANT=production PGMAPS_FIELD_TESTFLIGHT=1 PGMAPS_FIELD_BUILD_NUMBER="$CI_BUILD_NUMBER"
# A cold Homebrew cache on Xcode Cloud can lose a shared dependency's
# .incomplete download during parallel installs. Retry once, then fail.
install_tool() {
  export HOMEBREW_DOWNLOAD_CONCURRENCY=1
  brew install "$1" || {
    echo "Retrying Homebrew install of $1 after a failed download." >&2
    brew install "$1"
  }
}
if [[ -e ../../.git ]]; then
  git -C ../.. submodule update --init --depth 1 -- packages/geo-toolkit vendor/bcdatamapper vendor/spinnerwheel vendor/graph-kit vendor/hart-ski-hill
  git -C ../../packages/geo-toolkit submodule update --init --depth 1 -- src/graph-kit
fi
if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' 2>/dev/null; then
  install_tool node@22
  export PATH="$(brew --prefix node@22)/bin:$PATH"
fi
if ! command -v pod >/dev/null; then install_tool cocoapods; fi
node --version
pod --version
npm ci --no-fund --no-audit
npm run paths:check
node_modules/.bin/expo prebuild --platform ios --no-install

# Keep the workspace, shared scheme and CI hooks at the path registered with Apple.
# All target settings and sources come from this checkout's production prebuild.
cp ios/PGMapsField.xcodeproj/project.pbxproj xcode-cloud/PGMapsField.xcodeproj/
cp -R ios/PGMapsField ios/Podfile ios/Podfile.properties.json ios/.xcode.env xcode-cloud/
cd xcode-cloud
grep -q '13B07F861A680F5B00A75B9A /\* PGMapsField \*/ = {' PGMapsField.xcodeproj/project.pbxproj
grep -q 'PRODUCT_BUNDLE_IDENTIFIER = "com.ahmadjalil.pgmaps";' PGMapsField.xcodeproj/project.pbxproj
grep -q 'DEVELOPMENT_TEAM = 6347A46LMY;' PGMapsField.xcodeproj/project.pbxproj
# Bazel's Apple actions can look up the selected Xcode by bundle ID. Populate
# Launch Services on the disposable Cloud worker only, before CocoaPods runs.
register=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
if [[ -n ${CI_BUILD_ID:-} && -x "$register" ]]; then
  developer_dir=$(xcode-select -p)
  if [[ $developer_dir == *.app/Contents/Developer ]]; then
    "$register" -f "${developer_dir%/Contents/Developer}" || echo "Using explicit Bazel configuration."
  fi
fi
pod install
grep -q PGMAPS_NATIVE_TERRAIN Pods/Pods.xcodeproj/project.pbxproj ||
  { echo "Pinned native terrain is missing. Stop before distribution." >&2; exit 1; }

# Xcode runs build phases in a new environment after this script exits.
{
  printf 'export NODE_BINARY=%q\n' "$(command -v node)"
  printf 'export PATH="%s:$PATH"\n' "$(dirname "$(command -v node)")"
  echo 'export APP_VARIANT=production PGMAPS_FIELD_TESTFLIGHT=1 EXPO_NO_DOTENV=1 EXPO_NO_TELEMETRY=1'
  printf 'export PGMAPS_FIELD_BUILD_NUMBER=%s\n' "$CI_BUILD_NUMBER"
} > .xcode.env.local
# CocoaPods points SwiftPM at the pinned MapLibre repository built on this worker.
# Resolve here so Apple's subsequent locked build has a matching Package.resolved.
xcodebuild -resolvePackageDependencies -workspace PGMapsField.xcworkspace -scheme PGMapsField \
  -IDEDisableAutomaticPackageResolution=NO -IDEPackageOnlyUseVersionsFromResolvedFile=NO
test -s PGMapsField.xcworkspace/xcshareddata/swiftpm/Package.resolved
