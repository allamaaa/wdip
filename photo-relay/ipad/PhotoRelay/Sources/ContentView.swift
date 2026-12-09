import SwiftUI

struct ContentView: View {
    @Environment(AppSettings.self) private var settings
    @Environment(SyncEngine.self) private var engine
    @State private var showSettings = false

    var body: some View {
        NavigationStack {
            Group {
                if settings.isConfigured {
                    content
                } else {
                    ContentUnavailableView {
                        Label("Not set up yet", systemImage: "antenna.radiowaves.left.and.right")
                    } description: {
                        Text("Enter your relay's URL and token to start receiving images.")
                    } actions: {
                        Button("Open Settings") { showSettings = true }
                            .buttonStyle(.borderedProminent)
                    }
                }
            }
            .navigationTitle("Photo Relay")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        showSettings = true
                    } label: {
                        Label("Settings", systemImage: "gearshape")
                    }
                }
            }
            .sheet(isPresented: $showSettings) {
                SettingsView()
            }
        }
    }

    private var content: some View {
        List {
            Section {
                StatusRow(connection: engine.connection, isSyncing: engine.isSyncing, lastSync: engine.lastSync)
                if let error = engine.lastError {
                    Label(error, systemImage: "exclamationmark.triangle.fill")
                        .foregroundStyle(.red)
                        .font(.callout)
                }
                Button {
                    Task { await engine.sync() }
                } label: {
                    Label("Check now", systemImage: "arrow.clockwise")
                }
                .disabled(engine.isSyncing)
            }

            Section("Saved to Photos") {
                if engine.recent.isEmpty {
                    Text("Images you send from the website appear here once they're in your library.")
                        .foregroundStyle(.secondary)
                        .font(.callout)
                } else {
                    ForEach(engine.recent) { item in
                        SavedRow(item: item)
                    }
                }
            }
        }
        .refreshable { await engine.sync() }
    }
}

private struct StatusRow: View {
    let connection: SyncEngine.Connection
    let isSyncing: Bool
    let lastSync: Date?

    var body: some View {
        HStack(spacing: 12) {
            Circle()
                .fill(color)
                .frame(width: 10, height: 10)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.headline)
                if let lastSync {
                    Text("Last checked \(lastSync, format: .relative(presentation: .named))")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            Spacer()
            if isSyncing { ProgressView() }
        }
        .accessibilityElement(children: .combine)
    }

    private var title: String {
        switch connection {
        case .connected: return "Live: waiting for images"
        case .connecting: return "Connecting…"
        case .disconnected: return "Offline: retrying"
        }
    }

    private var color: Color {
        switch connection {
        case .connected: return .green
        case .connecting: return .orange
        case .disconnected: return .red
        }
    }
}

private struct SavedRow: View {
    let item: SavedImage

    var body: some View {
        HStack(spacing: 12) {
            Group {
                if let thumb = item.thumbnail {
                    Image(uiImage: thumb).resizable().scaledToFill()
                } else {
                    Image(systemName: "photo").foregroundStyle(.secondary)
                }
            }
            .frame(width: 56, height: 56)
            .background(.quaternary)
            .clipShape(RoundedRectangle(cornerRadius: 8))

            VStack(alignment: .leading, spacing: 2) {
                Text(item.filename).lineLimit(1).truncationMode(.middle)
                Text(item.savedAt, style: .time)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
    }
}
