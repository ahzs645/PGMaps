#!/bin/bash
set -euo pipefail
[[ ${CI_XCODEBUILD_ACTION:-} == archive && ${CI_XCODEBUILD_EXIT_CODE:-0} == 0 ]] || exit 0
app="${CI_ARCHIVE_PATH:?Missing Xcode Cloud archive}/Products/Applications/PGMapsField.app"
cd "${CI_PRIMARY_REPOSITORY_PATH:?}/apps/mobile/xcode-cloud"
source .xcode.env.local
version=$("$NODE_BINARY" -p 'require("../package.json").version')
check() {
  local value
  value=$(plutil -extract "$2" raw -o - "$app/$1.plist")
  [[ "$value" == "$3" ]] || { echo "Unexpected $2 ($value). Expected $3." >&2; exit 1; }
}
check Info CFBundleIdentifier com.ahmadjalil.pgmaps
check Info CFBundleShortVersionString "$version"
check Info CFBundleVersion "${CI_BUILD_NUMBER:?}"
check Info DTPlatformName iphoneos
check Expo EXUpdatesEnabled false
check Expo EXUpdatesCheckOnLaunch NEVER
test -s "$app/main.jsbundle"
test -s "$app/PrivacyInfo.xcprivacy"
echo "Verified PGMaps Field $version ($CI_BUILD_NUMBER) with embedded updates only."
