import LaunchDarklyOtel
import Foundation

struct CPUUsageReport {
    let minUsagePercent: Double
    let maxUsagePercent: Double
    let averageUsagePercent: Double
    let durationSeconds: TimeInterval
}
