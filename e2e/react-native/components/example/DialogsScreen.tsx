import { useEffect, useRef, useState } from 'react'
import {
	ActionSheetIOS,
	Alert,
	Animated,
	KeyboardAvoidingView,
	Modal,
	Platform,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	TouchableOpacity,
	View,
} from 'react-native'
import { useRouter } from 'expo-router'

import {
	Btn,
	ExampleScreen,
	IS_WEB,
	SectionHeader,
	USE_NATIVE_DRIVER,
	WebNote,
	exampleStyles,
} from './ui'

// react-native-web's Alert is a no-op, so web uses the browser's blocking dialogs. Those are
// drawn by the browser outside the page DOM and don't appear in web session replays.
function showAlert(title: string, message: string) {
	if (IS_WEB) {
		window.alert(`${title}\n\n${message}`)
		return
	}
	Alert.alert(title, message, [{ text: 'OK' }])
}

function askYesNo(title: string, message: string, onYes: () => void) {
	if (IS_WEB) {
		if (window.confirm(`${title}\n\n${message}`)) onYes()
		return
	}
	Alert.alert(title, message, [
		{ text: 'No', style: 'cancel' },
		{ text: 'Yes', onPress: onYes },
	])
}

function SheetContent({
	title,
	body,
	onClose,
	onOption,
}: {
	title: string
	body: string
	onClose: () => void
	onOption?: (option: string) => void
}) {
	return (
		<>
			<View style={styles.handle} />
			<Text style={styles.sheetTitle}>{title}</Text>
			<Text style={styles.sheetBody}>{body}</Text>
			<Btn label="Option A" onPress={() => onOption?.('Option A')} />
			<Btn label="Option B" onPress={() => onOption?.('Option B')} />
			<Btn label="Close" onPress={onClose} variant="danger" />
		</>
	)
}

export default function DialogsScreen() {
	const router = useRouter()
	const [delayText, setDelayText] = useState('0')

	// -- Slide-up sheet (in the normal view tree) --
	const [slideUpVisible, setSlideUpVisible] = useState(false)
	const [slideUpY] = useState(() => new Animated.Value(400))

	// -- Centered popup card (in the normal view tree) --
	const [popupCardVisible, setPopupCardVisible] = useState(false)
	const [cardScale] = useState(() => new Animated.Value(0.8))
	const [cardOpacity] = useState(() => new Animated.Value(0))
	const [countdown, setCountdown] = useState(8)
	const countdownTimer = useRef<ReturnType<typeof setInterval> | null>(null)

	// -- Modal overlay sheet (built-in RN Modal, animationType="slide") --
	const [modalSheetVisible, setModalSheetVisible] = useState(false)
	// Web and Android have no native action sheet, so it reuses the modal sheet.
	const [actionSheetVisible, setActionSheetVisible] = useState(false)

	// -- Modal + manual slide-up sheet --
	const [modalSlideVisible, setModalSlideVisible] = useState(false)
	const [modalSlideY] = useState(() => new Animated.Value(400))

	// -- Prompt modal (stand-in for the iOS-only Alert.prompt) --
	const [promptVisible, setPromptVisible] = useState(false)
	const [promptText, setPromptText] = useState('')

	// -- Tooltip --
	const [tooltipOpacity] = useState(() => new Animated.Value(0))
	const [tooltipVisible, setTooltipVisible] = useState(false)

	const clearCountdownTimer = () => {
		if (countdownTimer.current) {
			clearInterval(countdownTimer.current)
			countdownTimer.current = null
		}
	}

	useEffect(() => () => clearCountdownTimer(), [])

	const waitForDelay = () =>
		new Promise<void>((resolve) => {
			const secs = parseFloat(delayText)
			if (secs > 0) setTimeout(resolve, secs * 1000)
			else resolve()
		})

	const timing = (value: Animated.Value, toValue: number, duration: number) =>
		Animated.timing(value, {
			toValue,
			duration,
			useNativeDriver: USE_NATIVE_DRIVER,
		})

	// --- Alerts ---

	const onSimpleAlert = async () => {
		await waitForDelay()
		showAlert('Simple Alert', 'This is a simple alert dialog.')
	}

	const onAcceptCancelAlert = async () => {
		await waitForDelay()
		askYesNo('Question', 'Do you want to proceed?', () =>
			showAlert('Result', 'You chose: Yes'),
		)
	}

	const onPrompt = async () => {
		await waitForDelay()
		if (Platform.OS === 'ios') {
			Alert.prompt(
				'Prompt',
				'Enter your name:',
				(result) => {
					if (result != null) {
						showAlert('Prompt Result', `You entered: ${result}`)
					}
				},
				'plain-text',
				'',
				'default',
			)
		} else {
			setPromptText('')
			setPromptVisible(true)
		}
	}

	// --- Bottom sheets / overlays ---

	const onActionSheet = async () => {
		await waitForDelay()
		if (Platform.OS === 'ios') {
			ActionSheetIOS.showActionSheetWithOptions(
				{
					title: 'Action Sheet: Choose an option',
					options: [
						'Cancel',
						'Delete',
						'Option A',
						'Option B',
						'Option C',
					],
					cancelButtonIndex: 0,
					destructiveButtonIndex: 1,
				},
				(index) => console.log(`Action Sheet selection: ${index}`),
			)
		} else {
			setActionSheetVisible(true)
		}
	}

	const showSlideUp = async () => {
		await waitForDelay()
		slideUpY.setValue(400)
		setSlideUpVisible(true)
		timing(slideUpY, 0, 300).start()
	}

	const dismissSlideUp = () => {
		timing(slideUpY, 400, 250).start(() => setSlideUpVisible(false))
	}

	const showPopupCard = async () => {
		await waitForDelay()
		const secs = parseInt(delayText, 10) > 0 ? parseInt(delayText, 10) : 8
		clearCountdownTimer()
		setCountdown(secs)
		cardScale.setValue(0.8)
		cardOpacity.setValue(0)
		setPopupCardVisible(true)
		Animated.parallel([
			timing(cardScale, 1, 250),
			timing(cardOpacity, 1, 250),
		]).start()
		let remaining = secs
		countdownTimer.current = setInterval(() => {
			remaining -= 1
			setCountdown(remaining)
			if (remaining <= 0) dismissPopupCard()
		}, 1000)
	}

	const dismissPopupCard = () => {
		clearCountdownTimer()
		Animated.parallel([
			timing(cardScale, 0.8, 200),
			timing(cardOpacity, 0, 200),
		]).start(() => setPopupCardVisible(false))
	}

	const onModalSheet = async () => {
		await waitForDelay()
		setModalSheetVisible(true)
	}

	const onModalSlideSheet = async () => {
		await waitForDelay()
		modalSlideY.setValue(400)
		setModalSlideVisible(true)
		timing(modalSlideY, 0, 300).start()
	}

	const dismissModalSlide = () => {
		timing(modalSlideY, 400, 250).start(() => setModalSlideVisible(false))
	}

	// --- Navigation ---

	const onCreditCardViewer = async () => {
		await waitForDelay()
		router.push('/credit-card')
	}

	// --- Tooltip ---

	const onTooltip = async () => {
		await waitForDelay()
		setTooltipVisible(true)
		tooltipOpacity.setValue(0)
		timing(tooltipOpacity, 1, 200).start()
		const delaySecs = parseFloat(delayText)
		const stay = delaySecs > 0 ? delaySecs * 1000 : 2000
		setTimeout(() => {
			timing(tooltipOpacity, 0, 200).start(() => setTooltipVisible(false))
		}, stay)
	}

	const pad = (n: number) =>
		String(Math.floor(Math.max(n, 0))).padStart(2, '0')
	const countdownLabel = `${pad(countdown / 60)}:${pad(countdown % 60)}`

	return (
		<ExampleScreen>
			<ScrollView contentContainerStyle={styles.scroll}>
				<View style={styles.delayRow}>
					<Text style={styles.label}>Show Delay (s):</Text>
					<TextInput
						style={styles.delayInput}
						value={delayText}
						onChangeText={setDelayText}
						keyboardType="numeric"
					/>
				</View>

				<SectionHeader title="Alerts" />
				<WebNote>
					alerts use window.alert / window.confirm, which the browser
					draws outside the page, so they don't appear in replays.
				</WebNote>
				<View style={exampleStyles.row}>
					<Btn label="Simple Alert" onPress={onSimpleAlert} />
					<Btn
						label="Accept / Cancel"
						onPress={onAcceptCancelAlert}
					/>
					<Btn label="Prompt" onPress={onPrompt} />
				</View>

				<SectionHeader title="Bottom Sheets" topSpacing />
				<View style={exampleStyles.col}>
					<Btn
						label={
							Platform.OS === 'ios'
								? 'Action Sheet (native)'
								: 'Action Sheet (modal stand-in)'
						}
						onPress={onActionSheet}
					/>
					<Btn
						label="Slide-up Sheet (view tree)"
						onPress={showSlideUp}
					/>
					<Btn label="Centered Popup Card" onPress={showPopupCard} />
					<Btn label="Modal Overlay Sheet" onPress={onModalSheet} />
					<Btn
						label="Modal + Slide-up Sheet"
						onPress={onModalSlideSheet}
					/>
				</View>

				<SectionHeader title="Navigation" topSpacing />
				<View style={exampleStyles.col}>
					<Btn
						label="Credit Card Viewer (push)"
						onPress={onCreditCardViewer}
					/>
				</View>

				<SectionHeader title="Tooltip" topSpacing />
				<View style={exampleStyles.row}>
					<Btn label="Show Tooltip Popup" onPress={onTooltip} />
				</View>
			</ScrollView>

			{/* In-tree overlays (not inside any Modal) */}

			{slideUpVisible && (
				<Pressable style={styles.dimBottom} onPress={dismissSlideUp}>
					<Animated.View
						style={[
							styles.sheet,
							{ transform: [{ translateY: slideUpY }] },
						]}
					>
						<Pressable>
							<SheetContent
								title="Slide-up Sheet (View Tree)"
								body="Built from regular RN views with slide-up animation. Lives in the normal component tree — SR should capture this."
								onClose={dismissSlideUp}
							/>
						</Pressable>
					</Animated.View>
				</Pressable>
			)}

			{popupCardVisible && (
				<Pressable style={styles.dimCenter} onPress={dismissPopupCard}>
					<Animated.View
						style={[
							styles.card,
							{
								transform: [{ scale: cardScale }],
								opacity: cardOpacity,
							},
						]}
					>
						<Pressable>
							<View style={styles.cardHeader}>
								<View>
									<Text style={styles.cardTitle}>
										Testing...
									</Text>
									<Text style={styles.cardSubtitle}>
										Sample subtitle
									</Text>
								</View>
								<TouchableOpacity
									onPress={dismissPopupCard}
									hitSlop={8}
								>
									<Text style={styles.cardCloseText}>✕</Text>
								</TouchableOpacity>
							</View>
							<View style={styles.timerCircle}>
								<Text style={styles.timerLabel}>
									{countdownLabel}
								</Text>
								<Text style={styles.timerSub}>
									Time Remaining
								</Text>
							</View>
							<Btn
								label="Stop"
								onPress={dismissPopupCard}
								variant="accent"
							/>
							<Text style={styles.cardFooter}>
								Device is unresponsive
							</Text>
						</Pressable>
					</Animated.View>
				</Pressable>
			)}

			{tooltipVisible && (
				<Animated.View
					pointerEvents="none"
					style={[styles.tooltip, { opacity: tooltipOpacity }]}
				>
					<Text style={styles.tooltipText}>
						This is a custom tooltip popup!
					</Text>
				</Animated.View>
			)}

			{/* Modal overlays */}

			<Modal
				visible={modalSheetVisible || actionSheetVisible}
				transparent
				animationType="slide"
				onRequestClose={() => {
					setModalSheetVisible(false)
					setActionSheetVisible(false)
				}}
			>
				<Pressable
					style={styles.dimBottom}
					onPress={() => {
						setModalSheetVisible(false)
						setActionSheetVisible(false)
					}}
				>
					<Pressable style={styles.sheet}>
						{actionSheetVisible ? (
							<SheetContent
								title="Action Sheet: Choose an option"
								body="Stand-in for the iOS native action sheet, rendered in a <Modal>."
								onOption={(option) => {
									console.log(
										`Action Sheet selection: ${option}`,
									)
									setActionSheetVisible(false)
								}}
								onClose={() => setActionSheetVisible(false)}
							/>
						) : (
							<SheetContent
								title="Modal Overlay Sheet"
								body="Presented via React Native <Modal transparent animationType='slide'>. Tests whether SR captures content rendered in a Modal window."
								onClose={() => setModalSheetVisible(false)}
							/>
						)}
					</Pressable>
				</Pressable>
			</Modal>

			<Modal
				visible={modalSlideVisible}
				transparent
				animationType="fade"
				onRequestClose={dismissModalSlide}
			>
				<Pressable style={styles.dimBottom} onPress={dismissModalSlide}>
					<Animated.View
						style={[
							styles.sheet,
							{ transform: [{ translateY: modalSlideY }] },
						]}
					>
						<Pressable>
							<SheetContent
								title="Modal + Slide-up Sheet"
								body="A slide-up sheet inside a transparent <Modal animationType='fade'>. Tests SR capture when a Modal window and a custom slide animation are combined."
								onClose={dismissModalSlide}
							/>
						</Pressable>
					</Animated.View>
				</Pressable>
			</Modal>

			{Platform.OS !== 'ios' && (
				<Modal
					visible={promptVisible}
					transparent
					animationType="fade"
					onRequestClose={() => setPromptVisible(false)}
				>
					<KeyboardAvoidingView
						style={styles.dimCenter}
						behavior="padding"
					>
						<Pressable>
							<View style={styles.promptCard}>
								<Text style={styles.promptTitle}>Prompt</Text>
								<Text style={styles.sheetBody}>
									Enter your name:
								</Text>
								<TextInput
									style={styles.promptInput}
									value={promptText}
									onChangeText={setPromptText}
									placeholder="Name..."
									placeholderTextColor="#888"
									autoFocus
								/>
								<View style={styles.promptButtons}>
									<Btn
										label="Cancel"
										onPress={() => setPromptVisible(false)}
									/>
									<Btn
										label="OK"
										variant="accent"
										onPress={() => {
											setPromptVisible(false)
											showAlert(
												'Prompt Result',
												`You entered: ${promptText}`,
											)
										}}
									/>
								</View>
							</View>
						</Pressable>
					</KeyboardAvoidingView>
				</Modal>
			)}
		</ExampleScreen>
	)
}

const CARD_BG = '#1C1B1F'
const ACCENT = '#3F51B5'

const styles = StyleSheet.create({
	scroll: {
		padding: 16,
		paddingBottom: 100,
	},
	delayRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		marginBottom: 16,
	},
	label: {
		color: '#fff',
	},
	delayInput: {
		color: '#fff',
		backgroundColor: '#333',
		borderRadius: 4,
		paddingHorizontal: 10,
		paddingVertical: 4,
		width: 60,
		textAlign: 'center',
	},
	dimBottom: {
		position: 'absolute',
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
		backgroundColor: 'rgba(0,0,0,0.5)',
		justifyContent: 'flex-end',
	},
	dimCenter: {
		position: 'absolute',
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
		backgroundColor: 'rgba(0,0,0,0.5)',
		justifyContent: 'center',
		alignItems: 'center',
	},
	sheet: {
		backgroundColor: CARD_BG,
		borderTopLeftRadius: 20,
		borderTopRightRadius: 20,
		padding: 20,
		gap: 8,
	},
	handle: {
		width: 40,
		height: 4,
		borderRadius: 2,
		backgroundColor: '#888',
		alignSelf: 'center',
		marginBottom: 8,
	},
	sheetTitle: {
		color: '#fff',
		fontSize: 20,
		fontWeight: 'bold',
		marginBottom: 4,
	},
	sheetBody: {
		color: '#CAC4D0',
		marginBottom: 8,
	},
	card: {
		width: 320,
		backgroundColor: '#fff',
		borderRadius: 16,
		padding: 24,
		gap: 12,
	},
	cardHeader: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'flex-start',
	},
	cardTitle: {
		fontSize: 20,
		fontWeight: 'bold',
		color: '#1C1B1F',
	},
	cardSubtitle: {
		fontSize: 14,
		color: '#666',
	},
	cardCloseText: {
		fontSize: 18,
		color: '#666',
		padding: 4,
	},
	timerCircle: {
		width: 160,
		height: 160,
		borderRadius: 80,
		borderWidth: 3,
		borderColor: ACCENT,
		alignSelf: 'center',
		justifyContent: 'center',
		alignItems: 'center',
	},
	timerLabel: {
		fontSize: 36,
		fontWeight: 'bold',
		color: '#1C1B1F',
	},
	timerSub: {
		fontSize: 12,
		color: '#999',
	},
	cardFooter: {
		textAlign: 'center',
		fontSize: 13,
		color: '#666',
	},
	tooltip: {
		position: 'absolute',
		alignSelf: 'center',
		top: '50%',
		backgroundColor: '#333',
		borderRadius: 8,
		paddingVertical: 10,
		paddingHorizontal: 16,
	},
	tooltipText: {
		color: '#fff',
		fontSize: 14,
	},
	promptCard: {
		width: 300,
		backgroundColor: CARD_BG,
		borderRadius: 12,
		padding: 24,
		gap: 12,
	},
	promptTitle: {
		fontSize: 20,
		fontWeight: 'bold',
		color: '#fff',
	},
	promptInput: {
		borderWidth: 1,
		borderColor: '#555',
		borderRadius: 6,
		padding: 10,
		color: '#fff',
	},
	promptButtons: {
		flexDirection: 'row',
		justifyContent: 'flex-end',
		gap: 8,
	},
})
