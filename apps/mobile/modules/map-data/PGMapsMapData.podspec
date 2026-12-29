Pod::Spec.new do |s|
  s.name = 'PGMapsMapData'
  s.version = '0.1.0'
  s.summary = 'Off-thread decompression of public map data.'
  s.license = 'MIT'
  s.author = 'PGMaps'
  s.homepage = 'https://github.com/ahzs645/PGMaps'
  s.source = { git: 'https://github.com/ahzs645/PGMaps.git' }
  s.platforms = { :ios => '16.4' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.libraries = 'z'
  s.dependency 'ExpoModulesCore'
  s.source_files = 'ios/*.swift'
end
