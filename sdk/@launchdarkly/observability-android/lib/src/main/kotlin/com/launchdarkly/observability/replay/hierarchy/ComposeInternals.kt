package com.launchdarkly.observability.replay.hierarchy

import android.view.View
import androidx.compose.runtime.collection.MutableVector
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.GraphicsLayerScope
import androidx.compose.ui.graphics.layer.GraphicsLayer
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.LayoutInfo
import java.lang.reflect.Field
import java.lang.reflect.Method

/**
 * The parts of Compose's layout tree that it does not expose. `consumer-rules.pro` keeps their names.
 *
 * Internal functions end in `$` and the name of their module, which differs between versions.
 */
internal object ComposeInternals {
    private val layoutNode = classOrNull("androidx.compose.ui.node.LayoutNode")
    private val nodeCoordinator = classOrNull("androidx.compose.ui.node.NodeCoordinator")
    private val zSortedChildren = layoutNode.getter("getZSortedChildren")
    private val interopView = layoutNode.getter("getInteropView")
    private val nodes = layoutNode.getter("getNodes")
    private val head = classOrNull("androidx.compose.ui.node.NodeChain").getter("getHead")
    private val child = Modifier.Node::class.java.getter("getChild")
    private val coordinator = Modifier.Node::class.java.getter("getCoordinator")
    private val delegate = classOrNull("androidx.compose.ui.node.DelegatingNode").getter("getDelegate")
    private val layerBlock = nodeCoordinator.getter("getLayerBlock")
    private val explicitLayer: Field? = runCatching {
        nodeCoordinator?.getDeclaredField("explicitLayer")?.apply { isAccessible = true }
    }.getOrNull()

    /**
     * Whether the tree can be read safely. Without the children there is nothing to read, and without knowing which nodes
     * hold a view, a view could not be masked.
     */
    val isSupported: Boolean = zSortedChildren != null && interopView != null

    /** In drawing order. */
    fun childrenOf(info: LayoutInfo): List<LayoutInfo> =
        (zSortedChildren?.invoke(info) as MutableVector<*>).asMutableList().filterIsInstance<LayoutInfo>()

    /** The view an `AndroidView` shows. */
    fun interopViewOf(info: LayoutInfo): View? = interopView?.invoke(info) as View?

    /** The modifiers of a layout, outermost first. */
    fun modifiersOf(info: LayoutInfo): List<Modifier.Node> {
        val chain = nodes?.invoke(info) ?: return emptyList()
        return siblings(head?.invoke(chain), child)
    }

    /** The modifiers [node] is made of, if it is made of others. */
    fun delegatesOf(node: Modifier.Node): List<Modifier.Node> {
        if (delegate?.declaringClass?.isInstance(node) != true) return emptyList()
        return siblings(delegate.invoke(node), child)
    }

    fun coordinatesOf(node: Modifier.Node): LayoutCoordinates? = coordinator?.invoke(node) as? LayoutCoordinates

    /** What `graphicsLayer`, and layouts that animate their placement, do to everything from [coordinates] inward. */
    @Suppress("UNCHECKED_CAST")
    fun layerBlockOf(coordinates: LayoutCoordinates): ((GraphicsLayerScope) -> Unit)? {
        if (nodeCoordinator?.isInstance(coordinates) != true) return null
        return layerBlock?.invoke(coordinates) as? (GraphicsLayerScope) -> Unit
    }

    /** The opacity of a layer that was handed to Compose instead of being described to it. */
    fun explicitAlphaOf(coordinates: LayoutCoordinates): Float {
        if (explicitLayer == null || nodeCoordinator?.isInstance(coordinates) != true) return 1f
        return (explicitLayer.get(coordinates) as? GraphicsLayer)?.alpha ?: 1f
    }

    private fun siblings(first: Any?, next: Method?): List<Modifier.Node> =
        generateSequence(first as? Modifier.Node) { next?.invoke(it) as? Modifier.Node }.toList()

    private fun classOrNull(name: String): Class<*>? = try {
        Class.forName(name)
    } catch (_: Throwable) {
        null
    }

    private fun Class<*>?.getter(name: String): Method? = runCatching {
        this?.declaredMethods
            ?.firstOrNull { (it.name == name || it.name.startsWith("$name$")) && it.parameterTypes.isEmpty() }
            ?.apply { isAccessible = true }
    }.getOrNull()
}
