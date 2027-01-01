#!/bin/sh
set -eu
cd "$(dirname "$0")"
export CARGO_TARGET_DIR="$PWD/target"
export CARGO_ENCODED_RUSTFLAGS="$(printf '\037%s' "--remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo" "--remap-path-prefix=${RUSTUP_HOME:-$HOME/.rustup}=/rustup")"
export CARGO_ENCODED_RUSTFLAGS="--remap-path-prefix=$PWD=crates/lidar-occlusion$CARGO_ENCODED_RUSTFLAGS"
cargo build --locked --target wasm32-unknown-unknown --features web --release
wasm-bindgen --target web --out-dir dist --out-name lidar target/wasm32-unknown-unknown/release/lidar_occlusion.wasm
wasm-bindgen --target no-modules --out-dir target/worker --out-name lidar target/wasm32-unknown-unknown/release/lidar_occlusion.wasm
node web/bundle.mjs "$@"
