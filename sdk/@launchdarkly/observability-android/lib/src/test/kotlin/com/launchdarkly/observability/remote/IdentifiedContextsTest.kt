package com.launchdarkly.observability.remote

import com.launchdarkly.sdk.ContextKind
import com.launchdarkly.sdk.LDContext
import com.launchdarkly.sdk.LDValue
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class IdentifiedContextsTest {
    private val user = LDContext.builder("ann")
        .name("Ann")
        .set("email", "ann@launchdarkly.com")
        .set("age", 30)
        .set("groups", LDValue.buildArray().add("qa").add(true).build())
        .set("address", LDValue.buildObject().put("city", "Oakland").put("street", "Broadway").build())
        .set("phone", "555")
        .privateAttributes("phone", "/address/street")
        .build()

    private fun IdentifiedContexts.user(vararg names: String) =
        attributes(names.map { AttributeName("user", it) }).mapKeys { it.key.name }

    @Test
    fun `gives only the attributes that were asked for and exist`() {
        val contexts = IdentifiedContexts.of(user)
        assertEquals(mapOf("user" to "ann"), contexts.keys)
        assertEquals(
            mapOf(
                "email" to "ann@launchdarkly.com",
                "name" to "Ann",
                "anonymous" to false,
                "age" to 30.0,
                "groups" to listOf("qa", true),
                "/address/city" to "Oakland",
            ),
            contexts.user("email", "name", "anonymous", "age", "groups", "/address/city", "plan", "/", "/address/zip"),
        )
    }

    @Test
    fun `never gives a private attribute, or an object that holds one`() {
        assertEquals(emptyMap<String, Any>(), IdentifiedContexts.of(user).user("phone", "/phone", "/address/street", "address"))
    }

    @Test
    fun `reads each attribute from its own context kind`() {
        val device = LDContext.builder(ContextKind.of("ld_device"), "pixel").set("model", "Pixel 9").build()
        val contexts = IdentifiedContexts.of(LDContext.createMulti(user, device))
        val model = AttributeName("ld_device", "model")
        assertEquals(mapOf("user" to "ann", "ld_device" to "pixel"), contexts.keys)
        assertEquals(mapOf(model to "Pixel 9"), contexts.attributes(listOf(model, AttributeName("user", "model"))))
    }
}
