package com.launchdarkly.observability.replay.hierarchy

import android.graphics.Bitmap
import com.launchdarkly.observability.replay.Base64DataUrl
import com.launchdarkly.observability.replay.hierarchy.RasterImageEncoder.Area
import com.launchdarkly.observability.replay.hierarchy.RasterImageEncoder.Result
import com.launchdarkly.observability.replay.hierarchy.ViewSnapshot.Bounds
import com.launchdarkly.observability.replay.hierarchy.ViewSnapshot.Content
import com.launchdarkly.observability.replay.masking.Transform3
import io.mockk.every
import io.mockk.mockk
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class ReplayNodeBuilderTest {
    private var result: Result = Result.Empty

    private fun build(view: ViewSnapshot, scale: Float = 1f): ReplayNode =
        ReplayNodeBuilder { result }.makePage(listOf(view), 100, 200, scale).children.single()

    private fun view(id: Int = 1, frame: Bounds = Bounds(10f, 20f, 40f, 30f), fill: ViewSnapshot.() -> Unit = {}) =
        ViewSnapshot(id, frame).apply(fill)

    private val ReplayNode.style get() = attributes.getValue("style")

    private fun raster(width: Int, height: Int): RasterImage {
        val bitmap = mockk<Bitmap>()
        every { bitmap.width } returns width
        every { bitmap.height } returns height
        return RasterImage(bitmap)
    }

    @Test
    fun `the screen starts where touches do`() {
        val page = ReplayNodeBuilder { result }.makePage(emptyList(), 100, 200, 1f)
        assertTrue(page.style.contains("left:11px;top:11px;width:100px;height:200px;"))
    }

    @Test
    fun `lengths are scaled`() {
        assertTrue(build(view(), scale = 0.5f).style.contains("left:5px;top:10px;width:20px;height:15px;"))
    }

    @Test
    fun `a masked view shows nothing but the mask`() {
        val node = build(view { content += Content.Masked })
        assertTrue(node.style.contains("background-color:#808080;"))
        assertTrue(node.children.isEmpty())
    }

    @Test
    fun `a background that covers the view is its own`() {
        val color = 0xFF112233.toInt()
        val node = build(view { content += Content.Shape(Bounds(0f, 0f, 40f, 30f), color, FloatArray(4) { 6f }) })
        assertTrue(node.style.contains("border-radius:6px;background-color:#112233;"))
        assertTrue(node.children.isEmpty())
        assertEquals(1, build(view { content += Content.Shape(Bounds(0f, 25f, 40f, 5f), color) }).children.size)
    }

    @Test
    fun `text is fitted to the width it had`() {
        val style = TextStyle(size = 16f, color = 0x80FF0000.toInt(), weight = 700)
        val node = build(view { content += Content.Text(listOf(TextRun("Hi", 2f, 12f, 30f, style))) }, scale = 2f)
        val text = node.children.single().children.single()
        assertEquals("Hi", text.text)
        assertEquals("60", text.attributes["textLength"])
        assertEquals("24", text.attributes["y"])
        assertTrue(text.style.contains("font-size:32px;font-weight:700;"))
        assertTrue(text.style.contains("fill:rgba(255,0,0,0.5);"))
    }

    @Test
    fun `scrolling moves only the wrapper`() {
        fun scrolled(y: Float) = build(view {
            scroll = ViewSnapshot.Offset(0f, y)
            children += view(id = 2)
        })
        val (before, after) = scrolled(0f).children.single() to scrolled(50f).children.single()
        assertTrue(after.style.contains("translate(0px,-50px)"))
        assertEquals(before.children, after.children)
        assertEquals(before.key, after.key)
    }

    @Test
    fun `a drawing goes where its pixels were`() {
        val image = EncodedImage(Base64DataUrl("image/png", "AA".toByteArray()))
        result = Result.Image(Area(5, 5, 10, 5), image)
        val node = build(view { content += Content.Raster(Bounds(0f, 0f, 40f, 30f), raster(20, 15)) }).children.single()
        assertEquals(image, node.image)
        assertTrue(node.style.contains("left:10px;top:10px;width:20px;height:10px;"))
    }

    @Test
    fun `a drawing of a plain shape becomes one`() {
        result = Result.Shape(Area(0, 0, 20, 15), ShapeFit(-1, listOf(3f, 3f, 3f, 3f), 1, 0xFF000000.toInt()))
        val node = build(view { content += Content.Raster(Bounds(0f, 0f, 40f, 30f), raster(20, 15)) })
        assertTrue(node.style.contains("border-radius:6px;background-color:#ffffff;outline:2px solid #000000;outline-offset:-2px;"))
        assertTrue(node.children.isEmpty())
    }

    @Test
    fun `a transform keeps its perspective`() {
        val flat = view { transform = Transform3(floatArrayOf(2f, 0f, 5f, 0f, 2f, 0f, 0f, 0f, 1f)) }
        assertTrue(build(flat).style.contains("transform:matrix(2,0,0,2,5,0);transform-origin:0 0;"))
        val turned = view { transform = Transform3(floatArrayOf(1f, 0f, 0f, 0f, 1f, 0f, 0.001f, 0f, 1f)) }
        assertTrue(build(turned).style.contains("transform:matrix3d(1,0,0,0.001,"))
        assertFalse(build(view()).style.contains("transform"))
    }
}
