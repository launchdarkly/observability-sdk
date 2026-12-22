# Used by the Podfiles of both example apps.
#
# React Native 0.78's spm_dependency only takes remote URLs, so swap the package reference it added
# for a local one.
def use_local_swift_sdk(installer, path)
  project = installer.pods_project
  remote = project.root_object.package_references.find do |ref|
    ref.isa == 'XCRemoteSwiftPackageReference' && ref.repositoryURL.include?('swift-launchdarkly-observability')
  end
  return unless remote

  local = project.new(Xcodeproj::Project::Object::XCLocalSwiftPackageReference)
  local.relative_path = Pathname.new(path).relative_path_from(Pathname.new(project.project_dir)).to_s
  project.root_object.package_references << local
  project.native_targets.each do |target|
    target.package_product_dependencies.each do |dependency|
      dependency.package = local if dependency.package == remote
    end
  end
  project.root_object.package_references.delete(remote)
  remote.remove_from_project
  Pod::UI.puts "[SPM] Using the in-repo iOS SDK at #{path}"
end
