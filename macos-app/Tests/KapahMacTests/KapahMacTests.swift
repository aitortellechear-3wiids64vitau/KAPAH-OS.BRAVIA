import XCTest
@testable import KapahMac

final class KapahMacTests: XCTestCase {
    func testNormalizeBaseUrl() {
        XCTAssertEqual(KapahMacClient.normalizeBaseUrl("192.168.1.50:3000/"), "http://192.168.1.50:3000")
        XCTAssertEqual(KapahMacClient.normalizeBaseUrl("https://kapah.local/"), "https://kapah.local")
        XCTAssertEqual(KapahMacClient.normalizeBaseUrl(""), "http://127.0.0.1:3000")
    }
}
