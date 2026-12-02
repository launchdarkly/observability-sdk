Pod::Spec.new do |s|
  s.name             = "LaunchDarklyObservability"
  s.version          = "0.58.0" # x-release-please-version
  s.summary          = "iOS Observability Plugin for LaunchDarkly."
  s.description      = <<-DESC
                        LaunchDarkly is the feature management platform that software teams use to build better software, faster.
                       DESC
  s.homepage         = "https://github.com/launchdarkly/swift-launchdarkly-observability"
  s.license          = { :type => "Apache License, Version 2.0", :file => "LICENSE.txt" }
  s.author           = { "LaunchDarkly" => "sdks@launchdarkly.com" }
  s.platforms        = { :ios => "15.0" }
  s.source           = { :git => "https://github.com/launchdarkly/swift-launchdarkly-observability.git",
                         :tag => s.version.to_s }
  s.swift_version    = "5.9"

  s.default_subspec  = 'LaunchDarklyObservability'

  s.pod_target_xcconfig = {
    'SWIFT_ACTIVE_COMPILATION_CONDITIONS' => '$(inherited) LD_COCOAPODS'
  }

  # --- LaunchDarklyObservability (main target) ---
  # CocoaPods builds the OTel pipeline and the instrumentation as one module (the
  # `import LaunchDarklyOtel` lines are compiled out under LD_COCOAPODS), so both source
  # trees belong to this subspec. Depend on the LaunchDarklyOtel pod instead for the
  # pipeline on its own, without the instrumentation.
  s.subspec "LaunchDarklyObservability" do |ss|
    ss.source_files = [
      "Sources/LaunchDarklyOtel/**/*.{swift,h,m}",
      "Sources/LaunchDarklyObservability/**/*.{swift,h,m}",
      "Sources/ObjCBridge/**/*.{h,m}"
    ]
    ss.public_header_files = "Sources/ObjCBridge/*.h"
    ss.dependency "LaunchDarklyObservability/Common"
    ss.dependency "LaunchDarklyObservability/JSONExporters"
    ss.dependency "LaunchDarklyObservability/URLSessionInstrumentation"
    ss.dependency "LaunchDarklyObservability/SDKResourceExtension"
    ss.dependency "LaunchDarklyObservability/OpenTelemetry"
    ss.dependency 'LaunchDarkly', '~> 11.8', '>= 11.8.1'
  end

  # Common sources + LaunchDarkly SDK dependency (used by GraphQLClient's ld_gzip)
  s.subspec "Common" do |ss|
    ss.source_files = "Sources/Common/**/*.{swift,h,m}"
    ss.dependency 'LaunchDarkly', '~> 11.8', '>= 11.8.1'
  end

  # JSONExporters subspec — OTLP/JSON wire-format models and adapters
  s.subspec "JSONExporters" do |ss|
    ss.source_files = "Sources/OpenTelemetry/JSONExporters/**/*.{swift,h,m}"
    ss.dependency 'OpenTelemetry-Swift-Api', '~> 2.5'
    ss.dependency 'OpenTelemetry-Swift-Sdk', '~> 2.5'
  end

  # NetworkStatus subspec
  s.subspec "NetworkStatus" do |ss|
    ss.source_files = "Sources/OpenTelemetry/Instrumentation/NetworkStatus/**/*.{swift,h,m}"
    ss.dependency 'OpenTelemetry-Swift-Api', '~> 2.5'
    ss.frameworks = 'CoreTelephony'
  end

  # URLSessionInstrumentation subspec
  s.subspec "URLSessionInstrumentation" do |ss|
    ss.source_files = "Sources/OpenTelemetry/Instrumentation/URLSession/**/*.{swift,h,m}"
    ss.dependency 'OpenTelemetry-Swift-Sdk', '~> 2.5'
    ss.dependency "LaunchDarklyObservability/NetworkStatus"
  end

  # SDKResourceExtension subspec
  s.subspec "SDKResourceExtension" do |ss|
    ss.source_files = "Sources/OpenTelemetry/Instrumentation/SDKResourceExtension/**/*.{swift,h,m}"
    ss.exclude_files = "Sources/OpenTelemetry/Instrumentation/SDKResourceExtension/README.md"
    ss.dependency "LaunchDarklyObservability/OpenTelemetry"
  end

  # OpenTelemetry API + SDK
  s.subspec 'OpenTelemetry' do |ss|
    ss.dependency 'OpenTelemetry-Swift-Api', '~> 2.5'
    ss.dependency 'OpenTelemetry-Swift-Sdk', '~> 2.5'
  end
end
