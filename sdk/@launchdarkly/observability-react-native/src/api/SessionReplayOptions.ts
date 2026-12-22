/**
 * Session replay privacy options, matching Flutter's `PrivacyOptions`. React Native views are
 * matched by `testID` instead of Flutter widget types and keys.
 */
export interface PrivacyOptions {
	/**
	 * Mask text inputs.
	 * @default true
	 */
	maskTextInputs?: boolean
	/**
	 * Mask web views (iOS and Android; ignored on web).
	 * @default false
	 */
	maskWebViews?: boolean
	/**
	 * Mask text labels, including React Native `<Text>`.
	 * @default false
	 */
	maskLabels?: boolean
	/**
	 * Mask images.
	 * @default false
	 */
	maskImages?: boolean
	/**
	 * Mask views whose effective opacity is below this threshold (0.0–1.0). iOS and Android;
	 * ignored on web.
	 * @default 0.02
	 */
	minimumAlpha?: number
	/**
	 * Mask views whose `testID` is in this list. Match is exact string equality.
	 */
	maskTestIDs?: string[]
	/**
	 * Unmask views whose `testID` is in this list, overriding global masking rules. iOS and
	 * Android; ignored on web.
	 */
	unmaskTestIDs?: string[]
}

/**
 * How the screen is recorded.
 *
 * - `'image'`: screenshots, with masks drawn over them.
 * - `'viewHierarchy'`: the native views themselves (their shapes, text and images), sent once and
 *   then updated as they change. Text the privacy options leave visible is stored as readable text
 *   rather than as pixels. Content that only exists as pixels shows as a placeholder.
 */
export type SessionReplayCaptureMode = 'image' | 'viewHierarchy'

/**
 * Session replay options, matching Flutter's `SessionReplayOptions`. Applied by the native
 * session replay SDK on iOS and Android, and by `@launchdarkly/session-replay` on web, where the
 * screenshot capture settings don't apply.
 */
export interface SessionReplayOptions {
	/**
	 * Whether recording starts as soon as session replay initializes. `false` still installs
	 * session replay, so `startSessionReplay()` can begin recording later.
	 * @default true
	 */
	isEnabled?: boolean
	/**
	 * The service name reported by session replay (iOS).
	 * @default 'launchdarkly-observability-react-native'
	 */
	serviceName?: string
	/**
	 * Probability from `0.0` to `1.0` that a session is recorded. iOS and Android; ignored on web,
	 * which records every session while recording is on.
	 * @default 1.0
	 */
	sampleRate?: number
	/**
	 * How the screen is recorded. iOS only; Android always records screenshots, and web always
	 * records the page.
	 * @default 'image'
	 */
	captureMode?: SessionReplayCaptureMode
	/**
	 * Target capture rate in frames per second. iOS and Android; ignored on web.
	 * @default 1.0
	 */
	frameRate?: number
	/**
	 * Capture scale: `1.0` = 1x (160 DPI), `2.0` = 2x. Non-positive values are treated as `1.0`.
	 * iOS and Android; ignored on web.
	 * @default 1.0
	 */
	scale?: number
	/**
	 * JPEG quality of exported frames, from `0.0` to `1.0`. iOS and Android; ignored on web.
	 * @default 0.3
	 */
	imageQuality?: number
	privacy?: PrivacyOptions
}
