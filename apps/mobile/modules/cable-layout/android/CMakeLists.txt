cmake_minimum_required(VERSION 3.22.1)
project(pgmaps_cable_layout C)

# The crate's static library for this ABI (scripts/build-cable-native.mjs), and its C header,
# the copy under ios/ that a test keeps equal to crates/cable-layout/include/cable_layout.h.
set(CRATE_LIB "${CMAKE_CURRENT_SOURCE_DIR}/libs/${ANDROID_ABI}/libcable_layout.a")
if(NOT EXISTS "${CRATE_LIB}")
  message(FATAL_ERROR "Missing ${CRATE_LIB}: run `npm run native:cable -- --android` at the repository's root with ANDROID_NDK_HOME set.")
endif()

add_library(cable_layout_static STATIC IMPORTED)
set_target_properties(cable_layout_static PROPERTIES IMPORTED_LOCATION "${CRATE_LIB}")

add_library(pgmaps_cable_layout SHARED src/main/cpp/cable_layout_jni.c)
target_include_directories(pgmaps_cable_layout PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/../ios")
target_link_libraries(pgmaps_cable_layout cable_layout_static log dl m)
