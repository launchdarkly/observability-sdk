package com.launchdarkly.observability.reactnative

import android.app.Application
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.module.annotations.ReactModule

@ReactModule(name = LDObservabilityReactNativeModule.NAME)
class LDObservabilityReactNativeModule(reactContext: ReactApplicationContext) :
  NativeLDObservabilityReactNativeSpec(reactContext) {

  override fun getName(): String = NAME

  override fun start(
    mobileKey: String,
    sdkVersion: String,
    observability: ReadableMap,
    replay: ReadableMap?,
    promise: Promise
  ) {
    val key = mobileKey.trim()
    if (key.isEmpty()) {
      promise.reject("invalid_mobile_key", "Observability requires a non-empty mobile key.", null)
      return
    }
    val application = reactApplicationContext.applicationContext as? Application
    if (application == null) {
      promise.reject("start_failed", "Could not obtain the application context.", null)
      return
    }
    NativeObservability.start(
      application = application,
      currentActivity = { reactApplicationContext.getCurrentActivity() },
      mobileKey = key,
      observability = observability.toHashMap(),
      replay = replay?.toHashMap(),
      sdkVersion = sdkVersion,
    ) { result ->
      result.fold(
        onSuccess = {
          val map = Arguments.createMap()
          map.putString("nativeVersion", it.nativeVersion)
          map.putString("sessionId", it.sessionId ?: "")
          map.putBoolean("alreadyStarted", it.alreadyStarted)
          promise.resolve(map)
        },
        onFailure = { promise.reject("start_failed", it.message, it) },
      )
    }
  }

  override fun exportSpans(spans: ReadableArray) {
    @Suppress("UNCHECKED_CAST")
    NativeObservability.exportSpans(spans.toArrayList().mapNotNull { it as? Map<String, Any?> })
  }

  override fun recordLog(log: ReadableMap) {
    NativeObservability.recordLog(log.toHashMap())
  }

  override fun recordMetric(metric: ReadableMap) {
    NativeObservability.recordMetric(metric.toHashMap())
  }

  override fun track(event: ReadableMap) {
    NativeObservability.track(event.toHashMap())
  }

  override fun identify(
    contextKeys: ReadableMap,
    canonicalKey: String,
    completed: Boolean,
    observabilityHook: Boolean,
  ) {
    NativeObservability.identify(
      BridgeValues.stringMap(contextKeys.toHashMap()),
      canonicalKey,
      completed,
      observabilityHook,
    )
  }

  override fun trackScreenView(view: ReadableMap) {
    NativeObservability.trackScreenView(view.toHashMap())
  }

  override fun trackClick(click: ReadableMap) {
    NativeObservability.trackClick(click.toHashMap())
  }

  override fun startSessionReplay(promise: Promise) {
    NativeObservability.startSessionReplay { it.settle(promise, "start_failed") }
  }

  override fun stopSessionReplay(promise: Promise) {
    NativeObservability.stopSessionReplay { it.settle(promise, "stop_failed") }
  }

  override fun flush(promise: Promise) {
    NativeObservability.flush { it.settle(promise, "flush_failed") }
  }

  override fun shutdown(promise: Promise) {
    NativeObservability.shutdown { it.settle(promise, "shutdown_failed") }
  }

  override fun getSessionId(): String = NativeObservability.sessionId() ?: ""

  private fun Result<Unit>.settle(promise: Promise, code: String) {
    fold(
      onSuccess = { promise.resolve(null) },
      onFailure = { promise.reject(code, it.message, it) },
    )
  }

  companion object {
    const val NAME = "LDObservabilityReactNative"
  }
}
