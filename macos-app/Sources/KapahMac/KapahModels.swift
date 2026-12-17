import Foundation

public struct MacBrainResponse: Decodable {
    public let reply: String
    public let providerUsed: String?
    public let modelUsed: String?
}

public struct MacSyncSummary: Decodable {
    public let operatorName: String
    public let focusMode: String
    public let weather: MacWeather?
    public let tasks: [MacTask]
    public let goals: [MacGoal]
}

public struct MacWeather: Decodable {
    public let online: Bool
    public let city: String
    public let temperatureC: Double?
    public let conditionLabel: String
}

public struct MacTask: Decodable, Identifiable {
    public let id: Int
    public let title: String
    public let status: String
    public let priority: String
}

public struct MacGoal: Decodable, Identifiable {
    public let id: Int
    public let title: String
    public let progress: Int
}

public enum KapahMacClientError: LocalizedError {
    case invalidUrl
    case serverError(String)

    public var errorDescription: String? {
        switch self {
        case .invalidUrl:
            return "La URL del backend KAPAH no es válida."
        case .serverError(let message):
            return message
        }
    }
}

public final class KapahMacClient {
    public static func normalizeBaseUrl(_ raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return "http://127.0.0.1:3000" }
        let noSlash = trimmed.hasSuffix("/") ? String(trimmed.dropLast()) : trimmed
        if noSlash.hasPrefix("http://") || noSlash.hasPrefix("https://") {
            return noSlash
        }
        return "http://\(noSlash)"
    }

    public static func fetchSync(baseUrl: String) async throws -> MacSyncSummary {
        let clean = normalizeBaseUrl(baseUrl)
        guard let url = URL(string: "\(clean)/api/crt/sync") else {
            throw KapahMacClientError.invalidUrl
        }
        let (data, response) = try await URLSession.shared.data(from: url)
        if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
            throw KapahMacClientError.serverError("Backend respondió HTTP \(http.statusCode)")
        }
        return try JSONDecoder().decode(MacSyncSummary.self, from: data)
    }

    public static func sendChat(baseUrl: String, message: String) async throws -> MacBrainResponse {
        let clean = normalizeBaseUrl(baseUrl)
        guard let url = URL(string: "\(clean)/api/brain/chat") else {
            throw KapahMacClientError.invalidUrl
        }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.timeoutInterval = 25
        let payload: [String: Any] = ["message": message, "platform": "macos", "briefMode": false]
        request.httpBody = try JSONSerialization.data(withJSONObject: payload)

        let (data, response) = try await URLSession.shared.data(for: request)
        if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
            if let dict = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               let errMsg = dict["error"] as? String {
                throw KapahMacClientError.serverError(errMsg)
            }
            throw KapahMacClientError.serverError("Error HTTP \(http.statusCode) al conectar con la IA.")
        }
        return try JSONDecoder().decode(MacBrainResponse.self, from: data)
    }

    public static func updatePreferences(
        baseUrl: String,
        aiProvider: String,
        aiModel: String,
        rememberPreferences: Bool
    ) async throws {
        let clean = normalizeBaseUrl(baseUrl)
        guard let url = URL(string: "\(clean)/api/system/flags") else {
            throw KapahMacClientError.invalidUrl
        }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let payload: [String: Any] = [
            "aiProvider": aiProvider,
            "aiModel": aiModel,
            "rememberPreferences": rememberPreferences,
        ]
        request.httpBody = try JSONSerialization.data(withJSONObject: payload)
        let (_, response) = try await URLSession.shared.data(for: request)
        if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
            throw KapahMacClientError.serverError("No se pudieron guardar preferencias (HTTP \(http.statusCode))")
        }
    }
}
