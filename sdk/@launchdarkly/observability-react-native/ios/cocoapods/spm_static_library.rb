# Lets the LDObservabilityReactNative pod link the LaunchDarkly Swift package, whichever way the app
# builds pods (static library, static framework or dynamic framework). React Native 0.88's
# scripts/cocoapods/spm.rb does the same for static libraries only; earlier versions do neither.
#
# Xcode copies the module map of the package's C targets (SessionReplayC) both into the shared
# products directory and into the pod's own CONFIGURATION_BUILD_DIR. Both copies are visible to
# clang, which fails with "redefinition of module 'SessionReplayC'". Building the pod straight into
# the shared products directory makes the two paths the same file. The pod's module map or
# framework moves with it, so the xcconfigs and embed-frameworks scripts that point into the pod's
# build directory are rewritten. (The embed phase's input file lists are written after
# post_install and keep the old path; Xcode only uses them for dependency analysis.)
module LDObservabilityReactNativeSPM
  POD_NAME = 'LDObservabilityReactNative'
  POD_BUILD_PATH = %r{(\$\{(?:PODS_CONFIGURATION_BUILD_DIR|BUILT_PRODUCTS_DIR)\})/#{POD_NAME}/#{POD_NAME}\.(modulemap|framework)}
  SUPPORT_FILES = ['*.xcconfig', '*-frameworks.sh']

  module PostInstall
    def apply_on_post_install(installer)
      super
      LDObservabilityReactNativeSPM.build_into_shared_products_dir(installer)
    end
  end

  def self.install
    return unless defined?(SPMManager)
    return if SPMManager.ancestors.include?(PostInstall)

    SPMManager.prepend(PostInstall)
  end

  def self.build_into_shared_products_dir(installer)
    pod_target = installer.pod_targets.find { |t| t.name == POD_NAME }
    target = installer.pods_project.targets.find { |t| t.name == POD_NAME }
    return unless pod_target && target

    ::Pod::UI.puts "[SPM] Building #{POD_NAME} into the shared products dir to avoid duplicate module maps"
    target.build_configurations.each do |config|
      config.build_settings['CONFIGURATION_BUILD_DIR'] = '${PODS_CONFIGURATION_BUILD_DIR}'
    end

    # Aggregate xcconfigs must be changed in memory: React Native's later post-install steps save
    # the same Config objects again and would overwrite an edit made to the file.
    installer.aggregate_targets.each do |aggregate_target|
      aggregate_target.xcconfigs.each do |config_name, xcconfig|
        changed = false
        xcconfig.attributes.each do |key, value|
          updated = rewrite(value)
          next if updated == value

          xcconfig.attributes[key] = updated
          changed = true
        end
        xcconfig.save_as(aggregate_target.xcconfig_path(config_name)) if changed
      end
    end

    # Everything else was written before post_install and isn't saved again.
    support_dirs = installer.aggregate_targets.map(&:support_files_dir) + [pod_target.support_files_dir]
    support_dirs.uniq.each do |dir|
      SUPPORT_FILES.flat_map { |pattern| Dir.glob(File.join(dir, pattern)) }.each do |path|
        contents = File.read(path)
        updated = rewrite(contents)
        File.write(path, updated) if updated != contents
      end
    end
  end

  def self.rewrite(value)
    return value unless value.is_a?(String)

    value.gsub(POD_BUILD_PATH) { "#{Regexp.last_match(1)}/#{POD_NAME}.#{Regexp.last_match(2)}" }
  end
end

LDObservabilityReactNativeSPM.install
