package com.launchdarkly.observability.reactnative

import android.app.Activity
import android.app.Application
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import android.util.Log
import java.util.concurrent.Executors
import com.launchdarkly.observability.BuildConfig as ObservabilityBuildConfig
import com.launchdarkly.observability.bridge.AttributeConverter
import com.launchdarkly.observability.bridge.LDObserveBridge
import com.launchdarkly.observability.context.LDObserveContext
import com.launchdarkly.observability.interfaces.Metric
import com.launchdarkly.observability.replay.SessionReplayStartResult
import com.launchdarkly.observability.sdk.LDObserve
import com.launchdarkly.observability.sdk.LDReplay

/**
 * Process-wide owner of the native observability + session replay stack.
 *
 * Ported from the Flutter plugin's `LDNativeApiImpl.kt`. The state lives in an `object` so it
 * outlives the React Native instance: a JS reload creates a new module, but the native SDK keeps
 * running and the next `start` reports `alreadyStarted` instead of initializing twice.
 */
internal object NativeObservability {
    private const val TAG = "LDObservabilityRN"

    data class StartResult(
        val nativeVersion: String,
        val sessionId: String?,
        val alreadyStarted: Boolean,
    )

    private val mainHandler by lazy { Handler(Looper.getMainLooper()) }

    // Flushes block (the metrics reader is joined for up to 5 s), so they never run on the main thread.
    private val flushExecutor by lazy { Executors.newSingleThreadExecutor() }

    // Only written on the main thread; read from any thread.
    @Volatile
    private var started = false

    @Volatile
    private var replayInstalled = false

    val nativeVersion: String
        get() = ObservabilityBuildConfig.OBSERVABILITY_SDK_VERSION

    fun sessionId(): String? = LDObserve.context?.sessionManager?.getSessionId()

    fun start(
        application: Application,
        currentActivity: () -> Activity?,
        mobileKey: String,
        observability: Map<String, Any?>,
        replay: Map<String, Any?>?,
        sdkVersion: String,
        callback: (Result<StartResult>) -> Unit,
    ) {
        // `LDObserve.init` builds OpenTelemetryRum, which requires the main thread. Posting through
        // the main looper also serializes concurrent starts.
        mainHandler.post {
            if (started) {
                callback(Result.success(StartResult(nativeVersion, sessionId(), alreadyStarted = true)))
                return@post
            }
            val result = runCatching {
                val ldContext = LDObserveContext.builder(LDObserveContext.DEFAULT_KIND, "react-native-user-key")
                    .anonymous(true)
                    .build()
                LDObserve.init(
                    application = application,
                    mobileKey = mobileKey,
                    ldContext = ldContext,
                    observability = BridgeOptions.observabilityOptions(
                        observability,
                        sdkVersion,
                        hostAppVersion(application),
                    ),
                    replay = replay?.let { BridgeOptions.replayOptions(it) },
                )
                started = true
                replayInstalled = replay != null
                // React Native usually starts after the host Activity started, so session replay
                // missed its lifecycle callbacks (touch capture and the first screen view).
                // Read the activity here, on the main thread right after init: an activity that
                // resumes later reaches replay's callbacks, and one that resumed while this start
                // was queued is already current. Read earlier, on the module thread, it could be
                // null yet resume before init and be missed both ways.
                // The SDK is already running, so a failure here must not fail the start: JS would
                // fall back to its own exporters and deliver everything twice.
                val activity = if (replayInstalled) currentActivity() else null
                if (activity != null) {
                    runCatching { LDReplay.registerActivity(activity) }
                        .onFailure { Log.w(TAG, "registering the current activity with session replay failed", it) }
                }
                StartResult(nativeVersion, sessionId(), alreadyStarted = false)
            }
            result.exceptionOrNull()?.let { Log.e(TAG, "start failed", it) }
            callback(result)
        }
    }

    // Re-creates each JS span on the native tracer so the native pipeline stamps `session.id`,
    // samples, batches, and delivers it.
    fun exportSpans(spans: List<Map<String, Any?>>) {
        val tracer = LDObserveBridge.getKotlinTracer() ?: return
        for (span in spans) {
            val start = (span["startTimeSeconds"] as? Number)?.toDouble() ?: 0.0
            val builder = tracer.spanBuilder(
                span["name"] as? String ?: "",
                start,
                span["traceId"] as? String ?: "",
                span["spanId"] as? String ?: "",
                span["parentSpanId"] as? String ?: "",
            )
            val attributes = BridgeValues.normalizeMap(span.mapValue("attributes"))
            if (attributes.isNotEmpty()) builder.setAttributes(attributes)

            (span["events"] as? List<*>)?.forEach { raw ->
                @Suppress("UNCHECKED_CAST")
                val event = raw as? Map<String, Any?> ?: return@forEach
                val name = event["name"] as? String ?: ""
                val eventAttributes = BridgeValues.normalizeMap(event.mapValue("attributes"))
                if (eventAttributes.isEmpty()) {
                    builder.addEvent(name)
                } else {
                    builder.addEvent(name, eventAttributes)
                }
            }

            val status = (span["statusCode"] as? Number)?.toInt() ?: 0
            if (status != 0) builder.setStatus(status)

            builder.end((span["endTimeSeconds"] as? Number)?.toDouble() ?: start)
        }
    }

    fun recordLog(log: Map<String, Any?>) {
        val logger = LDObserveBridge.getKotlinLogger() ?: return
        logger.recordLog(
            log["message"] as? String ?: "",
            (log["severityNumber"] as? Number)?.toInt() ?: 9,
            (log["traceId"] as? String)?.takeIf { it.isNotEmpty() },
            (log["spanId"] as? String)?.takeIf { it.isNotEmpty() },
            log["isInternal"] as? Boolean ?: false,
            BridgeValues.normalizeMap(log.mapValue("attributes")),
        )
    }

    fun recordMetric(metric: Map<String, Any?>) {
        val name = metric["name"] as? String ?: return
        val value = (metric["value"] as? Number)?.toDouble() ?: return
        val nativeMetric = Metric(
            name = name,
            value = value,
            attributes = AttributeConverter.convert(BridgeValues.normalizeMap(metric.mapValue("attributes"))),
        )
        when (metric["kind"] as? String) {
            "count" -> LDObserve.recordCount(nativeMetric)
            "incr" -> LDObserve.recordIncr(nativeMetric)
            "histogram" -> LDObserve.recordHistogram(nativeMetric)
            "upDownCounter" -> LDObserve.recordUpDownCounter(nativeMetric)
            else -> LDObserve.recordMetric(nativeMetric)
        }
    }

    // Native `track` emits the `track` span and the Session Replay `Track` timeline event, which
    // is why JS routes track here instead of through exportSpans. It is posted to the main thread
    // like screen views and clicks so the replay timeline keeps the order JS sent them in.
    fun track(event: Map<String, Any?>) {
        val key = event["key"] as? String ?: return
        mainHandler.post {
            LDObserveBridge.track(
                key,
                event.mapOrNull("data")?.let { BridgeValues.normalizeMap(it) },
                (event["metricValue"] as? Number)?.toDouble(),
                event.mapOrNull("contextKeys")?.let { BridgeValues.stringMap(it) },
                event["traceId"] as? String,
                event["parentSpanId"] as? String,
            )
        }
    }

    fun identify(
        contextKeys: Map<String, String>,
        canonicalKey: String,
        completed: Boolean,
        observabilityHook: Boolean,
    ) {
        mainHandler.post {
            runCatching {
                if (observabilityHook) {
                    LDObserveBridge.getObservabilityHookProxy()
                        ?.afterIdentify(contextKeys, canonicalKey, completed)
                }
                LDReplay.hookProxy?.afterIdentify(contextKeys, canonicalKey, completed)
            }.exceptionOrNull()?.let { Log.e(TAG, "identify failed", it) }
        }
    }

    fun trackScreenView(view: Map<String, Any?>) {
        val name = view["name"] as? String ?: return
        mainHandler.post {
            LDObserve.trackScreenView(
                name,
                view["screenClass"] as? String,
                view["screenId"] as? String,
                view["category"] as? String,
                view.mapOrNull("properties")?.let { BridgeValues.normalizeMap(it) },
            )
        }
    }

    fun trackClick(click: Map<String, Any?>) {
        mainHandler.post {
            LDObserve.trackClick(
                id = click["id"] as? String,
                tag = click["tag"] as? String,
                classname = click["classname"] as? String,
                text = click["text"] as? String,
                xpath = click["xpath"] as? String,
                screenId = click["screenId"] as? String,
                x = (click["x"] as? Number)?.toInt(),
                y = (click["y"] as? Number)?.toInt(),
                timestampMillis = (click["timestampMillis"] as? Number)?.toLong(),
                properties = click.mapOrNull("properties")?.let { BridgeValues.normalizeMap(it) },
            )
        }
    }

    /** Starts recording regardless of the configured `isEnabled`; still honors sampling. */
    fun startSessionReplay(callback: (Result<Unit>) -> Unit) {
        mainHandler.post {
            val outcome = runCatching { LDReplay.start(ignoreSampling = false) }
            callback(outcome.mapCatching { result ->
                when (result) {
                    SessionReplayStartResult.STARTED,
                    SessionReplayStartResult.ALREADY_STARTED,
                    // A legitimate outcome of honoring sampleRate, not a failure.
                    SessionReplayStartResult.SAMPLED_OUT -> Unit
                    SessionReplayStartResult.UNAVAILABLE -> throw IllegalStateException(
                        "Session replay is unavailable; start observability with session replay options first."
                    )
                    SessionReplayStartResult.UNRECOVERABLE_ERROR -> throw IllegalStateException(
                        "LaunchDarkly refused session replay for this launch; it is retried on the next launch."
                    )
                }
            })
        }
    }

    fun stopSessionReplay(callback: (Result<Unit>) -> Unit) {
        mainHandler.post { callback(runCatching { LDReplay.stop() }) }
    }

    fun flush(callback: (Result<Unit>) -> Unit) {
        afterMainWork {
            callback(runCatching {
                LDObserve.flush()
                LDReplay.flush()
            })
        }
    }

    // Session replay is the only native component with a teardown; the observability SDK keeps
    // its automatic instrumentation running, matching Flutter.
    fun shutdown(callback: (Result<Unit>) -> Unit) {
        mainHandler.post {
            val stopped = runCatching { LDReplay.stop() }
            flushExecutor.execute {
                callback(stopped.mapCatching {
                    LDReplay.flush()
                    LDObserve.flush()
                })
            }
        }
    }

    // Runs [block] off the main thread, after the work already posted there (track, screen views,
    // clicks, identify), so a flush includes the events JS sent before it.
    private fun afterMainWork(block: () -> Unit) {
        mainHandler.post { flushExecutor.execute(block) }
    }

    private fun hostAppVersion(application: Application): String = try {
        @Suppress("DEPRECATION")
        application.packageManager
            .getPackageInfo(application.packageName, 0)
            .versionName
            .orEmpty()
    } catch (e: PackageManager.NameNotFoundException) {
        ""
    }

    @Suppress("UNCHECKED_CAST")
    private fun Map<String, Any?>.mapOrNull(key: String): Map<String, Any?>? =
        this[key] as? Map<String, Any?>

    private fun Map<String, Any?>.mapValue(key: String): Map<String, Any?> =
        mapOrNull(key) ?: emptyMap()
}
