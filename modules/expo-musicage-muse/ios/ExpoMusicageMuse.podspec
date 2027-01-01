Pod::Spec.new do |s|
  s.name           = 'ExpoMusicageMuse'
  s.version        = '0.1.0'
  s.summary        = 'Muse connection for MUSICAGE: pairing over Bluetooth and text chat'
  s.description    = 'Pairs with the Muse app on another iPhone and exchanges text with Muse. Parts adapted from the Muse Gadget SDK (Apache-2.0, see LICENSE).'
  s.author         = 'MUSICAGE'
  s.homepage       = 'https://example.invalid/musicage'
  s.license        = { :type => 'Apache-2.0', :file => 'LICENSE' }
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { :git => 'https://example.invalid/musicage/expo-musicage-muse.git', :tag => s.version.to_s }
  s.source_files   = '*.swift'
  s.dependency     'ExpoModulesCore'
  s.frameworks     = 'CoreBluetooth', 'CryptoKit', 'Security', 'UIKit'
end
