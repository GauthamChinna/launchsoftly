import XCTest
@testable import LaunchSoftly

/// Validates the Swift port against the canonical cross-language vectors
/// generated from @launchsoftly/eval-core. If this passes, the Swift SDK
/// evaluates flags identically to the reference implementation.
final class VectorsTests: XCTestCase {

    struct Vectors: Codable {
        struct Murmur: Codable { let input: String; let hash: UInt32 }
        struct Expected: Codable { let value: JSONValue; let variationIndex: Int?; let reasonKind: String }
        struct Case: Codable {
            let name: String
            let snapshot: EnvFlagSnapshot
            let flagKey: String
            let context: EvalContext
            let defaultValue: JSONValue
            let expected: Expected
        }
        let murmur3: [Murmur]
        let evaluations: [Case]
    }

    func loadVectors() throws -> Vectors {
        // Resolve packages/eval-core/test-vectors.json from this source file's path.
        var root = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { root.deleteLastPathComponent() } // …/sdks/swift/Tests/LaunchSoftlyTests/VectorsTests.swift → repo root
        let url = root.appendingPathComponent("packages/eval-core/test-vectors.json")
        let data = try Data(contentsOf: url)
        return try JSONDecoder().decode(Vectors.self, from: data)
    }

    func testMurmur3Vectors() throws {
        let vectors = try loadVectors()
        XCTAssertFalse(vectors.murmur3.isEmpty)
        for v in vectors.murmur3 {
            XCTAssertEqual(murmur3_32(v.input), v.hash, "murmur3(\(v.input))")
        }
    }

    func testEvaluationVectors() throws {
        let vectors = try loadVectors()
        XCTAssertFalse(vectors.evaluations.isEmpty)
        for v in vectors.evaluations {
            let result = evaluate(snapshot: v.snapshot, flagKey: v.flagKey, context: v.context, defaultValue: v.defaultValue)
            XCTAssertEqual(result.value, v.expected.value, "value for \(v.name)")
            XCTAssertEqual(result.variationIndex, v.expected.variationIndex, "index for \(v.name)")
            XCTAssertEqual(result.reason.rawValue, v.expected.reasonKind, "reason for \(v.name)")
        }
    }
}
