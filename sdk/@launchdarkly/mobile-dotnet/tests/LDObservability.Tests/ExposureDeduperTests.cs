using LaunchDarkly.Observability;
using Xunit;

namespace LDObservability.Tests;

/// <summary>
/// The window bookkeeping on its own, driven by an explicit clock. How the hook uses it needs the
/// native bridge, so it is not covered here.
/// </summary>
public class ExposureDeduperTests
{
    private static readonly DateTime Start = new(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
    private static readonly TimeSpan Window = TimeSpan.FromMinutes(10);

    [Fact]
    public void SuppressesAnIdenticalExposureUntilTheWindowHasPassed()
    {
        var deduper = new ExposureDeduper(Window);

        Assert.True(deduper.ShouldRecord("flag", Start));
        deduper.MarkRecorded("flag", Start);

        Assert.False(deduper.ShouldRecord("flag", Start + Window - TimeSpan.FromTicks(1)));
        Assert.True(deduper.ShouldRecord("flag", Start + Window));
    }

    [Fact]
    public void TracksEachExposureSeparately()
    {
        var deduper = new ExposureDeduper(Window);
        deduper.MarkRecorded("flag|true", Start);

        Assert.True(deduper.ShouldRecord("flag|false", Start));
    }

    [Fact]
    public void OnlyStartsAWindowOnceAnExposureIsMarkedAsRecorded()
    {
        var deduper = new ExposureDeduper(Window);

        Assert.True(deduper.ShouldRecord("flag", Start));
        Assert.True(deduper.ShouldRecord("flag", Start));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    public void RecordsEveryExposureWhenTheWindowIsZeroOrNegative(int windowMinutes)
    {
        var deduper = new ExposureDeduper(TimeSpan.FromMinutes(windowMinutes));
        deduper.MarkRecorded("flag", Start);

        Assert.True(deduper.ShouldRecord("flag", Start));
    }

    [Fact]
    public void ResetForgetsWhatWasRecorded()
    {
        var deduper = new ExposureDeduper(Window);
        deduper.MarkRecorded("flag", Start);

        deduper.Reset();

        Assert.True(deduper.ShouldRecord("flag", Start));
    }

    [Fact]
    public void EvictsExpiredExposuresPastTheCap()
    {
        var deduper = new ExposureDeduper(Window);
        for (var i = 0; i < 2000; i++) deduper.MarkRecorded($"flag-{i}", Start);

        // Past the cap, and a window later, every exposure above is expired anyway.
        var later = Start + Window;
        deduper.MarkRecorded("one-too-many", later);

        Assert.True(deduper.ShouldRecord("flag-0", later));
        Assert.False(deduper.ShouldRecord("one-too-many", later));
    }

    [Fact]
    public void EvictsTheOldestLiveExposurePastTheCap()
    {
        var deduper = new ExposureDeduper(Window);
        deduper.MarkRecorded("oldest", Start);
        for (var i = 0; i < 1999; i++) deduper.MarkRecorded($"flag-{i}", Start + TimeSpan.FromSeconds(1));

        deduper.MarkRecorded("one-too-many", Start + TimeSpan.FromSeconds(2));

        Assert.True(deduper.ShouldRecord("oldest", Start + TimeSpan.FromSeconds(2)));
        Assert.False(deduper.ShouldRecord("flag-0", Start + TimeSpan.FromSeconds(2)));
        Assert.False(deduper.ShouldRecord("one-too-many", Start + TimeSpan.FromSeconds(2)));
    }
}
