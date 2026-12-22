package com.example.androidobservability

import android.app.Application
import android.graphics.Canvas
import android.graphics.Color
import android.os.Looper
import android.text.InputType
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.semantics.password
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.startup.InitializationProvider
import androidx.test.core.app.ApplicationProvider
import com.launchdarkly.observability.api.ldMask
import com.launchdarkly.observability.api.ldUnmask
import junit.framework.TestCase.assertEquals
import junit.framework.TestCase.assertFalse
import junit.framework.TestCase.assertTrue
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.RecordedRequest
import okio.GzipSource
import okio.buffer
import org.json.JSONObject
import org.junit.After
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.time.Duration
import java.util.concurrent.CopyOnWriteArrayList

/** Records a screen as a view hierarchy, and checks what of it leaves the device. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
// Tall enough for everything to have its full size.
@Config(application = TestApplication::class, sdk = [34], qualifiers = "w400dp-h2000dp")
class ViewHierarchyE2ETest {

    private val application = ApplicationProvider.getApplicationContext<Application>() as TestApplication
    private val payloads = CopyOnWriteArrayList<String>()

    @After
    fun tearDown() {
        application.tearDownTest()
    }

    @Test
    fun `records a screen without what is masked or secret`() {
        val sent = record { activity ->
            LinearLayout(activity).apply {
                orientation = LinearLayout.VERTICAL
                addView(TextView(activity).apply { text = "view-label" })
                addView(Button(activity).apply { text = "view-button" })
                addView(TextView(activity).apply { text = "view-secret-label"; ldMask() })
                addView(LinearLayout(activity).apply {
                    ldMask()
                    addView(TextView(activity).apply { text = "view-secret-child"; ldUnmask() })
                })
                addView(EditText(activity).apply { setText("view-secret-input") })
                addView(EditText(activity).apply { setText("view-open-input"); ldUnmask() })
                addView(EditText(activity).apply {
                    inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
                    setText("view-secret-password")
                    ldUnmask()
                })
                addView(painted(Color.RED), 101, 20)
                addView(painted(Color.TRANSPARENT), 102, 20)
                addView(ComposeView(activity).apply {
                    setContent {
                        Column {
                            Text("compose-label")
                            Text("compose-secret-label", Modifier.ldMask())
                            Column(Modifier.ldMask()) { Text("compose-secret-child", Modifier.ldUnmask()) }
                            OutlinedTextField("compose-secret-input", onValueChange = {})
                            OutlinedTextField("compose-open-input", onValueChange = {}, Modifier.ldUnmask())
                            OutlinedTextField(
                                "compose-secret-password",
                                onValueChange = {},
                                Modifier.ldUnmask().semantics { password() },
                                visualTransformation = PasswordVisualTransformation(),
                            )
                            // A code field: what was typed is drawn by texts of their own.
                            BasicTextField(
                                "compose-secret-code",
                                onValueChange = {},
                                Modifier.ldUnmask().semantics { password() },
                                decorationBox = { Row { Text("compose-secret-code"); Text("compose-secret-digit") } },
                            )
                            Column(Modifier.ldUnmask().semantics { password() }) {
                                Text("compose-secret-in-password")
                                BasicTextField("compose-secret-field-in-password", onValueChange = {})
                            }
                        }
                    }
                })
            }
        }

        for (visible in listOf("view-label", "view-button", "view-open-input", "compose-label", "compose-open-input")) {
            assertTrue("$visible is missing", sent.contains(visible, ignoreCase = true))
        }
        val secrets = Regex("[\\w-]*secret-[\\w-]*", RegexOption.IGNORE_CASE).findAll(sent).map { it.value }.toSet()
        assertEquals("Something secret was sent", emptySet<String>(), secrets)
        val placeholder = "background-color:rgba(120,120,128,0.16)"
        assertTrue("A view that draws itself is left out", sent.contains("width:101px;height:20px;$placeholder"))
        assertTrue(sent.contains("width:102px;height:20px;"))
        assertFalse("An overlay with nothing in it hides the rest", sent.contains("width:102px;height:20px;$placeholder"))
        assertFalse("A screenshot was sent", sent.contains("<canvas") || sent.contains("\"canvas\""))
    }

    private fun View.painted(color: Int) = object : View(context) {
        override fun onDraw(canvas: Canvas) = canvas.drawColor(color)
    }

    /** Works once per process: the SDK does not start a second time. */
    private fun record(content: (ComponentActivity) -> View): String {
        // Robolectric leaves out the provider that tells the SDK when the app is in the foreground.
        Robolectric.setupContentProvider(InitializationProvider::class.java)
        application.initForTest(Backend())
        val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup()
        activity.get().setContentView(content(activity.get()))

        val deadline = System.currentTimeMillis() + 30_000
        while (System.currentTimeMillis() < deadline && payloads.none { it.contains("compose-label") }) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(100))
            Thread.sleep(50)
        }
        return payloads.joinToString("\n")
    }

    private inner class Backend : Dispatcher() {
        override fun dispatch(request: RecordedRequest): MockResponse {
            val body = when (request.getHeader("Content-Encoding")) {
                "gzip" -> GzipSource(request.body).buffer().readUtf8()
                else -> request.body.readUtf8()
            }
            val data = JSONObject()
            if (body.contains("mutation initializeSession")) {
                val session = JSONObject(body).getJSONObject("variables").getString("session_secure_id")
                data.put("initializeSession", JSONObject().put("secure_id", session).put("project_id", "1"))
            } else if (body.contains("mutation PushPayload")) {
                payloads += body
            }
            return MockResponse()
                .setHeader("Content-Type", "application/json")
                .setBody(JSONObject().put("data", data).toString())
        }
    }
}
