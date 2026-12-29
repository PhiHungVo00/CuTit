require 'xcodeproj'

# Disposable hostless XCTest project; production app project is opened read-only
# to prove the ImageIO helper and shared asset directory are real registered inputs.
abort 'Usage: prepare-avatar-tests.rb APP_PROJECT TEST_PROJECT TEST_SOURCE' unless ARGV.length == 3
app_project, output, test_source = ARGV.map { |path| File.expand_path(path) }
abort 'Missing test fixture' unless File.file?(test_source)
original = Xcodeproj::Project.open(app_project)
app = original.targets.find { |t| t.name == 'BeCuTit' }
abort 'Missing RN app target' unless app

helper = app.source_build_phase.files_references.select { |ref| ref.real_path.basename.to_s == 'CuTitChibiAvatarIO.mm' }
bridge = app.source_build_phase.files_references.select { |ref| ref.real_path.basename.to_s == 'CuTitChibiAvatar.mm' }
assets = app.resources_build_phase.files_references.select { |ref| ref.name == 'avatar' && ref.last_known_file_type == 'folder' }
abort 'Production helper/bridge/resource must each be registered once' unless [helper, bridge, assets].all? { |refs| refs.size == 1 }
helper_path = helper.first.real_path.to_s
bridge_path = bridge.first.real_path.to_s
asset_path = assets.first.real_path.to_s
abort 'Missing registered sources or shared assets' unless File.file?(helper_path) && File.file?(bridge_path) &&
  File.directory?(asset_path) && Dir.glob(File.join(asset_path, '**', '*.webp')).size == 37
abort 'Bridge must use the production helper' unless File.read(bridge_path).include?('CuTitChibiAvatarRenderer')
abort 'Test project must be disposable' if File.exist?(output)

project = Xcodeproj::Project.new(output)
target = project.new_target(:unit_test_bundle, 'RnAvatarTests', :ios, '15.1')
target.add_file_references([
  project.main_group.new_file(test_source),
  project.main_group.new_file(helper_path)
])
asset_ref = project.main_group.new_file(asset_path)
asset_ref.explicit_file_type = nil
asset_ref.last_known_file_type = 'folder'
asset_ref.name = 'avatar'
target.resources_build_phase.add_file_reference(asset_ref)
target.build_configurations.each do |configuration|
  configuration.build_settings.merge!(
    'GENERATE_INFOPLIST_FILE' => 'YES',
    'PRODUCT_BUNDLE_IDENTIFIER' => 'vn.edu.uit.becutit.rn.avatartests',
    'PRODUCT_NAME' => '$(TARGET_NAME)',
    'CLANG_ENABLE_OBJC_ARC' => 'YES',
    'CLANG_ENABLE_MODULES' => 'YES',
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++20',
    'TARGETED_DEVICE_FAMILY' => '1,2',
    'CODE_SIGNING_ALLOWED[sdk=iphonesimulator*]' => 'YES',
    'CODE_SIGN_IDENTITY[sdk=iphonesimulator*]' => '-',
    'FRAMEWORK_SEARCH_PATHS' => ['$(inherited)', '$(PLATFORM_DIR)/Developer/Library/Frameworks'],
    'OTHER_LDFLAGS' => ['$(inherited)', '-framework', 'XCTest', '-framework', 'Foundation', '-framework', 'CoreGraphics', '-framework', 'ImageIO'],
    'TEST_HOST' => '',
    'BUNDLE_LOADER' => ''
  )
end
project.save
scheme = Xcodeproj::XCScheme.new
scheme.configure_with_targets(nil, target)
scheme.save_as(project.path, 'RnAvatarTests', true)
