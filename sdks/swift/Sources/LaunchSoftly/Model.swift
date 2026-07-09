import Foundation

/// A JSON-serialisable value — a flag variation value or a context attribute.
public enum JSONValue: Codable, Equatable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    public init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() {
            self = .null
        } else if let b = try? c.decode(Bool.self) {
            self = .bool(b)
        } else if let d = try? c.decode(Double.self) {
            self = .number(d)
        } else if let s = try? c.decode(String.self) {
            self = .string(s)
        } else if let a = try? c.decode([JSONValue].self) {
            self = .array(a)
        } else if let o = try? c.decode([String: JSONValue].self) {
            self = .object(o)
        } else {
            throw DecodingError.dataCorruptedError(in: c, debugDescription: "Unsupported JSON value")
        }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let b): try c.encode(b)
        case .number(let d): try c.encode(d)
        case .string(let s): try c.encode(s)
        case .array(let a): try c.encode(a)
        case .object(let o): try c.encode(o)
        }
    }

    var asString: String? { if case .string(let s) = self { return s } else { return nil } }
    var asNumber: Double? { if case .number(let d) = self { return d } else { return nil } }
}

public struct EvalContext {
    public var key: String
    public var kind: String?
    public var anonymous: Bool?
    public var attributes: [String: JSONValue]

    public init(key: String, kind: String? = nil, anonymous: Bool? = nil, attributes: [String: JSONValue] = [:]) {
        self.key = key
        self.kind = kind
        self.anonymous = anonymous
        self.attributes = attributes
    }
}

extension EvalContext: Codable {
    enum CodingKeys: String, CodingKey { case key, kind, anonymous, attributes }
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = try c.decode(String.self, forKey: .key)
        kind = try c.decodeIfPresent(String.self, forKey: .kind)
        anonymous = try c.decodeIfPresent(Bool.self, forKey: .anonymous)
        attributes = try c.decodeIfPresent([String: JSONValue].self, forKey: .attributes) ?? [:]
    }
}

public struct Variation: Codable, Equatable {
    public var value: JSONValue
    public var name: String?
}

public struct FlagDef: Codable {
    public var key: String
    public var kind: String
    public var variations: [Variation]
}

public struct RolloutBucket: Codable {
    public var variation: Int
    public var weight: Int
}

public struct Rollout: Codable {
    public var bucketBy: String?
    public var buckets: [RolloutBucket]
}

public struct VariationOrRollout: Codable {
    public var variation: Int?
    public var rollout: Rollout?
}

public struct Clause: Codable {
    public var attribute: String
    public var op: String
    public var values: [JSONValue]
    public var negate: Bool?
}

public struct TargetingRule: Codable {
    public var id: String
    public var clauses: [Clause]
    public var serve: VariationOrRollout
}

public struct IndividualTarget: Codable {
    public var variation: Int
    public var keys: [String]
}

public struct FlagConfig: Codable {
    public var flagKey: String
    public var on: Bool
    public var targets: [IndividualTarget]
    public var rules: [TargetingRule]
    public var fallthroughServe: VariationOrRollout
    public var offVariation: Int
    public var version: Int

    enum CodingKeys: String, CodingKey {
        case flagKey, on, targets, rules
        case fallthroughServe = "fallthrough"
        case offVariation, version
    }
}

public struct Segment: Codable {
    public var key: String
    public var included: [String]
    public var excluded: [String]
    public var rules: [TargetingRule]
}

public struct EnvFlagSnapshot: Codable {
    public var envId: String
    public var flags: [String: FlagDef]
    public var configs: [String: FlagConfig]
    public var segments: [String: Segment]
    public var version: Int
}

public enum EvalReason: String {
    case off = "OFF"
    case targetMatch = "TARGET_MATCH"
    case ruleMatch = "RULE_MATCH"
    case fallthroughReason = "FALLTHROUGH"
    case error = "ERROR"
}

public struct EvalResult {
    public var value: JSONValue
    public var variationIndex: Int?
    public var reason: EvalReason
}

// --- Evaluation event reporting (flag insights) ----------------------------

/// One reported evaluation. `variationIndex` is omitted when nil (the gateway
/// treats a missing index the same as null → the "default" bucket).
struct EvalEventDTO: Codable {
    let flagKey: String
    let variationIndex: Int?
    let reasonKind: String
    let contextKey: String
    let at: String
}

struct EventBatchDTO: Codable {
    let events: [EvalEventDTO]
}

func iso8601Now() -> String {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return f.string(from: Date())
}
