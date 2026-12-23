package com.example.androidobservability

import android.view.View
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.text.BasicText
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsNode
import com.launchdarkly.observability.api.ObservabilityOptions
import com.launchdarkly.observability.api.ldId
import com.launchdarkly.observability.context.ObserveLogger
import com.launchdarkly.observability.replay.masking.ComposeMaskTarget
import com.launchdarkly.observability.replay.masking.NativeMaskTarget
import junit.framework.TestCase.assertEquals
import junit.framework.TestCase.assertFalse
import junit.framework.TestCase.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** The ids that masking compares, read from real elements. */
@RunWith(RobolectricTestRunner::class)
@Config(application = TestApplication::class)
class MaskElementIdE2ETest {

    private val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().get()

    @Test
    fun `a Compose element is found by its testTag or ldId`() {
        val composeView = ComposeView(activity).apply {
            setContent {
                Column {
                    BasicText("4111", Modifier.testTag("card_number"))
                    BasicText("100", Modifier.ldId("balance"))
                    BasicText("Hello")
                }
            }
        }
        activity.setContentView(composeView, ViewGroup.LayoutParams(500, 500))
        shadowOf(activity.mainLooper).idle()

        val root = ComposeMaskTarget.from(composeView, ObserveLogger.build(ObservabilityOptions().logAdapter, "test", debug = false))!!
        val elements = root.rootNode.descendants().map {
            ComposeMaskTarget(composeView, it, it.config, it.boundsInWindow)
        }

        assertEquals(1, elements.count { it.hasId(setOf("card_number")) })
        assertEquals(1, elements.count { it.hasId(setOf("balance")) })
        assertEquals(2, elements.count { it.hasId(setOf("card_number", "balance", "Hello")) })
    }

    @Test
    fun `a view is found by its ldId`() {
        val view = View(activity).apply { ldId("balance") }

        assertTrue(NativeMaskTarget(view).hasId(setOf("balance")))
        assertFalse(NativeMaskTarget(view).hasId(setOf("card_number")))
        assertFalse(NativeMaskTarget(View(activity)).hasId(setOf("balance")))
    }

    private fun SemanticsNode.descendants(): List<SemanticsNode> = children.flatMap { listOf(it) + it.descendants() }
}
