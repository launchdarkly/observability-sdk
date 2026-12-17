import { createElement, useRef, useState } from 'react'
import {
	Animated,
	Image,
	Modal,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	View,
} from 'react-native'
import WebView from 'react-native-webview'
import { LDMask, LDUnmask } from '@launchdarkly/session-replay-react-native'

import { Btn, ExampleScreen, IS_WEB, USE_NATIVE_DRIVER, WebNote } from './ui'

/**
 * Manual test screen for `maskTestIDs` / `unmaskTestIDs` and the `<LDMask>` / `<LDUnmask>`
 * wrappers. `app/observability*.ts` configures replay with `maskTestIDs: ['password', 'ssn']` and
 * `unmaskTestIDs: ['safe']`. Each row's testID (or wrapper) is picked to exercise a specific case;
 * the inline comment on each row explains the expected behavior.
 *
 * Section headers use `testID="safe"` so they remain readable in the recording regardless of
 * `maskLabels`. On web, `unmaskTestIDs` and `<LDUnmask>` are ignored, so those rows follow the
 * global rules instead.
 */
export default function MaskingScreen() {
	const [overlayVisible, setOverlayVisible] = useState(false)
	const [windowVisible, setWindowVisible] = useState(false)
	const overlayOpacity = useRef(new Animated.Value(0)).current
	const windowOpacity = useRef(new Animated.Value(0)).current

	const fadeIn = (
		opacity: Animated.Value,
		setVisible: (visible: boolean) => void,
	) => {
		opacity.setValue(0)
		setVisible(true)
		Animated.timing(opacity, {
			toValue: 1,
			duration: FADE_DURATION_MS,
			useNativeDriver: USE_NATIVE_DRIVER,
		}).start()
	}

	const fadeOut = (
		opacity: Animated.Value,
		setVisible: (visible: boolean) => void,
	) => {
		Animated.timing(opacity, {
			toValue: 0,
			duration: FADE_DURATION_MS,
			useNativeDriver: USE_NATIVE_DRIVER,
		}).start(({ finished }) => {
			if (finished) setVisible(false)
		})
	}

	return (
		<ExampleScreen>
			<ScrollView contentContainerStyle={styles.scroll}>
				<Text testID="safe" style={styles.intro}>
					Some rows below will be masked in replays, depending on the
					replay config.
				</Text>
				<WebNote>
					unmaskTestIDs, LDUnmask, minimumAlpha and maskWebViews are
					ignored. testIDs render as data-testid, so maskTestIDs rows
					are blocked.
				</WebNote>

				<Text testID="safe" style={styles.sectionHeader}>
					Fading window over masked content
				</Text>

				{/* Fades an opaque full-screen panel in over the rows below across
				    FADE_DURATION_MS. The rows show through while the alpha ramps — the
				    replay should keep drawing their masks the whole way — and are
				    fully covered once the fade lands. The view-tree variant stays in
				    the same native window; the Modal variant creates a second one. */}
				<View style={styles.buttonRow}>
					<Btn
						label="Fade in overlay (view tree)"
						onPress={() =>
							fadeIn(overlayOpacity, setOverlayVisible)
						}
					/>
					<Btn
						label="Fade in window (Modal)"
						onPress={() => fadeIn(windowOpacity, setWindowVisible)}
					/>
				</View>

				<Text testID="safe" style={styles.sectionHeader}>
					Text rows
				</Text>

				{/* Always masked: testID is in maskTestIDs. */}
				<Text testID="password" style={styles.row}>
					my password is hunter2
				</Text>

				{/* Always masked: testID is in maskTestIDs. */}
				<Text testID="ssn" style={styles.row}>
					ssn: 123-45-6789
				</Text>

				{/* Always unmasked on native: testID is in unmaskTestIDs. */}
				<Text testID="safe" style={styles.row}>
					safe text — should always be visible
				</Text>

				{/* Masked iff maskLabels is on. */}
				<Text testID="other" style={styles.row}>
					plain text with non-matching testID
				</Text>

				<Text testID="safe" style={styles.sectionHeader}>
					Image rows
				</Text>

				{/* Always masked: testID is in maskTestIDs. */}
				<View style={styles.imageRow}>
					<Image
						testID="password"
						source={LOGO}
						style={styles.image}
					/>
					<Text testID="safe" style={styles.imageLabel}>
						testID="password"
					</Text>
				</View>

				{/* Always unmasked on native: testID is in unmaskTestIDs. */}
				<View style={styles.imageRow}>
					<Image testID="safe" source={LOGO} style={styles.image} />
					<Text testID="safe" style={styles.imageLabel}>
						testID="safe"
					</Text>
				</View>

				{/* Masked iff maskImages is on. */}
				<View style={styles.imageRow}>
					<Image testID="other" source={LOGO} style={styles.image} />
					<Text testID="safe" style={styles.imageLabel}>
						testID="other"
					</Text>
				</View>

				<Text testID="safe" style={styles.sectionHeader}>
					Text input
				</Text>

				{/* Masked iff maskTextInputs is on. */}
				<TextInput
					testID="other"
					style={styles.textInput}
					defaultValue="text input contents"
				/>

				<Text testID="safe" style={styles.sectionHeader}>
					{IS_WEB ? 'iframe (WebView stand-in)' : 'WebView'}
				</Text>

				{/* Masked iff maskWebViews is on. react-native-webview has no web
				    implementation, so web renders a same-origin iframe, which the
				    browser recorder captures like the rest of the page. */}
				{IS_WEB ? (
					createElement('iframe', {
						'data-testid': 'other',
						srcDoc: WEBVIEW_HTML,
						style: {
							height: 120,
							border: 0,
							backgroundColor: '#fff',
						},
					})
				) : (
					<WebView
						testID="other"
						style={styles.webView}
						source={{ html: WEBVIEW_HTML }}
					/>
				)}

				<Text testID="safe" style={styles.sectionHeader}>
					LDMask / LDUnmask
				</Text>

				{/* Always masked: <LDMask> applies explicit-mask to its subtree. */}
				<LDMask>
					<Text style={styles.row}>
						LDMask wrapping Text — always masked
					</Text>
				</LDMask>

				{/* Always unmasked on native: <LDUnmask> overrides maskLabels for its
				    subtree. */}
				<LDUnmask>
					<Text style={styles.row}>
						LDUnmask wrapping Text — always visible (overrides
						maskLabels)
					</Text>
				</LDUnmask>

				{/* Masked: ancestor LDMask wins over descendant LDUnmask. */}
				<LDMask>
					<LDUnmask>
						<Text style={styles.row}>
							LDMask &gt; LDUnmask &gt; Text — masked (mask wins
							over unmask)
						</Text>
					</LDUnmask>
				</LDMask>
			</ScrollView>

			{/* View-tree overlay: same native window as the rows underneath. */}
			{overlayVisible && (
				<Animated.View
					style={[styles.overlayFill, { opacity: overlayOpacity }]}
				>
					<TomSawyerPanel
						title="Fading overlay (view tree)"
						onDismiss={() =>
							fadeOut(overlayOpacity, setOverlayVisible)
						}
					/>
				</Animated.View>
			)}

			{/* Modal overlay: a second native window fading in over the first.
			    animationType="none" so the only animation is the slow one below. */}
			<Modal
				visible={windowVisible}
				transparent
				animationType="none"
				onRequestClose={() => fadeOut(windowOpacity, setWindowVisible)}
			>
				<Animated.View
					style={[styles.overlayFill, { opacity: windowOpacity }]}
				>
					<TomSawyerPanel
						title="Fading window (Modal)"
						onDismiss={() =>
							fadeOut(windowOpacity, setWindowVisible)
						}
					/>
				</Animated.View>
			</Modal>
		</ExampleScreen>
	)
}

/**
 * Full-screen panel of public-domain prose. Everything here is `testID="safe"` so the panel
 * itself is never masked — whatever gets masked in the replay while it fades is coming from the
 * rows behind it.
 */
function TomSawyerPanel({
	title,
	onDismiss,
}: {
	title: string
	onDismiss: () => void
}) {
	return (
		<View style={styles.panel}>
			<Text testID="safe" style={styles.panelTitle}>
				{title}
			</Text>
			<ScrollView contentContainerStyle={styles.panelBody}>
				{TOM_SAWYER_PARAGRAPHS.map((paragraph) => (
					<Text
						testID="safe"
						key={paragraph.slice(0, 24)}
						style={styles.panelText}
					>
						{paragraph}
					</Text>
				))}
			</ScrollView>
			<Btn label="Fade out" onPress={onDismiss} />
		</View>
	)
}

/** Long enough to watch the alpha ramp cross `minimumAlpha` and settle. */
const FADE_DURATION_MS = 5000

/** The Adventures of Tom Sawyer, chapter II (public domain). */
const TOM_SAWYER_PARAGRAPHS = [
	'Saturday morning was come, and all the summer world was bright and fresh, and brimming with life. There was a song in every heart; and if the heart was young the music issued at the lips.',
	'Tom appeared on the sidewalk with a bucket of whitewash and a long-handled brush. He surveyed the fence, and all gladness left him and a deep melancholy settled down upon his spirit. Thirty yards of board fence nine feet high. Life to him seemed hollow, and existence but a burden.',
	'Sighing, he dipped his brush and passed it along the topmost plank; repeated the operation; did it again; compared the insignificant whitewashed streak with the far-reaching continent of unwhitewashed fence, and sat down on a tree-box discouraged.',
]

const LOGO = { uri: 'https://reactnative.dev/img/tiny_logo.png' }

const WEBVIEW_HTML = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
  </head>
  <body style="font-size: 32px; padding: 16px;">
    webview contents
  </body>
</html>`

const styles = StyleSheet.create({
	scroll: {
		padding: 16,
		paddingBottom: 100,
		gap: 12,
	},
	intro: {
		color: '#CAC4D0',
		fontSize: 14,
		fontStyle: 'italic',
	},
	sectionHeader: {
		color: '#fff',
		fontSize: 20,
		fontWeight: 'bold',
		marginTop: 8,
	},
	row: {
		color: '#fff',
		fontSize: 16,
		paddingVertical: 6,
	},
	imageRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
	},
	image: {
		width: 64,
		height: 64,
	},
	imageLabel: {
		color: '#fff',
		fontSize: 16,
	},
	textInput: {
		color: '#fff',
		fontSize: 16,
		borderWidth: 1,
		borderColor: '#666',
		borderRadius: 4,
		paddingHorizontal: 8,
		paddingVertical: 6,
	},
	webView: {
		height: 120,
		backgroundColor: '#fff',
	},
	buttonRow: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
	},
	overlayFill: {
		position: 'absolute',
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
	},
	// Fully opaque: the rows behind show through only while the container's alpha is ramping.
	panel: {
		flex: 1,
		width: '100%',
		backgroundColor: '#1C1B1F',
		padding: 20,
		gap: 12,
	},
	panelTitle: {
		color: '#fff',
		fontSize: 18,
		fontWeight: 'bold',
	},
	panelBody: {
		gap: 12,
	},
	panelText: {
		color: '#fff',
		fontSize: 15,
		lineHeight: 21,
	},
})
