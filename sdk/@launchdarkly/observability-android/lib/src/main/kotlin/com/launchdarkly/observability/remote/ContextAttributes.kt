package com.launchdarkly.observability.remote

import com.launchdarkly.sdk.AttributeRef
import com.launchdarkly.sdk.LDContext
import com.launchdarkly.sdk.LDValue
import com.launchdarkly.sdk.LDValueType

/** An attribute that a targeting rule checks. [name] may be a reference such as `/address/city`. */
internal data class AttributeName(val kind: String, val name: String)

/**
 * The contexts settings are requested for. Only their [keys] are sent, plus the attributes the backend asks
 * for by name.
 */
internal class IdentifiedContexts(
    val keys: Map<String, String>,
    private val attribute: (AttributeName) -> Any? = { null },
) {
    /** The values of [names] that the contexts have, in the form a JSON request needs. */
    fun attributes(names: List<AttributeName>): Map<AttributeName, Any> =
        names.mapNotNull { name -> attribute(name)?.let { name to it } }.toMap()

    companion object {
        fun of(context: LDContext): IdentifiedContexts {
            val contexts = (0 until context.individualContextCount)
                .mapNotNull { context.getIndividualContext(it) }
                .associateBy { it.kind.toString() }
            return IdentifiedContexts(contexts.mapValues { it.value.key }) { (kind, name) ->
                contexts[kind]?.shareable(name)
            }
        }

        private fun LDContext.shareable(name: String): Any? {
            val ref = AttributeRef.fromPath(name)
            if (!ref.isValid) return null
            val isPrivate = (0 until privateAttributeCount).any { getPrivateAttribute(it).overlaps(ref) }
            return if (isPrivate) null else getValue(ref).toPlain()
        }

        /** Whether either reference is the other or contains it, so sending one would reveal the other. */
        private fun AttributeRef.overlaps(other: AttributeRef) =
            (0 until minOf(depth, other.depth)).all { getComponent(it) == other.getComponent(it) }

        private fun LDValue.toPlain(): Any? = when (type) {
            LDValueType.BOOLEAN -> booleanValue()
            LDValueType.NUMBER -> doubleValue()
            LDValueType.STRING -> stringValue()
            LDValueType.ARRAY -> values().map { it.toPlain() }
            LDValueType.OBJECT -> keys().associateWith { get(it).toPlain() }
            LDValueType.NULL, null -> null
        }
    }
}
