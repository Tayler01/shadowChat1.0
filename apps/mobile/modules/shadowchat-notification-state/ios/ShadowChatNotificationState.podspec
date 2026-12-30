Pod::Spec.new do |s|
  s.name = 'ShadowChatNotificationState'
  s.version = '1.0.0'
  s.summary = 'Scoped notification presentation preferences for ShadoChat extensions'
  s.license = { :type => 'MIT' }
  s.author = 'ShadoChat'
  s.homepage = 'https://shadochat.online'
  s.platforms = { :ios => '16.0' }
  s.source = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.dependency 'ExpoNotifications'
  s.source_files = '*.swift'
  s.swift_version = '5.9'
end
