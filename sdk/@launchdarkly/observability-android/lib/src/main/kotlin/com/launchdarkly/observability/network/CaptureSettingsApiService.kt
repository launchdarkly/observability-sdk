package com.launchdarkly.observability.network

import com.launchdarkly.observability.remote.AttributeName
import org.json.JSONObject

/**
 * Fetches the Observability SDK settings published in LaunchDarkly.
 */
internal class CaptureSettingsApiService(private val graphqlClient: GraphQLClient) {

    /**
     * Returns the response's `data`, holding `defaults` (settings for contexts nobody has targeted) and
     * `current` (settings for [contextKeys] and [attributes]). Either is null when nothing is published.
     *
     * @throws GraphQLClientException when the settings could not be loaded
     */
    suspend fun fetch(
        sdkKey: String,
        contextKeys: Map<String, String>,
        attributes: Map<AttributeName, Any>,
    ): JSONObject = graphqlClient.execute(
        query = QUERY,
        variables = mapOf(
            "organization_verbose_id" to sdkKey,
            "sdk" to SDK,
            "contexts" to contextKeys.map { (kind, key) ->
                mapOf(
                    "kind" to kind,
                    "key" to key,
                    "attributes" to attributes.filterKeys { it.kind == kind }
                        .map { (attribute, value) -> mapOf("name" to attribute.name, "value" to value) },
                )
            },
        ),
        dataParser = { it },
    )

    private companion object {
        const val SDK = "android"

        val QUERY = """
            fragment Settings on SdkCaptureSettings {
                version
                observability { mode rate }
                replay { mode rate }
                replay_included
                advanced {
                    text_inputs
                    text_labels
                    images
                    web_views
                    mask_ids
                    mask_classes
                    minimum_log_level
                    frame_rate
                    image_quality
                }
                expires_at
                requested_attributes { kind name }
            }

            query GetCaptureSettings(
                ${'$'}organization_verbose_id: String!
                ${'$'}sdk: String!
                ${'$'}contexts: [CaptureContextInput!]!
            ) {
                defaults: capture_settings(
                    organization_verbose_id: ${'$'}organization_verbose_id
                    sdk: ${'$'}sdk
                    contexts: []
                ) { ...Settings }
                current: capture_settings(
                    organization_verbose_id: ${'$'}organization_verbose_id
                    sdk: ${'$'}sdk
                    contexts: ${'$'}contexts
                ) { ...Settings }
            }
        """.trimIndent()
    }
}
