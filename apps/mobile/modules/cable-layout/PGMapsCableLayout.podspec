require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))

# The cable-layout engine as C: the browser's cable_layout.wasm translated by wasm2c
# (native/generated, committed; scripts/generate-cable-wasm2c.mjs), wasm2c's runtime
# (native/wasm2c, Apache-2.0, NOTICE-WASM2C.md) and the interface the Swift module calls
# (native/pgmaps_cable_layout.h). Xcode compiles it: no Rust, no prebuilt library.
Pod::Spec.new do |s|
  s.name           = 'PGMapsCableLayout'
  s.version        = package['version']
  s.summary        = package['description']
  s.description    = package['description']
  s.license        = package['license']
  s.author         = 'PGMaps'
  s.homepage       = 'https://github.com/ahzs645/PGMaps'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/ahzs645/PGMaps.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = 'ios/*.swift', 'native/*.{c,h}', 'native/generated/*.{c,h}', 'native/wasm2c/*.{c,h,inc}'
  s.public_header_files = 'native/pgmaps_cable_layout.h'
  # The generated code is the engine: optimise it in Debug builds too (at -O0 a search ran about
  # 20 times slower on a Mac). No floating-point contraction, so every multiply and add rounds as the
  # WebAssembly's does. C11 keeps wasm2c's trap buffer and call depth thread-local, which
  # concurrent `call`s need. Bounds checks, no guard pages and no signal handlers:
  # nothing that competes with the app's crash reporting, and a trap is a return. wasm2c's code
  # narrows 64-bit sizes to 32 and leaves helpers unused on purpose: those two warnings are quiet.
  s.compiler_flags = '-O2 -ffp-contract=off -Wno-shorten-64-to-32 -Wno-unused-function'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
    'GCC_C_LANGUAGE_STANDARD' => 'c11',
    'GCC_PREPROCESSOR_DEFINITIONS' => '$(inherited) WASM_RT_USE_MMAP=0 WASM_RT_MEMCHECK_BOUNDS_CHECK=1 WASM_RT_SKIP_SIGNAL_RECOVERY=1',
    'HEADER_SEARCH_PATHS' => '$(inherited) "${PODS_TARGET_SRCROOT}/native" "${PODS_TARGET_SRCROOT}/native/generated" "${PODS_TARGET_SRCROOT}/native/wasm2c"'
  }
end
