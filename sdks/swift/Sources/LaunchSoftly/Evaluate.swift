import Foundation

/// Pure, deterministic flag evaluation — mirrors `@launchsoftly/eval-core`.
/// Held to the shared test-vectors.json.
public func evaluate(
    snapshot: EnvFlagSnapshot,
    flagKey: String,
    context: EvalContext,
    defaultValue: JSONValue
) -> EvalResult {
    guard let def = snapshot.flags[flagKey], let config = snapshot.configs[flagKey] else {
        return EvalResult(value: defaultValue, variationIndex: nil, reason: .error)
    }
    if context.key.isEmpty {
        return EvalResult(value: defaultValue, variationIndex: nil, reason: .error)
    }

    // 1. Off.
    if !config.on {
        return resolveIndex(def, config.offVariation, .off, defaultValue)
    }
    // 2. Individual targets.
    for target in config.targets where target.keys.contains(context.key) {
        return resolveIndex(def, target.variation, .targetMatch, defaultValue)
    }
    // 3. Rules (first match wins).
    for rule in config.rules where ruleMatches(rule, context, snapshot.segments) {
        return resolveServe(def, config.flagKey, rule.serve, context, .ruleMatch, defaultValue)
    }
    // 4. Fallthrough.
    return resolveServe(def, config.flagKey, config.fallthroughServe, context, .fallthroughReason, defaultValue)
}

private func resolveIndex(_ def: FlagDef, _ index: Int, _ reason: EvalReason, _ defaultValue: JSONValue) -> EvalResult {
    guard index >= 0, index < def.variations.count else {
        return EvalResult(value: defaultValue, variationIndex: nil, reason: .error)
    }
    return EvalResult(value: def.variations[index].value, variationIndex: index, reason: reason)
}

private func resolveServe(_ def: FlagDef, _ flagKey: String, _ serve: VariationOrRollout, _ context: EvalContext, _ reason: EvalReason, _ defaultValue: JSONValue) -> EvalResult {
    if let variation = serve.variation {
        return resolveIndex(def, variation, reason, defaultValue)
    }
    if let rollout = serve.rollout {
        let bucketBy: String
        if let by = rollout.bucketBy, let v = getAttribute(context, by) {
            bucketBy = stringify(v) ?? context.key
        } else {
            bucketBy = context.key
        }
        let index = pickBucket(bucketValue(flagKey: flagKey, bucketBy: bucketBy), rollout.buckets)
        return resolveIndex(def, index, reason, defaultValue)
    }
    return EvalResult(value: defaultValue, variationIndex: nil, reason: .error)
}

private func ruleMatches(_ rule: TargetingRule, _ context: EvalContext, _ segments: [String: Segment]) -> Bool {
    rule.clauses.allSatisfy { clauseMatches($0, context, segments, []) }
}

private func clauseMatches(_ clause: Clause, _ context: EvalContext, _ segments: [String: Segment], _ visited: Set<String>) -> Bool {
    var result: Bool
    if clause.op == "segmentMatch" {
        result = clause.values.contains { value in
            if case .string(let segKey) = value {
                return contextInSegment(segKey, context, segments, visited)
            }
            return false
        }
    } else {
        let actual = getAttribute(context, clause.attribute)
        if case .array(let items)? = actual {
            result = items.contains { a in clause.values.contains { compare(clause.op, a, $0) } }
        } else {
            result = clause.values.contains { compare(clause.op, actual, $0) }
        }
    }
    return (clause.negate ?? false) ? !result : result
}

private func contextInSegment(_ segKey: String, _ context: EvalContext, _ segments: [String: Segment], _ visited: Set<String>) -> Bool {
    if visited.contains(segKey) { return false }
    guard let segment = segments[segKey] else { return false }
    var next = visited
    next.insert(segKey)
    if segment.excluded.contains(context.key) { return false }
    if segment.included.contains(context.key) { return true }
    return segment.rules.contains { rule in
        rule.clauses.allSatisfy { clauseMatches($0, context, segments, next) }
    }
}

func getAttribute(_ context: EvalContext, _ path: String) -> JSONValue? {
    if path == "key" { return .string(context.key) }
    if path == "kind" { return context.kind.map { .string($0) } ?? .null }
    if path == "anonymous" { return .bool(context.anonymous ?? false) }

    let trimmed = path.hasPrefix("attributes.") ? String(path.dropFirst("attributes.".count)) : path
    let parts = trimmed.split(separator: ".").map(String.init)
    var current: JSONValue = .object(context.attributes)
    for part in parts {
        guard case .object(let obj) = current, let next = obj[part] else { return nil }
        current = next
    }
    return current
}

private func compare(_ op: String, _ actual: JSONValue?, _ expected: JSONValue) -> Bool {
    switch op {
    case "in", "equals": return actual == expected
    case "notIn", "notEquals": return actual != expected
    case "contains": return strEval(actual, expected) { $0.contains($1) }
    case "startsWith": return strEval(actual, expected) { $0.hasPrefix($1) }
    case "endsWith": return strEval(actual, expected) { $0.hasSuffix($1) }
    case "greaterThan": return numEval(actual, expected) { $0 > $1 }
    case "lessThan": return numEval(actual, expected) { $0 < $1 }
    case "greaterThanOrEqual": return numEval(actual, expected) { $0 >= $1 }
    case "lessThanOrEqual": return numEval(actual, expected) { $0 <= $1 }
    case "regexMatch":
        guard let a = actual?.asString, let p = expected.asString,
              let re = try? NSRegularExpression(pattern: p) else { return false }
        return re.firstMatch(in: a, range: NSRange(a.startIndex..., in: a)) != nil
    default: return false
    }
}

private func strEval(_ actual: JSONValue?, _ expected: JSONValue, _ f: (String, String) -> Bool) -> Bool {
    guard let a = actual?.asString, let b = expected.asString else { return false }
    return f(a, b)
}
private func numEval(_ actual: JSONValue?, _ expected: JSONValue, _ f: (Double, Double) -> Bool) -> Bool {
    guard let a = actual?.asNumber, let b = expected.asNumber else { return false }
    return f(a, b)
}

private func stringify(_ v: JSONValue) -> String? {
    switch v {
    case .string(let s): return s
    case .number(let d): return d == d.rounded() ? String(Int(d)) : String(d)
    case .bool(let b): return b ? "true" : "false"
    default: return nil
    }
}
