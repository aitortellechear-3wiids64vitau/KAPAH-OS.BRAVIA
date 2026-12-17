import Foundation

public struct IOSBrainResponse: Decodable {
    public let reply: String
    public let providerUsed: String?
    public let modelUsed: String?
}

public struct IOSSyncSummary: Decodable {
    public let operatorName: String
    public let focusMode: String
    public let weather: IOSWeather?
    public let tasks: [IOSTask]
    public let goals: [IOSGoal]
    public let calendarEvents: [IOSCalendarEvent]
}

public struct IOSWeather: Decodable {
    public let online: Bool
    public let city: String
    public let temperatureC: Double?
    public let conditionLabel: String
}

public struct IOSTask: Decodable, Identifiable {
    public let id: Int
    public let title: String
    public let status: String
    public let priority: String
}

public struct IOSGoal: Decodable, Identifiable {
    public let id: Int
    public let title: String
    public let progress: Int
}

public struct IOSCalendarEvent: Decodable, Identifiable {
    public let id: Int
    public let title: String
    public let start_time: String
    public let location: String
}

public enum IOSBackendError: LocalizedError {
    case invalidUrl
    case serverError(String)

    public var errorDescription: String? {
        switch self {
        case .invalidUrl:
            return "La dirección del servidor KAPAH no es válida."
        case .serverError(let message):
            return message
        }
    }
}

public final class IOSBackendClient {
    public static func normalizeBaseUrl(_ raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return "http://macbook-pro.local:3000" }
        let noSlash = trimmed.hasSuffix("/") ? String(trimmed.dropLast()) : trimmed
        if noSlash.hasPrefix("http://") || noSlash.hasPrefix("https://") {
            return noSlash
        }
        return "http://\(noSlash)"
    }

    public static func fetchSync(baseUrl: String) async throws -> IOSSyncSummary {
        let clean = normalizeBaseUrl(baseUrl)
        guard let url = URL(string: "\(clean)/api/crt/sync") else {
            throw IOSBackendError.invalidUrl
        }
        var request = URLRequest(url: url)
        request.timeoutInterval = 12
        let (data, response) = try await URLSession.shared.data(for: request)
        if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
            throw IOSBackendError.serverError("Backend respondió HTTP \(http.statusCode)")
        }
        return try JSONDecoder().decode(IOSSyncSummary.self, from: data)
    }

    public static func sendChat(baseUrl: String, message: String) async throws -> IOSBrainResponse {
        let clean = normalizeBaseUrl(baseUrl)
        guard let url = URL(string: "\(clean)/api/brain/chat") else {
            throw IOSBackendError.invalidUrl
        }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.timeoutInterval = 25
        let payload: [String: Any] = ["message": message, "platform": "ios", "briefMode": false]
        request.httpBody = try JSONSerialization.data(withJSONObject: payload)

        let (data, response) = try await URLSession.shared.data(for: request)
        if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
            if let dict = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               let errMsg = dict["error"] as? String {
                throw IOSBackendError.serverError(errMsg)
            }
            throw IOSBackendError.serverError("Error HTTP \(http.statusCode) al consultar KAPAH Brain.")
        }
        return try JSONDecoder().decode(IOSBrainResponse.self, from: data)
    }

    public static func updatePreferences(
        baseUrl: String,
        aiProvider: String,
        aiModel: String,
        rememberPreferences: Bool
    ) async throws {
        let clean = normalizeBaseUrl(baseUrl)
        guard let url = URL(string: "\(clean)/api/system/flags") else {
            throw IOSBackendError.invalidUrl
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
            throw IOSBackendError.serverError("No se pudieron guardar preferencias (HTTP \(http.statusCode))")
        }
    }
}
