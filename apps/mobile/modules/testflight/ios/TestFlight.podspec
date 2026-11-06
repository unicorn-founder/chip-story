Pod::Spec.new do |s|
  s.name           = 'TestFlight'
  s.version        = '1.0.0'
  s.summary        = 'Tells a TestFlight build from an App Store one'
  s.author         = ''
  s.homepage       = 'https://chipsstory.com'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.swift'
end
