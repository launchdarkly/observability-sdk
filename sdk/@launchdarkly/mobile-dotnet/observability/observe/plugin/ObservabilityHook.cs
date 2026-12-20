using System.Collections.Immutable;
using LaunchDarkly.Sdk;
using LaunchDarkly.Sdk.Client.Hooks;
using LaunchDarkly.Sdk.Json;
using LaunchDarkly.SessionReplay;

namespace LaunchDarkly.Observability
{
    using SeriesData = ImmutableDictionary<string, object>;

    /// <summary>
    /// Hook that delegates evaluation and identify calls to the native
    /// ObservabilityHookImplementation (via NativeHookExporter) on iOS,
    /// and is a no-op on other platforms.
    /// </summary>
    internal sealed class ObservabilityHook : Hook
    {
        private readonly ObservabilityService _observabilityService;

        /// <summary>
        /// Collapses repeated evaluations resolving to the same result, which the Android and iOS
        /// client SDKs do for native evaluations in their own DedupingHook.
        /// </summary>
        private readonly ExposureDeduper _exposures;

        private NativeObservabilityHookExporter? _nativeHookExporter;
        private bool _nativeHookExporterResolved;

        internal ObservabilityHook(ObservabilityService observabilityService)
            : base("LaunchDarkly.Observability")
        {
            _observabilityService = observabilityService;
            _exposures = new ExposureDeduper(observabilityService.Options.FlagExposureDedupeWindow);
        }

        private NativeObservabilityHookExporter? NativeHookExporter
        {
            get
            {
                if (!_nativeHookExporterResolved)
                {
                    _nativeHookExporter = _observabilityService.GetNativeHookExporter();
                    _nativeHookExporterResolved = true;
                }
                return _nativeHookExporter;
            }
        }

        /// <summary>
        /// Records the evaluation, unless the same result was already recorded within the dedupe
        /// window.
        /// </summary>
        /// <remarks>
        /// Both native stages run here rather than one in <c>BeforeEvaluation</c>, because
        /// the result an exposure is deduplicated by is only known once the evaluation has run, and
        /// a suppressed evaluation should open no span natively. The span therefore no longer spans
        /// the evaluation itself, which for a local flag read was microseconds.
        /// </remarks>
        public override SeriesData AfterEvaluation(EvaluationSeriesContext context, SeriesData data,
            EvaluationDetail<LdValue> detail)
        {
            var exporter = NativeHookExporter;
            if (exporter == null) return data;

            var exposure = ExposureKey(context, detail);
            if (!_exposures.ShouldRecord(exposure)) return data;

            data = exporter.AfterEvaluation(context, exporter.BeforeEvaluation(context, data), detail);
            _exposures.MarkRecorded(exposure);
            return data;
        }

        /// <summary>
        /// Identifies the result an evaluation resolved to, so that two evaluations agreeing on all
        /// of it are the same exposure. Mirrors the native SDKs' EvaluationExposureKey.
        /// </summary>
        private static string ExposureKey(EvaluationSeriesContext context,
            EvaluationDetail<LdValue> detail)
        {
            return string.Join("|",
                context.FlagKey,
                detail.Value.ToJsonString(),
                detail.VariationIndex?.ToString() ?? "",
                detail.Reason.ToString(),
                context.Context.FullyQualifiedKey);
        }

        public override SeriesData BeforeIdentify(IdentifySeriesContext context, SeriesData data)
        {
            if (NativeHookExporter != null)
            {
                data = NativeHookExporter.BeforeIdentify(context, data);
            }
            return data;
        }

        public override SeriesData AfterIdentify(IdentifySeriesContext context, SeriesData data,
            IdentifySeriesResult result)
        {
            if (result.Status == IdentifySeriesResult.IdentifySeriesStatus.Completed)
            {
                // The evaluations recorded so far describe an earlier context, so the first
                // evaluation of each flag after an identify is recorded again. A failed identify
                // leaves the context unchanged.
                _exposures.Reset();
            }

            if (NativeHookExporter != null)
            {
                data = NativeHookExporter.AfterIdentify(context, data, result);
            }
            return data;
        }
    }
}
