import Photos
import SwiftUI

struct SettingsView: View {
    @Environment(AppSettings.self) private var settings
    @Environment(SyncEngine.self) private var engine
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    @State private var urlDraft = ""
    @State private var tokenDraft = ""
    @State private var testResult: TestResult?
    @State private var testing = false
    @State private var photoStatus = PhotoSaver.status

    private enum TestResult {
        case ok(Int), failed(String)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("https://photo-relay.example.workers.dev", text: $urlDraft)
                        .keyboardType(.URL)
                        .textContentType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    SecureField("Token", text: $tokenDraft)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    Button {
                        Task { await test() }
                    } label: {
                        HStack {
                            Text("Test connection")
                            Spacer()
                            if testing { ProgressView() }
                        }
                    }
                    .disabled(testing || draftClient == nil)
                    if let testResult {
                        switch testResult {
                        case let .ok(count):
                            Label("Connected. \(count) image(s) waiting.", systemImage: "checkmark.circle.fill")
                                .foregroundStyle(.green)
                        case let .failed(message):
                            Label(message, systemImage: "xmark.octagon.fill")
                                .foregroundStyle(.red)
                        }
                    }
                } header: {
                    Text("Relay")
                } footer: {
                    Text("Use the same URL and UPLOAD_TOKEN as the website. The token is stored in the Keychain.")
                }

                Section {
                    LabeledContent("Access", value: photoStatusText)
                    if photoStatus == .notDetermined {
                        Button("Allow adding photos") {
                            Task {
                                _ = await PhotoSaver.ensureAuthorized()
                                photoStatus = PhotoSaver.status
                            }
                        }
                    } else if photoStatus == .denied || photoStatus == .restricted {
                        Button("Open iOS Settings") {
                            if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                        }
                    }
                } header: {
                    Text("Photos")
                } footer: {
                    Text("Photo Relay only asks to add photos; it can't see your library.")
                }

                Section {
                    Toggle("Silent push", isOn: Binding(
                        get: { settings.pushEnabled },
                        set: { engine.setPushEnabled($0) }
                    ))
                    if let status = engine.pushStatus {
                        Text(status).font(.callout).foregroundStyle(.secondary)
                    }
                } header: {
                    Text("Background delivery (optional)")
                } footer: {
                    Text("""
                    While the app is open it receives images instantly over a WebSocket, and it \
                    always checks for new images on launch and when you return to it. Silent \
                    push can also wake it in the background, but it needs a paid Apple Developer \
                    account, the Push Notifications capability and APNs secrets on the relay \
                    (see the README). iOS decides when to deliver silent pushes and never \
                    delivers them after you swipe the app away.
                    """)
                }
            }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { save() }
                        .disabled(draftClient == nil)
                }
            }
            .onAppear {
                urlDraft = settings.serverURLString
                tokenDraft = settings.token
                photoStatus = PhotoSaver.status
            }
        }
    }

    private var draftClient: RelayClient? {
        let token = tokenDraft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let url = AppSettings.normalizedURL(urlDraft), !token.isEmpty else { return nil }
        return RelayClient(baseURL: url, token: token)
    }

    private var photoStatusText: String {
        switch photoStatus {
        case .authorized, .limited: return "Allowed"
        case .denied: return "Denied"
        case .restricted: return "Restricted"
        case .notDetermined: return "Not asked yet"
        @unknown default: return "Unknown"
        }
    }

    private func test() async {
        guard let client = draftClient else { return }
        testing = true
        defer { testing = false }
        do {
            testResult = .ok(try await client.pending().count)
        } catch {
            testResult = .failed(error.localizedDescription)
        }
    }

    private func save() {
        guard let client = draftClient else { return }
        let changed = client.baseURL.absoluteString != settings.serverURLString || client.token != settings.token
        settings.serverURLString = client.baseURL.absoluteString
        settings.token = client.token
        if changed {
            engine.reconnect()
            engine.reRegisterPushIfNeeded()
            Task { await engine.sync() }
        }
        dismiss()
    }
}
