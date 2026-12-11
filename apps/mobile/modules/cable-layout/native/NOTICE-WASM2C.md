# wasm2c runtime and generated code

The cable-layout module runs the road designer's `cable_layout.wasm` on the phone as C, translated
by **wasm2c** from the WebAssembly Binary Toolkit (wabt, <https://github.com/WebAssembly/wabt>),
release 1.0.42.

- `wasm2c/` holds wasm2c's runtime (`wasm-rt.h`, `wasm-rt-impl.h`, `wasm-rt-impl.c`,
  `wasm-rt-impl-tableops.inc`, `wasm-rt-mem-impl.c`, `wasm-rt-mem-impl-helper.inc`), copied
  unchanged from that release. It is licensed under the Apache License, Version 2.0; the licence is
  `wasm2c/LICENSE`, copied from the release.
- `generated/cable_layout_wasm.c` and `.h` are wasm2c's output for
  `src/pages/dev-forestry-roads/cableLayout/cable_layout.wasm`, which is PGMaps' own (MIT, built
  from `crates/cable-layout`). The translation adds no third-party code beyond the runtime above.
- `pgmaps_cable_layout.c` and `.h` are PGMaps' own (MIT).

`apps/mobile/scripts/generate-cable-wasm2c.mjs` writes both folders and, with `--check`, fails when
they differ from what the committed `.wasm` generates with the pinned wabt release. Change the
runtime only by generating again with a new release, never by hand.

The idea of shipping a WebAssembly module to React Native as wasm2c output compiled by the
platforms' own toolchains comes from T3 Code (`pingdotgg/t3code`, MIT), whose
`apps/mobile/modules/t3-highlights` does the same; its build settings were followed, and no code was
copied from it.
