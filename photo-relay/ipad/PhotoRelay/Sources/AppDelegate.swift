import UIKit

/// Only needed for the optional APNs silent-push path.
final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        if AppSettings.shared.pushEnabled {
            // Silent pushes need no user permission prompt, only this registration.
            application.registerForRemoteNotifications()
        }
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        let hex = deviceToken.map { String(format: "%02x", $0) }.joined()
        Task { @MainActor in
            await SyncEngine.shared.registerPushToken(hex)
        }
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        Task { @MainActor in
            SyncEngine.shared.pushStatus = "Registration failed: \(error.localizedDescription)"
        }
    }

    /// A `content-available` push wakes the app in the background for ~30 seconds.
    func application(
        _ application: UIApplication,
        didReceiveRemoteNotification userInfo: [AnyHashable: Any]
    ) async -> UIBackgroundFetchResult {
        let saved = await SyncEngine.shared.sync()
        return saved > 0 ? .newData : .noData
    }
}
