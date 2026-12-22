package com.launchdarkly.observability.remote

import android.content.SharedPreferences
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.json.JSONObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test
import java.time.Instant

@OptIn(ExperimentalCoroutinesApi::class)
class RemoteCaptureSettingsTest {
    private val stored = mutableMapOf<String, String?>()
    private val ann = mapOf("user" to "ann")
    private val bob = mapOf("user" to "bob")
    private val fetched = mutableListOf<Map<String, String>>()
    private var respond: suspend (Map<String, String>) -> JSONObject = { response() }

    private fun settings(replay: Int, included: Boolean = false, expiresAt: Long? = null) = JSONObject()
        .put("observability", JSONObject().put("mode", "sdk"))
        .put("replay", JSONObject().put("mode", "on").put("rate", replay))
        .put("replay_included", included)
        .put("expires_at", expiresAt?.let { Instant.ofEpochMilli(it).toString() } ?: JSONObject.NULL)

    private fun response(current: JSONObject = settings(10)) =
        JSONObject().put("defaults", settings(10)).put("current", current)

    private fun TestScope.remote() = RemoteCaptureSettings(
        store = CaptureSettingsStore(prefs(), "mob-key"),
        scope = backgroundScope,
        logger = mockk(relaxed = true),
        now = { currentTime },
    ) { contextKeys -> fetched += contextKeys; respond(contextKeys) }

    private val RemoteCaptureSettings.replayPercent get() = (settings.value.replay as? CaptureMode.On)?.percent

    @Test
    fun `the app's options apply until the first response`() = runTest {
        val remote = remote()
        assertEquals(CaptureSettings.LOCAL, remote.settings.value)

        remote.onIdentify(ann)
        assertEquals(CaptureSettings.LOCAL, remote.settings.value)
        runCurrent()

        assertEquals(10.0, remote.replayPercent)
        assertEquals(listOf(ann), fetched)
    }

    @Test
    fun `the next launch starts from the saved settings`() = runTest {
        respond = { response(settings(100, included = true)) }
        remote().onIdentify(ann)
        runCurrent()

        assertEquals(100.0, remote().replayPercent)
        assertFalse(stored.toString().contains("ann"))
        assertFalse(stored.toString().contains("mob-key"))
    }

    @Test
    fun `settings targeted at one user do not reach the next`() = runTest {
        respond = { response(settings(100, included = true)) }
        remote().onIdentify(ann)
        runCurrent()

        respond = { error("offline") }
        val remote = remote()
        remote.onIdentify(bob)
        assertEquals(10.0, remote.replayPercent)
        assertFalse(remote.settings.value.replayIncluded)
        runCurrent()
        assertEquals(10.0, remote.replayPercent)
    }

    @Test
    fun `a late answer for the previous user is ignored`() = runTest {
        val annAnswer = CompletableDeferred<JSONObject>()
        respond = { if (it == ann) annAnswer.await() else response(settings(20)) }
        val remote = remote()
        remote.onIdentify(ann)
        runCurrent()
        remote.onIdentify(bob)
        runCurrent()
        annAnswer.complete(response(settings(100, included = true)))
        runCurrent()

        assertEquals(20.0, remote.replayPercent)
    }

    @Test
    fun `failures and unreadable answers keep the current settings`() = runTest {
        val remote = remote()
        remote.onIdentify(ann)
        runCurrent()

        respond = { error("offline") }
        remote.onIdentify(ann)
        runCurrent()
        assertEquals(10.0, remote.replayPercent)

        respond = { response(JSONObject().put("replay", "?")) }
        remote.onIdentify(ann)
        runCurrent()
        assertEquals(10.0, remote.replayPercent)
        assertEquals(10.0, remote().replayPercent)
    }

    @Test
    fun `nothing published returns to the app's options`() = runTest {
        val remote = remote()
        remote.onIdentify(ann)
        runCurrent()

        respond = { JSONObject().put("defaults", JSONObject.NULL).put("current", JSONObject.NULL) }
        remote.onIdentify(ann)
        runCurrent()
        assertEquals(CaptureSettings.LOCAL, remote.settings.value)
    }

    @Test
    fun `returning to the foreground refreshes only old settings`() = runTest {
        val remote = remote()
        remote.onForeground()
        remote.onIdentify(ann)
        runCurrent()
        remote.onForeground()
        runCurrent()
        assertEquals(1, fetched.size)

        advanceTimeBy(RemoteCaptureSettings.MAX_AGE_MILLIS)
        remote.onForeground()
        runCurrent()
        assertEquals(2, fetched.size)
    }

    @Test
    fun `a rule that ends is fetched again, and dropped even while offline`() = runTest {
        respond = { response(settings(100, included = true, expiresAt = 60_000)) }
        val remote = remote()
        remote.onIdentify(ann)
        runCurrent()
        assertEquals(100.0, remote.replayPercent)

        respond = { error("offline") }
        advanceTimeBy(60_001)
        runCurrent()
        assertEquals(2, fetched.size)
        assertEquals(10.0, remote.replayPercent)
        assertEquals(10.0, remote().replayPercent)
    }

    private fun prefs(): SharedPreferences = mockk {
        val editor = mockk<SharedPreferences.Editor>(relaxed = true)
        every { editor.putString(any(), any()) } answers { stored[firstArg()] = secondArg(); editor }
        every { edit() } returns editor
        every { getString(any(), any()) } answers { stored[firstArg()] ?: secondArg() }
    }
}
