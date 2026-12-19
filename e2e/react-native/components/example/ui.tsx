import { useEffect, useState, type ReactNode } from 'react'
import {
	Platform,
	ScrollView,
	StyleSheet,
	Text,
	TouchableOpacity,
	View,
} from 'react-native'
import {
	startSessionReplay,
	stopSessionReplay,
} from '@launchdarkly/session-replay-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import initializeObservability from '@/app/observability'

export const IS_WEB = Platform.OS === 'web'

// react-native-web has no native animation driver and warns when asked for one.
export const USE_NATIVE_DRIVER = !IS_WEB

/**
 * Wraps each example tab: makes sure observability is started (any tab can be opened first
 * from a URL on web) and shows the session replay controls.
 */
export function ExampleScreen({ children }: { children: ReactNode }) {
	useEffect(() => {
		initializeObservability().catch((error: unknown) =>
			console.error('Failed to initialize observability:', error),
		)
	}, [])
	const insets = useSafeAreaInsets()

	return (
		<View style={[styles.screen, { paddingTop: insets.top }]}>
			<ReplayBar />
			{children}
		</View>
	)
}

function ReplayBar() {
	const [status, setStatus] = useState('recording if enabled')

	const change = (label: string, action: () => Promise<void>) => () => {
		action()
			.then(() => setStatus(label))
			.catch((error: unknown) => {
				console.warn(`[session-replay] ${label} failed`, error)
				setStatus(`${label} failed: ${(error as Error).message}`)
			})
	}

	return (
		<View style={styles.replayBar}>
			<Text testID="safe" style={styles.replayStatus} numberOfLines={1}>
				Replay ({Platform.OS}): {status}
			</Text>
			<Btn
				nativeID="replay.start"
				label="Start replay"
				onPress={change('started', startSessionReplay)}
				compact
			/>
			<Btn
				nativeID="replay.stop"
				label="Stop"
				onPress={change('stopped', stopSessionReplay)}
				variant="danger"
				compact
			/>
		</View>
	)
}

/** A note shown only on web, where a native feature has no equivalent. */
export function WebNote({ children }: { children: string }) {
	if (!IS_WEB) return null
	return (
		<Text testID="safe" style={styles.webNote}>
			Web: {children}
		</Text>
	)
}

export function SectionHeader({
	title,
	topSpacing,
}: {
	title: string
	topSpacing?: boolean
}) {
	return (
		<>
			<Text
				testID="safe"
				style={[
					styles.sectionTitle,
					topSpacing ? { marginTop: 16 } : undefined,
				]}
			>
				{title}
			</Text>
			<View style={styles.divider} />
		</>
	)
}

export function Btn({
	label,
	onPress,
	variant,
	nativeID,
	disabled,
	compact,
}: {
	label: string
	onPress: () => void
	variant?: 'default' | 'danger' | 'accent' | 'identify'
	// A stable click id, reported as `event.id` on the `click` event. The bare-element
	// alternative to wrapping in `<LDClick id="...">`.
	nativeID?: string
	disabled?: boolean
	compact?: boolean
}) {
	return (
		<TouchableOpacity
			testID="safe"
			nativeID={nativeID}
			disabled={disabled}
			style={[
				styles.btn,
				compact ? styles.btnCompact : undefined,
				variant === 'danger' ? styles.btnDanger : undefined,
				variant === 'accent' ? styles.btnAccent : undefined,
				variant === 'identify' ? styles.btnIdentify : undefined,
				disabled ? styles.btnDisabled : undefined,
			]}
			onPress={onPress}
			activeOpacity={0.75}
		>
			<Text
				testID="safe"
				style={[
					styles.btnText,
					variant === 'identify' ? styles.btnIdentifyText : undefined,
				]}
			>
				{label}
			</Text>
		</TouchableOpacity>
	)
}

/** An on-screen log for the API and Tracing tabs, newest line first. */
export function useOutputLog() {
	const [lines, setLines] = useState<string[]>([])

	const log = (msg: string) =>
		setLines((prev) =>
			[`${new Date().toLocaleTimeString()}  ${msg}`, ...prev].slice(
				0,
				200,
			),
		)

	// Surfaces a thrown error in the log instead of crashing the screen.
	const run = (label: string, fn: () => void | Promise<void>) => async () => {
		try {
			await fn()
		} catch (err) {
			log(`✗ ${label} threw: ${(err as Error).message}`)
		}
	}

	return { lines, log, run, clear: () => setLines([]) }
}

export function OutputLog({ lines }: { lines: string[] }) {
	return (
		<View style={styles.logContainer}>
			<Text testID="safe" style={styles.logTitle}>
				Output log
			</Text>
			<ScrollView
				style={styles.log}
				contentContainerStyle={styles.logScroll}
			>
				{lines.length === 0 ? (
					<Text testID="safe" style={styles.logEmpty}>
						No output yet — tap a button.
					</Text>
				) : (
					lines.map((line, i) => (
						<Text
							testID="safe"
							key={`${i}-${line}`}
							style={styles.logLine}
						>
							{line}
						</Text>
					))
				)}
			</ScrollView>
		</View>
	)
}

export const exampleStyles = StyleSheet.create({
	scroll: {
		padding: 16,
		paddingBottom: 48,
	},
	col: {
		gap: 8,
	},
	row: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
	},
})

const styles = StyleSheet.create({
	screen: {
		flex: 1,
		backgroundColor: '#000',
	},
	replayBar: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		paddingHorizontal: 12,
		paddingVertical: 8,
		borderBottomWidth: 1,
		borderBottomColor: '#333',
	},
	replayStatus: {
		flex: 1,
		color: '#888',
		fontSize: 12,
	},
	webNote: {
		color: '#FFB74D',
		fontSize: 13,
		fontStyle: 'italic',
	},
	sectionTitle: {
		color: '#fff',
		fontSize: 20,
		fontWeight: 'bold',
	},
	divider: {
		height: 1,
		backgroundColor: '#555',
		marginTop: 4,
		marginBottom: 8,
	},
	btn: {
		backgroundColor: '#6650A4',
		borderRadius: 8,
		paddingVertical: 10,
		paddingHorizontal: 16,
		alignItems: 'center',
	},
	btnCompact: {
		paddingVertical: 6,
		paddingHorizontal: 12,
	},
	btnDanger: {
		backgroundColor: '#B3261E',
	},
	btnAccent: {
		backgroundColor: '#3F51B5',
	},
	// Matches the iOS TestApp identify buttons.
	btnIdentify: {
		backgroundColor: '#121D61',
	},
	btnIdentifyText: {
		color: '#8A9EFF',
	},
	btnDisabled: {
		opacity: 0.4,
	},
	btnText: {
		color: '#fff',
		fontWeight: '600',
	},
	logContainer: {
		height: 200,
		borderTopWidth: 1,
		borderTopColor: '#333',
		backgroundColor: '#0B0B0B',
		paddingHorizontal: 12,
		paddingTop: 8,
	},
	logTitle: {
		color: '#888',
		fontSize: 12,
		fontWeight: '600',
		textTransform: 'uppercase',
		marginBottom: 4,
	},
	log: {
		flex: 1,
	},
	logScroll: {
		paddingBottom: 12,
	},
	logEmpty: {
		color: '#555',
		fontSize: 13,
		fontStyle: 'italic',
	},
	logLine: {
		color: '#A5D6A7',
		fontSize: 12,
		fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
		paddingVertical: 1,
	},
})
