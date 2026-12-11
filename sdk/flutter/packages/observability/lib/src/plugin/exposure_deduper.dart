/// The most exposure keys tracked at once. Past this the least recently
/// recorded ones are evicted, bounding memory for an app that evaluates many
/// flags against many contexts.
const _maxTrackedExposures = 2000;

/// Remembers recently recorded flag exposures so that repeated evaluations
/// resolving to the same result do not record a new exposure within [window].
///
/// Flutter evaluates flags in Dart, so evaluations never reach the deduplication
/// the Android and iOS client SDKs apply in their own `DedupingHook`. This is
/// the Dart counterpart, and a port of the `ExposureDeduper` the web and React
/// Native SDKs share.
///
/// Deciding and recording are separate calls so that an exposure which was not
/// actually recorded — the pipeline is still booting, say — does not start a
/// window that suppresses the ones after it.
final class ExposureDeduper {
  /// Creates a deduper suppressing an identical exposure for [window]. A
  /// [window] of zero or less records every exposure.
  ExposureDeduper({required this.window});

  /// How long an identical exposure is suppressed before it is recorded again.
  final Duration window;

  /// When each tracked exposure was last recorded, in insertion order so the
  /// least recently recorded is evicted first.
  final _lastRecordedAt = <String, DateTime>{};

  /// Whether an exposure for [key] should be recorded, which it should unless
  /// the same one was recorded within [window].
  ///
  /// This only answers the question. Call [markRecorded] once the exposure has
  /// actually been recorded.
  bool shouldRecord(String key, {DateTime? now}) {
    if (window <= Duration.zero) {
      return true;
    }
    final last = _lastRecordedAt[key];
    return last == null ||
        !last.isAfter((now ?? DateTime.now()).subtract(window));
  }

  /// Starts a new window for [key], which has just been recorded.
  void markRecorded(String key, {DateTime? now}) {
    if (window <= Duration.zero) {
      return;
    }
    // Removed first so the key moves to the most recent end of the insertion
    // order, keeping eviction least-recently-recorded first.
    _lastRecordedAt.remove(key);
    _lastRecordedAt[key] = now ?? DateTime.now();

    while (_lastRecordedAt.length > _maxTrackedExposures) {
      _lastRecordedAt.remove(_lastRecordedAt.keys.first);
    }
  }

  /// Forgets every recorded exposure, so the next evaluation of each flag is
  /// recorded again. Called when the context changes after an identify.
  void reset() => _lastRecordedAt.clear();
}
