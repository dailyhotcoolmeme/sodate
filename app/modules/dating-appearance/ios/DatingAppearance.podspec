Pod::Spec.new do |s|
  s.name = 'DatingAppearance'
  s.version = '1.0.0'
  s.summary = 'Persist the selected appearance for the next native launch.'
  s.description = s.summary
  s.license = 'MIT'
  s.author = 'Ourmine'
  s.homepage = 'https://moitbiz.com'
  s.platforms = { :ios => '15.1' }
  s.swift_version = '5.9'
  s.source = { :git => 'https://github.com/dailyhotcoolmeme/sodate.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
