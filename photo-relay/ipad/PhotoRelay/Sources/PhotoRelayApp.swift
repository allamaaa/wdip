import SwiftUI

@main
struct PhotoRelayApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @Environment(\.scenePhase) private var scenePhase

    @State private var settings = AppSettings.shared
    @State private var engine = SyncEngine.shared

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environment(settings)
                .environment(engine)
        }
        .onChange(of: scenePhase, initial: true) { _, phase in
            switch phase {
            case .active:
                // Launch and every return to the foreground: open the socket and
                // drain anything that arrived while we were away.
                engine.connect()
                Task { await engine.sync() }
            case .background:
                engine.disconnect()
            default:
                break
            }
        }
    }
}
