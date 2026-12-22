package com.launchdarkly.observability.replay.hierarchy

import com.launchdarkly.observability.replay.Event
import com.launchdarkly.observability.replay.EventDataUnion
import com.launchdarkly.observability.replay.exporter.RRWebEventGenerator
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import kotlin.random.Random

/** Every update must leave the player with the page a full snapshot would have given it. */
class ReplayPageTest {
    private val generator = generator()
    private val player = PlayerPage()

    private fun generator() = RRWebEventGenerator(canvasDrawEntourage = 1, title = "test")

    private fun fullPage(root: ReplayNode) =
        PlayerPage().apply { apply(generator().generateHierarchyFullEvents(frame(root))) }.describe()

    private fun start(root: ReplayNode) = player.apply(generator.generateHierarchyFullEvents(frame(root)))

    private fun update(root: ReplayNode): List<Event> {
        val events = checkNotNull(generator.generateHierarchyIncrementalEvents(frame(root)))
        player.apply(events)
        assertEquals(fullPage(root), player.describe())
        return events
    }

    private val List<Event>.mutation get() = (single().data as EventDataUnion.StandardEventData).data

    @Test
    fun `an unchanged screen takes no events`() {
        start(div(0, div(1), text(2, "a")))
        assertTrue(update(div(0, div(1), text(2, "a"))).isEmpty())
    }

    @Test
    fun `scrolling changes one attribute`() {
        start(div(0, div(1, div(2), div(3), style = "a")))
        val data = update(div(0, div(1, div(2), div(3), style = "b"))).mutation
        assertEquals(1, data.attributes?.size)
        assertTrue(data.adds.orEmpty().isEmpty() && data.removes.orEmpty().isEmpty())
    }

    @Test
    fun `changed text keeps its element`() {
        start(div(0, text(1, "a")))
        val data = update(div(0, text(1, "b"))).mutation
        assertEquals(listOf("b"), data.texts?.map { it.value })
        assertTrue(data.adds.orEmpty().isEmpty())
    }

    @Test
    fun `an added view arrives with everything in it`() {
        start(div(0, div(1), div(9)))
        update(div(0, div(1), div(2, div(3, text(4, "a")), div(5)), div(9)))
    }

    @Test
    fun `a row recycled from the top to the bottom is the only one to move`() {
        start(div(0, div(1), div(2), div(3), div(4)))
        val data = update(div(0, div(2), div(3), div(4), div(1))).mutation
        assertEquals(1, data.removes?.size)
        assertEquals(1, data.adds?.size)
    }

    @Test
    fun `a view of another kind is replaced`() {
        start(div(0, text(1, "a")))
        update(div(0, div(1)))
    }

    @Test
    fun `another root takes a new full snapshot`() {
        start(div(0))
        assertNull(generator.generateHierarchyIncrementalEvents(frame(div(1))))
    }

    @Test
    fun `any sequence of screens can be followed`() {
        val random = Random(7)
        fun tree(ids: MutableList<Int>, depth: Int): List<ReplayNode> = List(random.nextInt(0, 5)) {
            if (ids.isEmpty()) return@List null
            val id = ids.removeAt(random.nextInt(ids.size))
            if (depth == 0 || random.nextInt(4) == 0) return@List text(id, "t${random.nextInt(3)}")
            div(id, *tree(ids, depth - 1).toTypedArray(), style = "s${random.nextInt(3)}")
        }.filterNotNull()
        fun screen() = div(0, *tree((1..30).toMutableList(), 3).toTypedArray())

        start(screen())
        repeat(300) { update(screen()) }
    }
}
