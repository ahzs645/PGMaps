require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

# The cable-layout crate's static library, built by `npm run native:cable` at the repository's
# root into CableLayoutNative.xcframework (git-ignored), with the crate's C header (cable_layout.h,
# a copy a test keeps equal to crates/cable-layout/include/cable_layout.h).
unless File.exist?(File.join(__dir__, 'CableLayoutNative.xcframework'))
  raise 'PGMapsCableLayout: CableLayoutNative.xcframework is missing. Run `npm run native:cable -- --ios` at the repository root (Rust 1.98.0 with rustup), then install pods again.'
end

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

  s.source_files = '*.{h,swift}'
  s.public_header_files = 'cable_layout.h'
  s.vendored_frameworks = 'CableLayoutNative.xcframework'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
