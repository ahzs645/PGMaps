# libm, as Rust 1.98.0 compiles it for WebAssembly

This folder is the `libm` crate (MIT, `LICENSE.txt`) exactly as it ships in the Rust 1.98.0
toolchain's `rust-src` component, at `library/compiler-builtins/libm`
(compiler-builtins `rust-version` 68ffae46b581747074413e4242ab0c6ecc4db4a9; rustc commit
88d9e12ae178fab0fb5cc050a94da85685d449ea). compiler-builtins compiles this source into the standard
library for `wasm32-unknown-unknown`, which has no C library: it is what `f64::atan` and its kin run
in `cable_layout.wasm`.

The crate's native builds call it directly (`src/math.rs`), so the phone's library computes what
the browser computes, bit for bit (`npm run native:cable-parity`). The published `libm` 0.2.16 on
crates.io is not the same source: with it 110 of 381 parity requests still differed.

Nothing here is edited. When the toolchain in `rust-toolchain.toml` moves, copy the folder again
from the new toolchain's `rust-src` (`src`, `build.rs`, `configure.rs`, `Cargo.toml`,
`LICENSE.txt`, `README.md`), update the commits above, and run the parity check. The check
compares this folder with the installed toolchain's `rust-src` when that component is installed.
Remove `rust-src` again before `npm run wasm:cable`, and clear `target/` after removing it: with it
installed, rustc writes local source paths into the standard library's panic messages and the
WebAssembly is no longer the committed bytes.
