require 'xcodeproj'

# Tạo đích XCUITest ngay trên runner. Project phát hành chỉ có đích App.
project = Xcodeproj::Project.open('App.xcodeproj')
app = project.targets.find { |target| target.name == 'App' }
tests = project.new_target(:ui_test_bundle, 'ScreenshotTests', :ios, '14.0')
tests.add_dependency(app)
tests.add_file_references([project.main_group.new_file(File.expand_path(ARGV.fetch(0)))])
tests.build_configurations.each do |configuration|
  configuration.build_settings.merge!(
    'GENERATE_INFOPLIST_FILE' => 'YES',
    'PRODUCT_BUNDLE_IDENTIFIER' => 'vn.edu.uit.becutit.screenshots',
    'PRODUCT_NAME' => '$(TARGET_NAME)',
    'SWIFT_VERSION' => '5.0',
    'TARGETED_DEVICE_FAMILY' => '1,2',
    'TEST_TARGET_NAME' => app.name
  )
end
project.save

scheme = Xcodeproj::XCScheme.new
scheme.configure_with_targets(app, tests)
scheme.save_as(project.path, 'ScreenshotTests', true)
