package com.launchdarkly.observability.replay.masking

/**
 * Decides whether a target is masked, by the precedence [MaskCollector] documents. Shared by both capture modes, so that
 * the same settings hide the same things in each.
 */
internal class MaskRules(
    private val explicitMaskMatchers: List<MaskMatcher>,
    private val explicitUnmaskMatchers: List<MaskMatcher>,
    private val globalMaskMatchers: List<MaskMatcher>,
) {
    /**
     * Combines the target's own explicit signal with [inherited] from ancestors and returns the
     * resolved-explicit state for this target. The result is what gets propagated to descendants
     * — global-matcher matches are deliberately not part of this state.
     *
     * @param target the target whose explicit state we're resolving.
     * @param inherited resolved-explicit state from the nearest ancestor.
     * @return `true` for resolved mask, `false` for resolved unmask, `null` when no explicit
     *     signal applies.
     */
    fun resolveExplicit(target: MaskTarget, inherited: Boolean?): Boolean? =
        if (inherited == true) true else explicitOf(target) ?: inherited

    /**
     * The target's *own* explicit signal, ignoring ancestors. Per-view markers
     * ([MaskTarget.hasLDMask] / [MaskTarget.hasLDUnmask]) and any explicit matcher that matches
     * all count as explicit signals; mask wins over unmask if both are present on the same target.
     */
    private fun explicitOf(target: MaskTarget): Boolean? = when {
        target.hasLDMask() -> true
        explicitMaskMatchers.any { it.isMatch(target) } -> true
        target.hasLDUnmask() -> false
        explicitUnmaskMatchers.any { it.isMatch(target) } -> false
        else -> null
    }

    /**
     * Whether [target] is masked given its [resolvedExplicit] state. Falls through to the global
     * matchers only when no explicit signal applies to the target or any of its ancestors.
     */
    fun shouldMask(target: MaskTarget, resolvedExplicit: Boolean?): Boolean =
        resolvedExplicit ?: globalMaskMatchers.any { it.isMatch(target) }
}
