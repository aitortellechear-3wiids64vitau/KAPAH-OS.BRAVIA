import XCTest
@testable import KAPAH

final class KapahIOSTests: XCTestCase {
    func testNormalizeBaseUrl() {
        XCTAssertEqual(IOSBackendClient.normalizeBaseUrl("192.168.1.25:3000/"), "http://192.168.1.25:3000")
        XCTAssertEqual(IOSBackendClient.normalizeBaseUrl("https://kapah.local"), "https://kapah.local")
        XCTAssertEqual(IOSBackendClient.normalizeBaseUrl(""), "http://macbook-pro.local:3000")
    }

    func testDecodeSyncPayload() throws {
        let json = """
        {
          "operatorName": "Aitor",
          "focusMode": "Trabajo",
          "weather": {
            "online": true,
            "city": "Madrid",
            "temperatureC": 19.2,
            "conditionLabel": "Despejado"
          },
          "tasks": [
            { "id": 1, "title": "Estudiar matemáticas", "status": "pending", "priority": "high" }
          ],
          "goals": [
            { "id": 1, "title": "Aprobar matemáticas", "progress": 60 }
          ],
          "calendarEvents": [
            { "id": 1, "title": "Tutoría", "start_time": "2026-04-01T10:00", "location": "Aula 2" }
          ]
        }
        """.data(using: .utf8)!

        let summary = try JSONDecoder().decode(IOSSyncSummary.self, from: json)
        XCTAssertEqual(summary.operatorName, "Aitor")
        XCTAssertEqual(summary.tasks.first?.title, "Estudiar matemáticas")
        XCTAssertEqual(summary.weather?.city, "Madrid")
    }
}
