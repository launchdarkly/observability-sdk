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

  # CocoaPods trunk is read-only (0.57.2 is the last pod release), so the native SDK comes from
  # Swift Package Manager. React Native's spm_dependency adds the package to the Pods project and
  # links its products into this pod during `react_native_post_install`.
  unless defined?(spm_dependency)
    raise "LDObservabilityReactNative needs React Native 0.75 or later (spm_dependency) to install the LaunchDarkly iOS SDK through Swift Package Manager."
  end
  spm_dependency(s,
    url: "https://github.com/launchdarkly/swift-launchdarkly-observability.git",
    requirement: { kind: "upToNextMinorVersion", minimumVersion: "0.58.0" },
    products: ["LaunchDarklyObservability", "LaunchDarklySessionReplay"]
  )
  require_relative "ios/cocoapods/spm_static_library"

  install_modules_dependencies(s)

  # Run from the session replay example-legacy app, which opts in with `:testspecs => ['Tests']`.
  # Hosted because the native SDK needs a running UIApplication.
  s.test_spec 'Tests' do |test_spec|
    test_spec.source_files = "ios/Tests/**/*.swift"
    test_spec.requires_app_host = true
  end
end
