package com.launchdarkly.observability.replay

import android.view.View
import android.widget.Button
import android.widget.ImageView
import android.widget.TextView
import com.launchdarkly.observability.replay.masking.NativeMaskTarget
import io.mockk.every
import io.mockk.mockk
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class PrivacyProfileTest {

    @Test
    fun `maskViews defaults to empty list`() {
        val profile = PrivacyProfile()
        assertTrue(profile.maskViews.isEmpty())
    }

    @Test
    fun `maskImageViews defaults to false`() {
        val profile = PrivacyProfile()
        assertFalse(profile.maskImageViews)
    }

    @Test
    fun `maskXMLViewIds defaults to empty list`() {
        val profile = PrivacyProfile()
        assertTrue(profile.maskXMLViewIds.isEmpty())
    }

    @Test
    fun `maskWebViews defaults to false`() {
        val profile = PrivacyProfile()
        assertFalse(profile.maskWebViews)
    }

    @Test
    fun `maskViews populates viewClassSet and adds viewsMatcher to global matchers`() {
        val maskedClass = FakeMaskedView::class.java
        val profile = PrivacyProfile(maskViews = listOf(view(maskedClass)))

        assertTrue(profile.globalMaskMatchers.contains(profile.viewsMatcher))

        val viewClassSet = profile.getPrivateSet("viewClassSet")
        assertTrue(viewClassSet.contains(maskedClass))
    }

    @Test
    fun `maskXMLViewIds normalizes @+id and @id prefixes and adds xmlViewIdsMatcher to explicit matchers`() {
        val profile = PrivacyProfile(maskXMLViewIds = listOf("@+id/foo", "@id/baz", "bar"))

        assertTrue(profile.explicitMaskMatchers.contains(profile.xmlViewIdsMatcher))

        val idSet = profile.getPrivateSet("maskXMLViewIdSet")
        assertTrue(idSet.contains("foo"))
        assertTrue(idSet.contains("baz"))
        assertTrue(idSet.contains("bar"))
        assertFalse(idSet.contains("@+id/foo"))
        assertFalse(idSet.contains("@id/baz"))
    }

    @Test
    fun `unmaskXMLViewIds defaults to empty list`() {
        val profile = PrivacyProfile()
        assertTrue(profile.unmaskXMLViewIds.isEmpty())
    }

    @Test
    fun `unmaskXMLViewIds normalizes @+id and @id prefixes and adds unmaskXMLViewIdsMatcher to explicit unmask matchers`() {
        val profile = PrivacyProfile(unmaskXMLViewIds = listOf("@+id/foo", "@id/baz", "bar"))

        assertTrue(profile.explicitUnmaskMatchers.contains(profile.unmaskXMLViewIdsMatcher))

        val idSet = profile.getPrivateSet("unmaskXMLViewIdSet")
        assertTrue(idSet.contains("foo"))
        assertTrue(idSet.contains("baz"))
        assertTrue(idSet.contains("bar"))
        assertFalse(idSet.contains("@+id/foo"))
        assertFalse(idSet.contains("@id/baz"))
    }

    @Test
    fun `unmaskXMLViewIds empty does not include unmaskXMLViewIdsMatcher in explicit unmask matchers`() {
        val profile = PrivacyProfile(unmaskXMLViewIds = emptyList())
        assertTrue(profile.explicitUnmaskMatchers.isEmpty())
    }

    @Test
    fun `maskImageViews true adds imageViewMatcher to global matchers`() {
        val profile = PrivacyProfile(maskImageViews = true, maskViews = emptyList())

        assertTrue(profile.globalMaskMatchers.contains(profile.imageViewMatcher))
    }

    @Test
    fun `maskImageViews false does not include imageViewMatcher in global matchers`() {
        val profile = PrivacyProfile(maskImageViews = false, maskViews = emptyList())

        assertFalse(profile.globalMaskMatchers.contains(profile.imageViewMatcher))
    }

    @Test
    fun `maskWebViews adds default WebView class names to class name matcher set`() {
        val profile = PrivacyProfile(maskWebViews = true)

        assertTrue(profile.globalMaskMatchers.contains(profile.webViewClassHierarchyMatcher))

        val classNameSet = profile.getPrivateSet("webViewClassNameSet")
        assertTrue(
            classNameSet.containsAll(
                listOf(
                    "android.webkit.WebView",
                    "org.mozilla.geckoview.GeckoView",
                    "org.xwalk.core.XWalkView",
                    "com.tencent.smtt.sdk.WebView",
                    "com.uc.webview.export.WebView",
                )
            )
        )
    }

    @Test
    fun `invalid string-based maskViews class name throws targeted error`() {
        val fqcn = "com.example.this.does.not.ExistView"
        val ex = assertThrows(IllegalArgumentException::class.java) {
            PrivacyProfile(maskViews = listOf(view(fqcn)))
        }

        val message = ex.message ?: ""
        assertTrue(message.contains("PrivacyProfile.maskViews"))
        assertTrue(message.contains(fqcn))
        assertTrue(ex.cause is ClassNotFoundException)
    }

    @Test
    fun `maskXMLViewIds also matches ldId and testTag`() {
        val profile = PrivacyProfile(maskXMLViewIds = listOf("card"), unmaskXMLViewIds = listOf("card"))
        val target = mockk<NativeMaskTarget>(relaxed = true)
        every { target.hasId(setOf("card")) } returns true

        assertTrue(profile.xmlViewIdsMatcher.isMatch(target))
        assertFalse(profile.unmaskXMLViewIdsMatcher.isMatch(target))
    }

    @Test
    fun `maskClassNames matches the class and its subclasses`() {
        val profile = PrivacyProfile(maskClassNames = listOf("android.widget.TextView"))
        fun matches(view: View): Boolean {
            val target = mockk<NativeMaskTarget>()
            every { target.view } returns view
            return profile.globalMaskMatchers.any { it === profile.classNamesMatcher && it.isMatch(target) }
        }

        assertTrue(matches(mockk<TextView>()))
        assertTrue(matches(mockk<Button>()))
        assertFalse(matches(mockk<ImageView>()))
    }

    @Test
    fun `an unknown maskClassNames entry matches nothing`() {
        val target = mockk<NativeMaskTarget>()
        every { target.view } returns mockk<TextView>()

        assertFalse(PrivacyProfile(maskClassNames = listOf("com.example.Missing")).classNamesMatcher.isMatch(target))
    }

    private fun PrivacyProfile.getPrivateSet(fieldName: String): Set<Any?> {
        val field = PrivacyProfile::class.java.getDeclaredField(fieldName)
        field.isAccessible = true
        val value = field.get(this)
        @Suppress("UNCHECKED_CAST")
        return value as Set<Any?>
    }

    private class FakeMaskedView
}
