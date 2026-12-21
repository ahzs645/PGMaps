cmake_minimum_required(VERSION 3.22.1)
project(pgmaps_cable_layout C)

# The cable-layout engine as C: the browser's cable_layout.wasm translated by wasm2c
# (../native/generated, committed; scripts/generate-cable-wasm2c.mjs), wasm2c's runtime
# (../native/wasm2c, Apache-2.0) and the interface the JNI glue calls. The NDK compiles it: no
# Rust, no prebuilt library. Laid out as T3 Code's t3-highlights module builds its wasm2c code.
set(NATIVE_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../native")

add_library(pgmaps_cable_layout SHARED
  src/main/cpp/cable_layout_jni.c
  "${NATIVE_ROOT}/pgmaps_cable_layout.c"
  "${NATIVE_ROOT}/generated/cable_layout_wasm.c"
  "${NATIVE_ROOT}/wasm2c/wasm-rt-impl.c"
  "${NATIVE_ROOT}/wasm2c/wasm-rt-mem-impl.c"
)

target_include_directories(pgmaps_cable_layout PRIVATE
  "${NATIVE_ROOT}" "${NATIVE_ROOT}/generated" "${NATIVE_ROOT}/wasm2c")

# C11 keeps wasm2c's trap buffer and call depth thread-local. Bounds checks, no guard pages and no
# signal handlers: nothing that competes with ART's, and a trap is a return.
set_target_properties(pgmaps_cable_layout PROPERTIES C_STANDARD 11 C_STANDARD_REQUIRED ON)
target_compile_definitions(pgmaps_cable_layout PRIVATE
  WASM_RT_USE_MMAP=0 WASM_RT_MEMCHECK_BOUNDS_CHECK=1 WASM_RT_SKIP_SIGNAL_RECOVERY=1)

# Optimised in Debug builds too, with no floating-point contraction, so every multiply and add
# rounds as the WebAssembly's does.
target_compile_options(pgmaps_cable_layout PRIVATE -O2 -ffp-contract=off)

# 16 KB pages, which Google Play requires of native libraries for Android 15 devices.
target_link_options(pgmaps_cable_layout PRIVATE "-Wl,-z,common-page-size=16384" "-Wl,-z,max-page-size=16384")
target_link_libraries(pgmaps_cable_layout log m)
