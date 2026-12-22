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
# Cloud workers can lack the local Xcode index Bazel uses for discovery. Its
# fallback macOS 10.11 SDK isn't installed. Use the selected Xcode for both
# the macOS build tools and the iOS frameworks, keeping deployment targets intact.
export DEVELOPER_DIR="${DEVELOPER_DIR:-$(xcode-select -p)}"
macos_sdk=$(xcrun --sdk macosx --show-sdk-version)
ios_sdk=$(xcrun --sdk iphoneos --show-sdk-version)
echo "Building MapLibre with macOS SDK $macos_sdk and iOS SDK $ios_sdk"
"../bazel-$version" build --jobs=6 --compilation_mode=opt --copt=-O1 --//:renderer=metal --//:plugins=false \
  --macos_sdk_version="$macos_sdk" --ios_sdk_version="$ios_sdk" \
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
