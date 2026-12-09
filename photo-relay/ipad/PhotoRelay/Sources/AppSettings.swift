import Foundation
import Observation
import Security

/// Server URL (UserDefaults) and token (Keychain).
@MainActor
@Observable
final class AppSettings {
    static let shared = AppSettings()

    private enum Keys {
        static let serverURL = "serverURL"
        static let token = "relayToken"
        static let pushEnabled = "pushEnabled"
    }

    var serverURLString: String {
        didSet { UserDefaults.standard.set(serverURLString, forKey: Keys.serverURL) }
    }

    var token: String {
        didSet { Keychain.set(token, account: Keys.token) }
    }

    var pushEnabled: Bool {
        didSet { UserDefaults.standard.set(pushEnabled, forKey: Keys.pushEnabled) }
    }

    private init() {
        serverURLString = UserDefaults.standard.string(forKey: Keys.serverURL) ?? ""
        token = Keychain.get(account: Keys.token) ?? ""
        pushEnabled = UserDefaults.standard.bool(forKey: Keys.pushEnabled)
    }

    var isConfigured: Bool { client != nil }

    var client: RelayClient? {
        guard let url = Self.normalizedURL(serverURLString), !token.isEmpty else { return nil }
        return RelayClient(baseURL: url, token: token)
    }

    /// Accepts "relay.example.com" or "https://relay.example.com/" and returns a clean base URL.
    static func normalizedURL(_ raw: String) -> URL? {
        var s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !s.isEmpty else { return nil }
        if !s.contains("://") { s = "https://" + s }
        while s.hasSuffix("/") { s.removeLast() }
        guard let url = URL(string: s), let scheme = url.scheme?.lowercased(),
              scheme == "https" || scheme == "http", url.host() != nil else { return nil }
        return url
    }
}

/// Minimal generic-password Keychain wrapper.
enum Keychain {
    private static let service = Bundle.main.bundleIdentifier ?? "PhotoRelay"

    static func get(account: String) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess,
              let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func set(_ value: String, account: String) {
        let base: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        SecItemDelete(base as CFDictionary)
        guard !value.isEmpty else { return }
        var add = base
        add[kSecValueData as String] = Data(value.utf8)
        // Readable after first unlock so a background push can sync while the iPad is locked.
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(add as CFDictionary, nil)
    }
}
