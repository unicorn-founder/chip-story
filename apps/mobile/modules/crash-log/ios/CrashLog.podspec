Pod::Spec.new do |s|
  s.name           = 'CrashLog'
  s.version        = '1.0.0'
  s.summary        = 'Keeps why the app last died from an uncaught exception'
  s.author         = ''
  s.homepage       = 'https://chipsstory.com'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.{swift,h,m,mm}'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES', 'CLANG_CXX_LANGUAGE_STANDARD' => 'c++20' }
end
