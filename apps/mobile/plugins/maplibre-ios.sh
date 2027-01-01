#!/bin/bash
# Called by CocoaPods on the iOS builder. Cache a Swift package per pinned
# revision, containing both iPhone and Apple Silicon simulator frameworks.
set -euo pipefail
export PATH="/opt/homebrew/bin:$HOME/.local/bin:$PATH"
revision=$1
package=$2
cache=$(dirname "$package")
[[ $(uname -m) == arm64 ]] || exit 1
check_frameworks() {
  test -s "$1/MapLibre.xcframework/ios-arm64/MapLibre.framework/MapLibre" &&
    test -s "$1/MapLibre.xcframework/ios-arm64-simulator/MapLibre.framework/MapLibre"
}
if [[ -d "$package/.git" ]]; then
  check_frameworks "$package"
  echo "Using cached MapLibre iOS $revision"
  exit 0
fi
mkdir -p "$cache"
cd "$cache"
if [[ ! -d native/.git ]]; then
  git init -q native
  git -C native remote add origin https://github.com/maplibre/maplibre-native.git
fi
cd native
if [[ "$(git rev-parse --verify HEAD 2>/dev/null || true)" != "$revision" ]]; then
  git fetch --depth=1 origin "$revision"
  git checkout --detach "$revision"
fi
git config --file .gitmodules --get-regexp 'submodule\..*\.path' | awk '{print $2}' |
  grep -Ev '(windows|doxygen|plugins/|wgpu-native|glslang)' |
  xargs git submodule update --init --jobs 6 --depth 1
version=$(cat .bazelversion)
url="https://releases.bazel.build/$version/release/bazel-$version-darwin-arm64"
if [[ ! -x ../bazel-$version ]]; then
  curl -fsSL --retry 3 "$url" -o ../bazel.tmp
  echo '948a7186641f601c83344b63b88bc6943025585f2bb7f407e19cface5fe4aa3b  ../bazel.tmp' | shasum -a 256 -c -
  chmod +x ../bazel.tmp
  mv ../bazel.tmp "../bazel-$version"
fi
# Only omit Intel simulators. Keep the device slice for Release and TestFlight.
git show HEAD:platform/ios/BUILD.bazel | sed '/^            "MapLibre.dynamic",$/,/^        ),$/ { /"x86_64",/d; }' > platform/ios/BUILD.bazel
# Xcode Cloud has no reliable Launch Services index for Bazel's Xcode locator.
# A missing Xcode version makes apple_support use the Command Line Tools'
# macOS sysroot even for iOS. Describe the selected toolchain in the cache.
export DEVELOPER_DIR="${DEVELOPER_DIR:-$(xcode-select -p)}"
xcode=$(xcodebuild -version | awk '/^Xcode / {print $2}')
[[ $xcode =~ ^[0-9]+(\.[0-9]+)+$ ]] || { echo "Cannot determine Xcode version" >&2; exit 1; }
macos_sdk=$(xcrun --sdk macosx --show-sdk-version)
ios_sdk=$(xcrun --sdk iphoneos --show-sdk-version)
echo "Building MapLibre with Xcode $xcode, macOS SDK $macos_sdk and iOS SDK $ios_sdk"
mkdir -p pgmaps_xcode
cat > pgmaps_xcode/BUILD.bazel <<EOF
package(default_visibility = ["//visibility:public"])
xcode_version(
    name = "selected",
    version = "$xcode",
    default_macos_sdk_version = "$macos_sdk",
    default_ios_sdk_version = "$ios_sdk",
)
xcode_config(name = "toolchain", versions = [":selected"], default = ":selected")
EOF
# Bazel 8 queries the system xcrun for SDKROOT when DEVELOPER_DIR is passed
# to actions. Only use that shortcut when it selects this Xcode. The mini's
# system default is standalone Command Line Tools, so keep version lookup there.
toolchain=(--xcode_version_config=//pgmaps_xcode:toolchain)
if [[ $(env -i /usr/bin/xcrun --sdk iphoneos --show-sdk-path 2>/dev/null || true) == "$(xcrun --sdk iphoneos --show-sdk-path)" ]]; then
  toolchain+=(--action_env=DEVELOPER_DIR --host_action_env=DEVELOPER_DIR)
fi
"../bazel-$version" build --jobs=6 --compilation_mode=opt --copt=-O1 --//:renderer=metal --//:plugins=false \
  "${toolchain[@]}" \
  //platform/ios:MapLibre.dynamic --embed_label="maplibre_ios_$(cat platform/ios/VERSION)"
cd ..
# MapLibre React Native consumes an SPM repository. This cache has no remote or publishing step.
staging=$(mktemp -d "$cache/package.XXXXXX")
trap 'rm -rf "$staging"' EXIT
unzip -q native/bazel-bin/platform/ios/MapLibre.dynamic.xcframework.zip -d "$staging"
check_frameworks "$staging"
cp native/platform/ios/LICENSE.md "$staging/"
cat > "$staging/Package.swift" <<'SWIFT'
// swift-tools-version:5.9
import PackageDescription
let package = Package(name: "MapLibre", products: [.library(name: "MapLibre", targets: ["MapLibre"])],
                      targets: [.binaryTarget(name: "MapLibre", path: "MapLibre.xcframework")])
SWIFT
git init -q "$staging"
git -C "$staging" add -f MapLibre.xcframework Package.swift LICENSE.md
git -C "$staging" -c user.name=Builder -c user.email=builder@localhost commit -qm "MapLibre iOS $revision"
git -C "$staging" tag 7.1.0
mv "$staging" "$package"
echo "Built $package for iPhone and simulator."
