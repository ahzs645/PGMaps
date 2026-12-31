Pod::Spec.new do |s|
  s.name = 'PGMapsFieldPdf'
  s.version = '0.1.0'
  s.summary = 'Draw an offline field map from a local PDF viewport.'
  s.license = 'MIT'
  s.author = 'PGMaps'
  s.homepage = 'https://github.com/ahzs645/PGMaps'
  s.source = { git: 'https://github.com/ahzs645/PGMaps.git' }
  s.platforms = { :ios => '16.4' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = 'ios/*.swift'
end
