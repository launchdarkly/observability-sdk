require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "LDObservabilityReactNative"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = package["homepage"]
  s.license      = package["license"]
  s.authors      = package["author"]

  s.platforms    = { :ios => min_ios_version_supported }
  s.source       = { :git => "https://github.com/launchdarkly/observability-sdk.git", :tag => "#{s.version}" }

  s.source_files = "ios/**/*.{h,m,mm,swift,cpp}"
  s.exclude_files = "ios/Tests/**/*"
  s.private_header_files = "ios/**/*.h"

  # Mixing Swift and Objective-C++ in one pod requires the pod to define its own
  # Clang module so the Swift compiler emits the `-Swift.h` interop header that
  # LDObservabilityReactNative.mm imports.
  s.pod_target_xcconfig = {
    "DEFINES_MODULE" => "YES"
  }

  # CocoaPods trunk is frozen at 0.57.2; keep in step with the Flutter plugin's pin.
  s.dependency 'LaunchDarklyObservability', '~> 0.57.2'
  s.dependency 'LaunchDarklySessionReplay', '~> 0.57.2'

  install_modules_dependencies(s)

  # Run from the session replay example-legacy app, which opts in with `:testspecs => ['Tests']`.
  # Hosted because the native SDK needs a running UIApplication.
  s.test_spec 'Tests' do |test_spec|
    test_spec.source_files = "ios/Tests/**/*.swift"
    test_spec.requires_app_host = true
  end
end
