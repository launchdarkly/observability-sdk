import 'package:flutter_test/flutter_test.dart';
import 'package:launchdarkly_flutter_observability/src/plugin/exposure_deduper.dart';

/// The window bookkeeping on its own, driven by an explicit clock. How the hook
/// uses it is covered by `flag_exposure_dedupe_test.dart`.
void main() {
  final start = DateTime.utc(2026);

  test('suppresses an identical exposure until the window has passed', () {
    final deduper = ExposureDeduper(window: const Duration(minutes: 10));

    expect(deduper.shouldRecord('flag', now: start), isTrue);
    deduper.markRecorded('flag', now: start);

    expect(
      deduper.shouldRecord(
        'flag',
        now: start.add(const Duration(minutes: 10) - Duration(microseconds: 1)),
      ),
      isFalse,
    );
    expect(
      deduper.shouldRecord('flag', now: start.add(const Duration(minutes: 10))),
      isTrue,
    );
  });

  test('tracks each exposure separately', () {
    final deduper = ExposureDeduper(window: const Duration(minutes: 10));
    deduper.markRecorded('flag|true', now: start);

    expect(deduper.shouldRecord('flag|false', now: start), isTrue);
  });

  test('only starts a window once an exposure is marked as recorded', () {
    final deduper = ExposureDeduper(window: const Duration(minutes: 10));

    expect(deduper.shouldRecord('flag', now: start), isTrue);
    expect(deduper.shouldRecord('flag', now: start), isTrue);
  });

  test('records every exposure when the window is zero or negative', () {
    for (final window in [Duration.zero, const Duration(minutes: -1)]) {
      final deduper = ExposureDeduper(window: window);
      deduper.markRecorded('flag', now: start);

      expect(deduper.shouldRecord('flag', now: start), isTrue, reason: '$window');
    }
  });

  test('reset forgets what was recorded', () {
    final deduper = ExposureDeduper(window: const Duration(minutes: 10));
    deduper.markRecorded('flag', now: start);

    deduper.reset();

    expect(deduper.shouldRecord('flag', now: start), isTrue);
  });

  test('evicts the least recently recorded exposure past the cap', () {
    final deduper = ExposureDeduper(window: const Duration(minutes: 10));
    for (var i = 0; i < 2000; i++) {
      deduper.markRecorded('flag-$i', now: start);
    }
    // Re-recording the oldest makes it the most recent, so the one after it is
    // evicted instead.
    deduper.markRecorded('flag-0', now: start);
    deduper.markRecorded('one-too-many', now: start);

    expect(deduper.shouldRecord('flag-1', now: start), isTrue);
    expect(deduper.shouldRecord('flag-0', now: start), isFalse);
    expect(deduper.shouldRecord('one-too-many', now: start), isFalse);
  });
}
