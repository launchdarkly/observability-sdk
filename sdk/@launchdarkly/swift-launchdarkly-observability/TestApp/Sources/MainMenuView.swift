import SwiftUI
import LaunchDarklyObservability
import LaunchDarklySessionReplay
import LaunchDarkly

enum Failure: LocalizedError {
    case test
    case crash
    case cast
    
    var errorDescription: String? {
        switch self {
        case .test:
            return "iOS: Manual error - this is a test error"
        case .crash:
            return "iOS: Manual error - this is a crash error"
        case .cast:
            return "iOS: Cast failure - failed to cast value to the expected type"
        }
    }
}

struct MainMenuView: View {
    @StateObject private var viewModel = MainMenuViewModel()
    @State private var path: [String] = []
    /// Single source of truth for the presented sheet. `nil` means none — so tracking back to
    /// "Main Menu" on dismissal is just `activeSheet != nil`.
    @State private var activeSheet: MenuSheet?
    /// The number pad fades in instead of sliding, so it is presented separately from `activeSheet`.
    @State private var isNumberPadPresented = false
    @State private var numberPadOpacity: Double = 1
    @State private var isSessionReplayEnabled: Bool = true
    @AppStorage(TestAppSettings.eventPersistenceKey) private var isEventPersistenceEnabled = true
    @AppStorage(TestAppSettings.viewHierarchyReplayKey) private var isViewHierarchyReplayEnabled = true
    @State private var selectedScenario: CrashScenario = .throwingError

    @ViewBuilder
    private func sheetContent(_ sheet: MenuSheet) -> some View {
        switch sheet {
        case .maskingOneFieldUIKit: MaskingElementsSimpleUIKitView()
        case .maskPropagationSwiftUI: NestedMaskingPropagationView()
        case .maskPropagationUIKit: NestedMaskingPropagationUIKitView()
        case .storyboard: StoryboardRootView()
        #if os(iOS)
        case .creditCardUIKit: MaskingCreditCardUIKitView()
        case .creditCardSwiftUI: MaskingCreditCardSwiftUIView()
        case .notebook: NotebookView()
        case .dialogsUIKit: DialogsUIKitView()
        case .dialogsSwiftUI: DialogsSwiftUIView()
        case .camera: CameraSampleView()
        #endif
        #if canImport(WebKit)
        case .webView: WebViewControllertView()
        #endif
        }
    }

    var body: some View {
        NavigationStack(path: $path) {
            HStack {
                Image("Logo")
                Text("LaunchDarkly Observability \(Date().formatted(.dateTime.hour().minute().second()))")
            }
            
            List {
                sessionReplaySection
                observabilitySection
                EventStorageSection()
            }
            .environment(\.defaultMinListRowHeight, 0)
            #if !os(tvOS)
            .listRowSpacing(0)
            #endif
            .background(Color.clear)
            .navigationDestination(for: String.self) { value in
                switch value {
                #if os(iOS)
                case "fruta":
                    FrutaAppView()
                #endif
                default:
                    EmptyView()
                }
            }
        }
        // Path-driven tracking so popping back to the root re-emits "Main Menu" (SwiftUI does not
        // re-run `.onAppear` on pop). "fruta" tracks itself via its own screens, so skip it here.
        .trackScreenStack(path, root: "Main Menu") { $0 == "fruta" ? nil : $0 }
        // Re-emit "Main Menu" when the presented sheet is dismissed (SwiftUI does not re-run the
        // presenter's `.onAppear` after a sheet closes).
        .trackScreenReturn("Main Menu", isPresented: activeSheet != nil || isNumberPadPresented)
        #if os(iOS)
        .onChange(of: path) { newValue in
            if !newValue.contains("fruta") {
                if AppTabNavigation.pullPushLoop > 0 {
                    DispatchQueue.main.asyncAfter(deadline: .now() + Double.random(in: 0.9...1.1)) {
                        path.append("fruta")
                    }
                }
            }
        }
        .crossDissolveCover(isPresented: $isNumberPadPresented, opacity: numberPadOpacity) {
            NumberPadView(onClose: { isNumberPadPresented = false })
        }
        #endif
        .sheet(item: $activeSheet) { sheet in
            sheetContent(sheet)
        }
    }

    // MARK: - Session Replay

    private var sessionReplaySection: some View {
        Section {
            Toggle(isOn: $isViewHierarchyReplayEnabled) {
                VStack(alignment: .leading) {
                    Text("View hierarchy capture")
                        .fontWeight(.bold)
                    Text("Off records screenshots. Takes effect at next launch")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
            .accessibilityIdentifier("session_replay.view_hierarchy_toggle")

            MaskingGridRow(title: "One TextField", uikitAction: {
                activeSheet = .maskingOneFieldUIKit
            }, swiftUIAction: nil).ldMask()

#if os(iOS)
            MaskingGridRow(title: "Credit Card", uikitAction: {
                activeSheet = .creditCardUIKit
            }) {
                activeSheet = .creditCardSwiftUI
            }
            MaskingGridRow(title: "Number Pad", uikitAction: nil) {
                isNumberPadPresented = true
            }
            HStack(spacing: 12) {
                Text("Fade to")
                // Not down to 0: the number pad still swallows touches when invisible, and its close
                // button would be impossible to find.
                Slider(value: $numberPadOpacity, in: 0.1...1)
                    .accessibilityIdentifier("number_pad.opacity_slider")
                Text(numberPadOpacity, format: .number.precision(.fractionLength(2)))
                    .monospacedDigit()
            }
            .font(.footnote)
            MaskingGridRow(title: "Mask Propagation", uikitAction: {
                activeSheet = .maskPropagationUIKit
            }) {
                activeSheet = .maskPropagationSwiftUI
            }
            MaskingGridRow(title: "Dialogs", uikitAction: {
                activeSheet = .dialogsUIKit
            }) {
                activeSheet = .dialogsSwiftUI
            }
#endif
#if os(iOS)
            MaskingGridRow(title: "Fruta", uikitAction: nil) {
                path.append("fruta")
            }
#endif
            HStack {
#if os(iOS)
                Button("Draw") {
                    activeSheet = .notebook
                }
                .accessibilityIdentifier("a-drawing")
                .buttonStyle(.borderedProminent)

                Button("Camera") {
                    activeSheet = .camera
                }
                .accessibilityIdentifier("a-camera")
                .buttonStyle(.borderedProminent)
#endif

                Button("Storyboard") {
                    activeSheet = .storyboard
                }
                .buttonStyle(.borderedProminent)
#if canImport(WebKit)
                Button("Web View") {
                    activeSheet = .webView
                }
                .buttonStyle(.borderedProminent)
#endif
            }
        } header: {
            HStack {
                Text("Session Replay")
                Spacer()
                Toggle("", isOn: $isSessionReplayEnabled)
                    .labelsHidden()
                    .onChange(of: isSessionReplayEnabled) { enabled in
                        if enabled {
                            LDReplay.shared.start()
                        } else {
                            LDReplay.shared.stop()
                        }
                    }
            }
        }
    }

    // MARK: - Observability

    private var observabilitySection: some View {
        Section("Observability") {
            Toggle(isOn: $isEventPersistenceEnabled) {
                VStack(alignment: .leading) {
                    Text("Persistence")
                        .fontWeight(.bold)
                    Text("Takes effect at next launch")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
            .accessibilityIdentifier("observability.persistence_toggle")

            Text("Identify")
                .fontWeight(.bold)

            HStack {
                Button {
                    viewModel.identifyUser()
                } label: {
                    Text("User").foregroundStyle(Colors.identifyTextColor)
                }
                .buttonStyle(.borderedProminent)
                .tint(Colors.identifyBgColor)
                .ldClick("identify.user")

                Button {
                    viewModel.identifyMulti()
                } label: {
                    Text("Multi").foregroundStyle(Colors.identifyTextColor)
                }
                .buttonStyle(.borderedProminent)
                .tint(Colors.identifyBgColor)
                .ldClick("identify.multi")

                Button {
                    viewModel.identifyAnonymous()
                } label: {
                    Text("Anon").foregroundStyle(Colors.identifyTextColor)
                }
                .buttonStyle(.borderedProminent)
                .tint(Colors.identifyBgColor)
                .ldClick("identify.anonymous")
            }

            Text("Instrumentation")
                .fontWeight(.bold)

            HStack {
                Button {
                    Task {
                        await viewModel.performNetworkRequest()
                    }
                } label: {
                    if viewModel.isNetworkInProgress {
                        ProgressView {
                            Text("get request to launchdarkly.com...")
                        }
                    } else {
                        Text("Network Request")
                    }
                }
                .buttonStyle(.borderedProminent)
                .disabled(viewModel.isNetworkInProgress)
                .ldClick("instrumentation.network_request")
            }

#if os(iOS)
            NavigationLink(destination: SystemUnderPressureView()) {
                Text("Simulate System Under Pressure")
            }
#endif

            Text("Metric")
                .fontWeight(.bold)

            HStack {
                Button("Metric") { viewModel.recordMetric() }
                    .buttonStyle(.borderedProminent)
                    .ldClick("metric.gauge")
                Button("Histogram") { viewModel.recordHistogramMetric() }
                    .buttonStyle(.borderedProminent)
                    .ldClick("metric.histogram")
                Button("Count") { viewModel.recordCounterMetric() }
                    .buttonStyle(.borderedProminent)
                    .ldClick("metric.count")
            }
            HStack {
                Button("Incremental") { viewModel.recordIncrementalMetric() }
                    .buttonStyle(.borderedProminent)
                    .ldClick("metric.incremental")
                Button("UpDownCounter") { viewModel.recordUpDownCounterMetric() }
                    .buttonStyle(.borderedProminent)
                    .ldClick("metric.up_down_counter")
            }

            Text("Track")
                .fontWeight(.bold)

            HStack {
                Button("Track (LDClient)") { viewModel.trackViaLDClient() }
                    .buttonStyle(.borderedProminent)
                    .ldClick("track.ld_client")
                Button("Track (LDObserve)") { viewModel.trackViaLDObserve() }
                    .buttonStyle(.borderedProminent)
                    .ldClick("track.ld_observe")
            }
            HStack {
                Button("Track Screen View") { viewModel.trackScreenView() }
                    .buttonStyle(.borderedProminent)
                    .ldClick("track.screen_view")
                Button("Track (Nested)") { viewModel.trackNested() }
                    .buttonStyle(.borderedProminent)
                    .ldClick("track.nested")
            }

            Text("Error")
                .fontWeight(.bold)

            Picker("", selection: $selectedScenario) {
                ForEach(CrashScenario.allCases) { scenario in
                    Text(scenario.rawValue).tag(scenario)
                }
            }
            .pickerStyle(.menu)
            .labelsHidden()
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityIdentifier("error.scenario_picker")

            HStack {
                // Handled path (on-device text stacktrace). Only for catchable scenarios.
                Button("Error") {
                    viewModel.trigger(scenario: selectedScenario, mode: .error)
                }
                .buttonStyle(.borderedProminent)
                .disabled(!selectedScenario.supportsHandled)
                .ldClick("error.record")
                .accessibilityIdentifier("error.record_button")

                // Handled path (structured ld-apple-1, symbolicated from the dSYM).
                Button("Error dSYM") {
                    viewModel.trigger(scenario: selectedScenario, mode: .errorStructured)
                }
                .buttonStyle(.borderedProminent)
                .disabled(!selectedScenario.supportsHandled)
                .ldClick("error.record_structured")
                .accessibilityIdentifier("error.record_structured_button")

                // Fatal path: always available.
                Button("Crash") {
                    viewModel.trigger(scenario: selectedScenario, mode: .crash)
                }
                .buttonStyle(.borderedProminent)
                .tint(.red)
                .ldClick("error.crash")
                .accessibilityIdentifier("error.crash_button")
            }

            Text("Logs")
                .fontWeight(.bold)

            HStack {
                Button {
                    viewModel.recordLogs()
                } label: {
                    Text("Log")
                }
                .buttonStyle(.borderedProminent)
                .ldClick("logs.log")

                Button {
                    viewModel.recordLogWithContext()
                } label: {
                    Text("Log with Context")
                }
                .buttonStyle(.borderedProminent)
                .ldClick("logs.log_with_context")
            }

            Text("Traces")
                .fontWeight(.bold)

            HStack {
                Button {
                    viewModel.recordSpanAndVariation()
                } label: {
                    Text("Span & Flag Eval")
                }
                .buttonStyle(.borderedProminent)
                .ldClick("traces.span_and_flag_eval")

                Button {
                    viewModel.triggerNestedSpans()
                } label: {
                    Text("Nested Spans")
                }
                .buttonStyle(.borderedProminent)
                .ldClick("traces.nested_spans")
            }
            Button("Fill 3 segments") { viewModel.fillSegments() }
                .buttonStyle(.borderedProminent)
                .tint(.orange)
                .accessibilityIdentifier("traces.fill_segments_button")
            Text("\(MainMenuViewModel.fillSegmentsSpans) spans × "
                 + "\(MainMenuViewModel.fillSegmentsPaddingCharacters / 1024) KiB: 512 KiB segments, kept on disk if undelivered for 5 seconds")
                .font(.footnote)
                .foregroundStyle(.secondary)
        }
    }

}

/// The set of sheets presentable from the main menu. Backing `MainMenuView.activeSheet` with a
/// single route keeps presentation (and "return to Main Menu" tracking) to one source of truth.
private enum MenuSheet: Identifiable {
    case maskingOneFieldUIKit
    case maskPropagationSwiftUI
    case maskPropagationUIKit
    case storyboard
    #if os(iOS)
    case creditCardUIKit
    case creditCardSwiftUI
    case notebook
    case dialogsUIKit
    case dialogsSwiftUI
    case camera
    #endif
    #if canImport(WebKit)
    case webView
    #endif

    var id: Self { self }
}

enum Colors {
    static let identifyTextColor = Color(
        red: 138/255,
        green: 158/255,
        blue: 255/255
    )
    
    static let identifyBgColor = Color(
        red: 18/255,
        green: 29/255,
        blue: 97/255
    )
}

private struct MaskingGridRow: View {
    let title: String
    let uikitAction: (() -> Void)?
    let swiftUIAction: (() -> Void)?

    var body: some View {
        HStack(spacing: 12) {
            Text(title)
                .frame(maxWidth: .infinity, alignment: .leading).ldMask()
            Button("UIKit") { uikitAction?() }
                .disabled(uikitAction == nil)
                .frame(maxWidth: .infinity)
                .buttonStyle(.borderedProminent)
            Button("SwiftUI") { swiftUIAction?() }
                .disabled(swiftUIAction == nil)
                .frame(maxWidth: .infinity)
                .buttonStyle(.borderedProminent)
        }
    }
}

private struct EventStorageSection: View {
    @StateObject private var inspector = EventStorageInspector()

    var body: some View {
        Section {
            Text(inspector.summary)
                .font(.callout)
                .accessibilityIdentifier("storage_summary")
            ForEach(inspector.entries) { entry in
                HStack(spacing: 6) {
                    Image(systemName: entry.isSegment ? (entry.isEmpty ? "tray" : "shippingbox") : "doc")
                        .foregroundStyle(entry.isSegment && !entry.isEmpty ? Color.accentColor : .secondary)
                    Text(entry.name)
                        .lineLimit(1)
                        .truncationMode(.middle)
                    Spacer(minLength: 4)
                    Text(describe(entry))
                        .foregroundStyle(.secondary)
                }
                .font(.caption.monospaced())
            }
        } header: {
            Text("Event storage")
        } footer: {
            #if os(tvOS)
            Text(inspector.directory.path)
            #else
            Text(inspector.directory.path)
                .textSelection(.enabled)
            #endif
        }
        .onAppear { inspector.startWatching() }
        .onDisappear { inspector.stopWatching() }
    }

    private func describe(_ entry: EventStorageInspector.Entry) -> String {
        var parts: [String] = []
        if entry.isEmpty {
            parts.append("empty")
        } else {
            parts.append(ByteCountFormatter.string(fromByteCount: Int64(entry.bytes), countStyle: .file))
        }
        if let modified = entry.modified ?? entry.opened {
            parts.append(modified.formatted(date: .omitted, time: .shortened))
        }
        return parts.joined(separator: " · ")
    }
}

#Preview {
    MainMenuView()
}
