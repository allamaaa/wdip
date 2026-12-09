import Photos
import UIKit

enum PhotoSaverError: LocalizedError {
    case notAuthorized
    case unreadableImage

    var errorDescription: String? {
        switch self {
        case .notAuthorized: return "Photo Relay can't add to your library. Allow it in Settings → Privacy & Security → Photos."
        case .unreadableImage: return "The image couldn't be decoded."
        }
    }
}

/// Writes images to the photo library with add-only access (no read access requested).
enum PhotoSaver {
    static var status: PHAuthorizationStatus {
        PHPhotoLibrary.authorizationStatus(for: .addOnly)
    }

    /// Prompts the first time; returns whether we may add photos.
    static func ensureAuthorized() async -> Bool {
        var current = status
        if current == .notDetermined {
            current = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        }
        return current == .authorized || current == .limited
    }

    static func save(_ data: Data, filename: String) async throws {
        guard await ensureAuthorized() else { throw PhotoSaverError.notAuthorized }
        do {
            // Keep the original bytes (PNG/HEIC/GIF/JPEG keep their format and metadata).
            try await add(data, filename: filename)
        } catch {
            // Formats Photos won't ingest directly (e.g. some WebP/BMP): re-encode as JPEG.
            guard let image = UIImage(data: data), let jpeg = image.jpegData(compressionQuality: 0.95) else {
                throw PhotoSaverError.unreadableImage
            }
            let base = (filename as NSString).deletingPathExtension
            try await add(jpeg, filename: base + ".jpg")
        }
    }

    private static func add(_ data: Data, filename: String) async throws {
        try await PHPhotoLibrary.shared().performChanges {
            let options = PHAssetResourceCreationOptions()
            options.originalFilename = filename
            PHAssetCreationRequest.forAsset().addResource(with: .photo, data: data, options: options)
        }
    }
}
