using System;
using System.Collections.Generic;
using System.Linq;

namespace LaunchDarkly.Observability;

/// <summary>
/// Remembers recently recorded flag exposures so that repeated evaluations resolving to the same
/// result do not record a new exposure within the window.
/// </summary>
/// <remarks>
/// MAUI evaluates flags in the .NET client SDK, so evaluations never reach the deduplication the
/// Android and iOS client SDKs apply in their own <c>DedupingHook</c>. This is the managed
/// counterpart, and a port of the <c>ExposureDeduper</c> the web and React Native SDKs share.
/// Deciding and recording are separate calls so that an exposure which was not actually recorded
/// does not start a window that suppresses the ones after it.
/// </remarks>
internal sealed class ExposureDeduper
{
    /// <summary>
    /// The most exposures tracked at once. Past this the least recently recorded ones are evicted,
    /// bounding memory for an app that evaluates many flags against many contexts.
    /// </summary>
    private const int MaxTrackedExposures = 2000;

    private readonly object _lock = new();
    private readonly Dictionary<string, DateTime> _lastRecordedAt = new();
    private readonly TimeSpan _window;

    /// <param name="window">
    /// How long an identical exposure is suppressed. Zero or less records every exposure.
    /// </param>
    internal ExposureDeduper(TimeSpan window)
    {
        _window = window;
    }

    /// <summary>
    /// Whether an exposure for <paramref name="key"/> should be recorded, which it should unless the
    /// same one was recorded within the window. This only answers the question; call
    /// <see cref="MarkRecorded"/> once the exposure has actually been recorded.
    /// </summary>
    internal bool ShouldRecord(string key, DateTime? now = null)
    {
        if (_window <= TimeSpan.Zero) return true;

        lock (_lock)
        {
            return !_lastRecordedAt.TryGetValue(key, out var last) ||
                   last <= (now ?? DateTime.UtcNow) - _window;
        }
    }

    /// <summary>
    /// Starts a new window for <paramref name="key"/>, which has just been recorded.
    /// </summary>
    internal void MarkRecorded(string key, DateTime? now = null)
    {
        if (_window <= TimeSpan.Zero) return;

        lock (_lock)
        {
            var recordedAt = now ?? DateTime.UtcNow;
            _lastRecordedAt[key] = recordedAt;
            if (_lastRecordedAt.Count > MaxTrackedExposures) Evict(recordedAt);
        }
    }

    /// <summary>
    /// Forgets every recorded exposure, so the next evaluation of each flag is recorded again.
    /// Called when the context changes after an identify.
    /// </summary>
    internal void Reset()
    {
        lock (_lock) _lastRecordedAt.Clear();
    }

    /// <summary>
    /// Drops exposures until the cap is met, oldest first. Expired ones go first: they can no
    /// longer suppress anything.
    /// </summary>
    private void Evict(DateTime now)
    {
        foreach (var key in _lastRecordedAt.Where(e => e.Value <= now - _window)
                     .Select(e => e.Key).ToList())
        {
            _lastRecordedAt.Remove(key);
        }

        var excess = _lastRecordedAt.Count - MaxTrackedExposures;
        if (excess <= 0) return;

        foreach (var key in _lastRecordedAt.OrderBy(e => e.Value).Take(excess)
                     .Select(e => e.Key).ToList())
        {
            _lastRecordedAt.Remove(key);
        }
    }
}
