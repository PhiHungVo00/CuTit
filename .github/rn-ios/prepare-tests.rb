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
