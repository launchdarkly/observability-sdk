package com.launchdarkly.observability.replay.masking

import android.view.View

/**
 * Target to evaluate for masking. Sealed to restrict implementations to this module/package.
 */
sealed interface MaskTarget {
    val view: View

    fun isTextInput(): Boolean
    fun isText(): Boolean
    fun isSensitive(sensitiveKeywords: List<String>): Boolean
    /** Returns true when the `ldId` or Compose `testTag` of this target is one of [ids]. */
    fun hasId(ids: Set<String>): Boolean
    fun mask(context: MaskContext): Mask?
    /** Returns true when this target carries an explicit "mask" marker (e.g. `View.ldMask()`). */
    fun hasLDMask(): Boolean
    /** Returns true when this target carries an explicit "unmask" marker (e.g. `View.ldUnmask()`). */
    fun hasLDUnmask(): Boolean
}


/**
 * A [MaskMatcher] can determine if a [MaskTarget] is a match and should be masked with an
 * opaque mask in the session replay.
 *
 * Implement this interface and provide as part of a [com.launchdarkly.observability.replay.PrivacyProfile] to customize masking behavior.
 *
 * Matchers should not do heavy work, should execute synchronously, and not dispatch to other
 * threads for performance reasons.  If you add a matcher and notice jitter, this may be
 * the cause.
 */
interface MaskMatcher {
    /**
     * @return true if the target is a match, false otherwise
     */
    fun isMatch(target: MaskTarget): Boolean
}