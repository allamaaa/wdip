import Foundation
import Observation
import UIKit

struct SavedImage: Identifiable {
    let id: String
    let filename: String
    let savedAt: Date
    let thumbnail: UIImage?
}

/// Owns the WebSocket and the fetch → save → DELETE pipeline.
@MainActor
@Observable
final class SyncEngine {
    static let shared = SyncEngine(settings: .shared)

    enum Connection: Equatable {
        case disconnected, connecting, connected
    }

    // UI state
    private(set) var connection: Connection = .disconnected
    private(set) var isSyncing = false
    private(set) var lastSync: Date?
    private(set) var lastError: String?
    private(set) var recent: [SavedImage] = []
    var pushStatus: String?

    private let settings: AppSettings
    private var currentSync: Task<Int, Never>?
    private var rerunRequested = false
    private var socketLoop: Task<Void, Never>?
    private var socket: URLSessionWebSocketTask?

    /// Ids saved to Photos whose DELETE hasn't succeeded yet. Persisted so a crash or
    /// network drop between "save" and "delete" never produces a duplicate photo.
    private var savedPendingDelete: Set<String> {
        didSet { UserDefaults.standard.set(Array(savedPendingDelete), forKey: "savedPendingDelete") }
    }

    init(settings: AppSettings) {
        self.settings = settings
        savedPendingDelete = Set(UserDefaults.standard.stringArray(forKey: "savedPendingDelete") ?? [])
    }

    // MARK: - Sync

    /// Downloads every pending image, saves it to Photos, then deletes it on the relay.
    /// Concurrent callers share one run; a call that arrives mid-run triggers one more pass.
    /// Returns the number of photos saved.
    @discardableResult
    func sync() async -> Int {
        if let running = currentSync {
            rerunRequested = true
            return await running.value
        }
        let task = Task { await self.runUntilIdle() }
        currentSync = task
        let saved = await task.value
        currentSync = nil
        return saved
    }

    private func runUntilIdle() async -> Int {
        // Ask iOS for time to finish if the app is backgrounded mid-sync.
        let bgTask = BackgroundTask()
        defer { bgTask.end() }

        isSyncing = true
        defer { isSyncing = false }
        var total = 0
        repeat {
            rerunRequested = false
            total += await syncOnce()
        } while rerunRequested
        return total
    }

    private func syncOnce() async -> Int {
        guard let client = settings.client else {
            lastError = "Add the server URL and token in Settings."
            return 0
        }
        let pending: [PendingImage]
        do {
            pending = try await client.pending()
        } catch {
            lastError = describe(error)
            return 0
        }

        var saved = 0
        var itemErrors: [String] = []
        for item in pending {
            do {
                if !savedPendingDelete.contains(item.id) {
                    let data = try await client.download(item.id)
                    try await PhotoSaver.save(data, filename: item.filename)
                    savedPendingDelete.insert(item.id)
                    saved += 1
                    remember(item, data: data)
                }
                try await client.delete(item.id)
                savedPendingDelete.remove(item.id)
            } catch PhotoSaverError.notAuthorized {
                lastError = PhotoSaverError.notAuthorized.errorDescription
                return saved // nothing else will work either
            } catch PhotoSaverError.unreadableImage {
                // Leave it on the relay (it expires after 24 h) and carry on with the rest.
                itemErrors.append("\(item.filename): couldn't be decoded")
            } catch {
                lastError = describe(error)
                return saved // network/auth problem: retry on the next trigger
            }
        }
        // Forget ids the relay no longer has (deleted elsewhere or expired).
        savedPendingDelete.formIntersection(pending.map(\.id))
        lastSync = Date()
        lastError = itemErrors.isEmpty ? nil : itemErrors.joined(separator: "\n")
        return saved
    }

    private func remember(_ item: PendingImage, data: Data) {
        let thumb = UIImage(data: data)?.preparingThumbnail(of: CGSize(width: 160, height: 160))
        recent.insert(SavedImage(id: item.id, filename: item.filename, savedAt: Date(), thumbnail: thumb), at: 0)
        if recent.count > 50 { recent.removeLast(recent.count - 50) }
    }

    // MARK: - WebSocket

    /// Opens /ws and keeps it open (with backoff) until `disconnect()`.
    func connect() {
        guard socketLoop == nil, let client = settings.client else { return }
        socketLoop = Task { [weak self] in await self?.runSocket(client) }
    }

    func disconnect() {
        socketLoop?.cancel()
        socketLoop = nil
        socket?.cancel(with: .goingAway, reason: nil)
        socket = nil
        connection = .disconnected
    }

    /// Call after the URL or token changes.
    func reconnect() {
        disconnect()
        connect()
    }

    private func runSocket(_ client: RelayClient) async {
        var backoff: Double = 1
        while !Task.isCancelled {
            connection = .connecting
            let task = URLSession.shared.webSocketTask(with: client.webSocketRequest())
            socket = task
            task.resume()

            // Keep-alive; a failed ping tears the socket down so receive() throws and we reconnect.
            let pinger = Task {
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(25))
                    if Task.isCancelled { break }
                    task.sendPing { error in
                        if error != nil { task.cancel(with: .goingAway, reason: nil) }
                    }
                }
            }

            do {
                while !Task.isCancelled {
                    let message = try await task.receive()
                    if connection != .connected {
                        // First frame is the server's "hello": we're live. Catch up on
                        // anything that arrived while the socket was down.
                        connection = .connected
                        backoff = 1
                        Task { await self.sync() }
                    }
                    if isNewImage(message) {
                        Task { await self.sync() }
                    }
                }
            } catch {
                // Closed, network change, or auth failure; fall through to retry.
            }

            pinger.cancel()
            task.cancel(with: .goingAway, reason: nil)
            if Task.isCancelled { break }
            connection = .disconnected
            try? await Task.sleep(for: .seconds(backoff))
            backoff = min(backoff * 2, 60)
        }
    }

    private func isNewImage(_ message: URLSessionWebSocketTask.Message) -> Bool {
        let data: Data?
        switch message {
        case let .string(text): data = text.data(using: .utf8)
        case let .data(d): data = d
        @unknown default: data = nil
        }
        struct Envelope: Decodable { let type: String }
        guard let data, let env = try? JSONDecoder().decode(Envelope.self, from: data) else { return false }
        return env.type == "image"
    }

    // MARK: - Push (optional)

    func setPushEnabled(_ enabled: Bool) {
        settings.pushEnabled = enabled
        if enabled {
            pushStatus = "Registering…"
            UIApplication.shared.registerForRemoteNotifications()
        } else {
            UIApplication.shared.unregisterForRemoteNotifications()
            if let token = UserDefaults.standard.string(forKey: "apnsDeviceToken"), let client = settings.client {
                Task { try? await client.unregisterDevice(token: token) }
            }
            UserDefaults.standard.removeObject(forKey: "apnsDeviceToken")
            pushStatus = nil
        }
    }

    func registerPushToken(_ token: String) async {
        UserDefaults.standard.set(token, forKey: "apnsDeviceToken")
        guard let client = settings.client else {
            pushStatus = "Got a device token, but the relay isn't configured yet."
            return
        }
        #if DEBUG
        let environment = "sandbox"
        #else
        let environment = "production"
        #endif
        do {
            try await client.registerDevice(token: token, environment: environment)
            pushStatus = "Registered with the relay."
        } catch {
            pushStatus = "Relay registration failed: \(describe(error))"
        }
    }

    /// Re-send the device token, e.g. after the server URL/token changed.
    func reRegisterPushIfNeeded() {
        guard settings.pushEnabled else { return }
        UIApplication.shared.registerForRemoteNotifications()
    }

    // MARK: -

    private func describe(_ error: Error) -> String {
        if let urlError = error as? URLError {
            switch urlError.code {
            case .notConnectedToInternet: return "No internet connection."
            case .cannotFindHost, .cannotConnectToHost, .dnsLookupFailed: return "Can't reach the relay. Check the server URL."
            case .timedOut: return "The relay timed out."
            default: break
            }
        }
        return error.localizedDescription
    }
}

/// Wraps UIApplication background time so it's ended exactly once, even on expiry.
@MainActor
private final class BackgroundTask {
    private var id: UIBackgroundTaskIdentifier = .invalid

    init() {
        id = UIApplication.shared.beginBackgroundTask(withName: "PhotoRelaySync") { [weak self] in
            // Called on the main thread; must end synchronously or iOS kills the app.
            MainActor.assumeIsolated { self?.end() }
        }
    }

    func end() {
        guard id != .invalid else { return }
        UIApplication.shared.endBackgroundTask(id)
        id = .invalid
    }
}
