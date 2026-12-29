#!/bin/sh
# In a new, private copy of the baseline rust/ tree on the Linux host.
set -eu
cd "$T/rust"
set -- /tmp/pgmaps-lidar.*/cargo/bin/cargo
test "$#" -eq 1
tools=$(dirname "$(dirname "$(dirname "$1")")")
export RUSTUP_HOME="$tools/rustup" CARGO_HOME="$tools/cargo" PATH="$tools/cargo/bin:$PATH"
export CARGO_TARGET_DIR="$T/build" CARGO_BUILD_JOBS=2
rustc --version
cargo --version
cargo build --offline --locked --release
cmp "$T/build/release/rs_tile" rs_tile
for module in main guarded_cm canopy_bounds; do
    cp "$T/proposed/$module.rs" "src/$module.rs"
done
cargo test --offline --locked --release
cargo build --offline --locked --release
cp "$T/build/release/rs_tile" rs_tile
sha256sum rs_tile src/*.rs
echo "Build passed"
