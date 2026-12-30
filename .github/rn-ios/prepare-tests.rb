require 'xcodeproj'

# Đích UI test được tạo tạm trên runner, không nằm trong ứng dụng phát hành.
project = Xcodeproj::Project.open('BeCuTit.xcodeproj')
app = project.targets.find { |target| target.name == 'BeCuTit' }
abort 'Missing RN app target' unless app

# Chỉ project tạm của CI, cấu hình Debug khi SDK là iPhone Simulator.
# Xcode tự tạo simulated entitlements và ký ad hoc trước khi chạy XCUITest.
entitlements = File.expand_path(ARGV.fetch(1))
abort 'Missing smoke Simulator entitlements' unless File.file?(entitlements)
debug = app.build_configurations.find { |configuration| configuration.name == 'Debug' }
abort 'Missing RN Debug configuration' unless debug
debug.build_settings.merge!(
  'CODE_SIGNING_ALLOWED[sdk=iphonesimulator*]' => 'YES',
  'CODE_SIGN_IDENTITY[sdk=iphonesimulator*]' => '-',
  'CODE_SIGN_ENTITLEMENTS[sdk=iphonesimulator*]' => entitlements
)
# Only the disposable Debug Simulator app can register the candidate native Live bridge.
# Release/physical registration remains deliberately disabled in the source until separate approval.
if ARGV.length == 6
  debug.build_settings['GCC_PREPROCESSOR_DEFINITIONS[sdk=iphonesimulator*]'] =
    ['$(inherited)', 'DEBUG=1', 'CUTIT_IOS_LIVE_MEDIA_CI=1']
end
tests = project.new_target(:ui_test_bundle, 'RnStartupTests', :ios, '15.1')
tests.add_dependency(app)
tests.add_file_references([project.main_group.new_file(File.expand_path(ARGV.fetch(0)))])
tests.build_configurations.each do |configuration|
  configuration.build_settings.merge!(
    'GENERATE_INFOPLIST_FILE' => 'YES',
    'PRODUCT_BUNDLE_IDENTIFIER' => 'vn.edu.uit.becutit.rn.startuptests',
    'PRODUCT_NAME' => '$(TARGET_NAME)',
    'SWIFT_VERSION' => '5.0',
    'TARGETED_DEVICE_FAMILY' => '1,2',
    'TEST_TARGET_NAME' => app.name
  )
end
project.save
scheme = Xcodeproj::XCScheme.new
scheme.configure_with_targets(app, tests)
scheme.save_as(project.path, 'RnStartupTests', true)

# Native social media unit fixture: separate hostless XCTest on Simulator only.
# Compile the exact same production helper source into the test bundle. It does
# not link RN, start the app, use Keychain credentials, or change the UI target.
if ARGV.length > 2
  abort 'Expected media XCTest and helper source paths' unless [4, 6].include?(ARGV.length)
  media_test = File.expand_path(ARGV.fetch(2))
  media_helper = File.expand_path(ARGV.fetch(3))
  abort 'Missing native media fixture/helper' unless File.file?(media_test) && File.file?(media_helper)
  helper_refs = project.files.select { |ref| ref.real_path.to_s == media_helper }
  abort 'Native helper must be the exact registered app source' unless helper_refs.size == 1 && app.source_build_phase.files_references.include?(helper_refs.first)
  media = project.new_target(:unit_test_bundle, 'RnSocialMediaTests', :ios, '15.1')
  media.add_file_references([project.main_group.new_file(media_test), helper_refs.first])
  media.build_configurations.each do |configuration|
    configuration.build_settings.merge!(
      'GENERATE_INFOPLIST_FILE' => 'YES',
      'PRODUCT_BUNDLE_IDENTIFIER' => 'vn.edu.uit.becutit.rn.socialmediatests',
      'PRODUCT_NAME' => '$(TARGET_NAME)',
      'CLANG_ENABLE_OBJC_ARC' => 'YES',
      'CLANG_ENABLE_MODULES' => 'YES',
      'TARGETED_DEVICE_FAMILY' => '1,2',
      'CODE_SIGNING_ALLOWED[sdk=iphonesimulator*]' => 'YES',
      'CODE_SIGN_IDENTITY[sdk=iphonesimulator*]' => '-',
      'FRAMEWORK_SEARCH_PATHS' => ['$(inherited)', '$(PLATFORM_DIR)/Developer/Library/Frameworks'],
      'OTHER_LDFLAGS' => ['$(inherited)', '-framework', 'XCTest', '-framework', 'Foundation', '-framework', 'UIKit', '-framework', 'AVFoundation', '-framework', 'Security'],
      'TEST_HOST' => '',
      'BUNDLE_LOADER' => ''
    )
  end
  project.save
  media_scheme = Xcodeproj::XCScheme.new
  media_scheme.configure_with_targets(nil, media)
  media_scheme.save_as(project.path, 'RnSocialMediaTests', true)
end

# Actual Live converter/player/JPEG fixture. No RN bridge, provider session, account, mic/camera
# hardware or fake app events; compile the exact registered helper into a hostless XCTest.
if ARGV.length == 6
  live_test = File.expand_path(ARGV.fetch(4))
  live_helper = File.expand_path(ARGV.fetch(5))
  abort 'Missing native Live fixture/helper' unless File.file?(live_test) && File.file?(live_helper)
  helper_refs = project.files.select { |ref| ref.real_path.to_s == live_helper }
  abort 'Live helper must be exact registered app source' unless helper_refs.size == 1 && app.source_build_phase.files_references.include?(helper_refs.first)
  live = project.new_target(:unit_test_bundle, 'RnLiveMediaTests', :ios, '15.1')
  live.add_file_references([project.main_group.new_file(live_test), helper_refs.first])
  live.build_configurations.each do |configuration|
    configuration.build_settings.merge!(
      'GENERATE_INFOPLIST_FILE' => 'YES',
      'PRODUCT_BUNDLE_IDENTIFIER' => 'vn.edu.uit.becutit.rn.livemediatests',
      'PRODUCT_NAME' => '$(TARGET_NAME)',
      'CLANG_ENABLE_OBJC_ARC' => 'YES',
      'CLANG_ENABLE_MODULES' => 'YES',
      'TARGETED_DEVICE_FAMILY' => '1,2',
      'CODE_SIGNING_ALLOWED[sdk=iphonesimulator*]' => 'YES',
      'CODE_SIGN_IDENTITY[sdk=iphonesimulator*]' => '-',
      'FRAMEWORK_SEARCH_PATHS' => ['$(inherited)', '$(PLATFORM_DIR)/Developer/Library/Frameworks'],
      'OTHER_LDFLAGS' => ['$(inherited)', '-framework', 'XCTest', '-framework', 'Foundation', '-framework', 'UIKit', '-framework', 'AVFoundation', '-framework', 'CoreImage', '-framework', 'CoreVideo', '-framework', 'ImageIO', '-framework', 'QuartzCore'],
      'TEST_HOST' => '',
      'BUNDLE_LOADER' => ''
    )
  end
  project.save
  live_scheme = Xcodeproj::XCScheme.new
  live_scheme.configure_with_targets(nil, live)
  live_scheme.save_as(project.path, 'RnLiveMediaTests', true)
end
