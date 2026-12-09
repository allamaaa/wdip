import Foundation

struct PendingImage: Decodable, Identifiable, Sendable {
    let id: String
    let filename: String
    let contentType: String
    let size: Int
    let uploadedAt: String
}

enum RelayError: LocalizedError {
    case unauthorized
    case http(Int, String)

    var errorDescription: String? {
        switch self {
        case .unauthorized: return "The relay rejected the token."
        case let .http(code, message): return message.isEmpty ? "Relay returned HTTP \(code)." : "Relay error \(code): \(message)"
        }
    }
}

/// Thin wrapper around the relay's REST API.
struct RelayClient: Sendable {
    let baseURL: URL
    let token: String

    private var session: URLSession { .shared }

    func pending() async throws -> [PendingImage] {
        struct Response: Decodable { let images: [PendingImage] }
        let (data, _) = try await send(request("pending"))
        return try JSONDecoder().decode(Response.self, from: data).images
    }

    func download(_ id: String) async throws -> Data {
        let (data, _) = try await send(request("image/\(id)"))
        return data
    }

    /// Succeeds if the image is gone, including when it was already deleted.
    func delete(_ id: String) async throws {
        _ = try await send(request("image/\(id)", method: "DELETE"), allow404: true)
    }

    func registerDevice(token deviceToken: String, environment: String) async throws {
        var req = request("devices", method: "POST")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONEncoder().encode(["token": deviceToken, "environment": environment])
        _ = try await send(req)
    }

    func unregisterDevice(token deviceToken: String) async throws {
        _ = try await send(request("devices/\(deviceToken)", method: "DELETE"), allow404: true)
    }

    /// WebSocket handshake for /ws (Bearer header; URLSession supports custom headers here).
    func webSocketRequest() -> URLRequest {
        var components = URLComponents(url: baseURL.appending(path: "ws"), resolvingAgainstBaseURL: false)!
        components.scheme = components.scheme == "http" ? "ws" : "wss"
        var req = URLRequest(url: components.url!)
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        return req
    }

    // MARK: - Plumbing

    private func request(_ path: String, method: String = "GET") -> URLRequest {
        var req = URLRequest(url: baseURL.appending(path: path))
        req.httpMethod = method
        req.timeoutInterval = 60
        req.cachePolicy = .reloadIgnoringLocalCacheData
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        return req
    }

    private func send(_ req: URLRequest, allow404: Bool = false) async throws -> (Data, HTTPURLResponse) {
        let (data, response) = try await session.data(for: req)
        guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        switch http.statusCode {
        case 200 ..< 300: return (data, http)
        case 404 where allow404: return (data, http)
        case 401: throw RelayError.unauthorized
        default:
            struct ErrorBody: Decodable { let error: String }
            let message = (try? JSONDecoder().decode(ErrorBody.self, from: data))?.error ?? ""
            throw RelayError.http(http.statusCode, message)
        }
    }
}
