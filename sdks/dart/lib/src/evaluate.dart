import 'murmur.dart';

/// Result of evaluating a flag: the resolved value, its variation index (null
/// on error/default), and the reason kind.
class EvalResult {
  final Object? value;
  final int? variationIndex;
  final String reason; // OFF | TARGET_MATCH | RULE_MATCH | FALLTHROUGH | ERROR
  const EvalResult(this.value, this.variationIndex, this.reason);
}

/// Pure, deterministic flag evaluation over a decoded wire snapshot — mirrors
/// `@launchsoftly/eval-core`. Held to the shared test-vectors.json.
EvalResult evaluate(
  Map<String, dynamic> snapshot,
  String flagKey,
  Map<String, dynamic> context,
  Object? defaultValue,
) {
  final def = (snapshot['flags'] as Map?)?[flagKey] as Map<String, dynamic>?;
  final config = (snapshot['configs'] as Map?)?[flagKey] as Map<String, dynamic>?;
  final segments = (snapshot['segments'] as Map?)?.cast<String, dynamic>() ?? {};

  if (def == null || config == null) {
    return EvalResult(defaultValue, null, 'ERROR');
  }
  final key = context['key'];
  if (key == null || (key is String && key.isEmpty)) {
    return EvalResult(defaultValue, null, 'ERROR');
  }

  // 1. Off.
  if (config['on'] != true) {
    return _resolveIndex(def, config['offVariation'] as int, 'OFF', defaultValue);
  }
  // 2. Individual targets.
  for (final t in (config['targets'] as List? ?? const [])) {
    if ((t['keys'] as List).contains(key)) {
      return _resolveIndex(def, t['variation'] as int, 'TARGET_MATCH', defaultValue);
    }
  }
  // 3. Rules (first match wins).
  for (final rule in (config['rules'] as List? ?? const [])) {
    if (_ruleMatches(rule as Map<String, dynamic>, context, segments)) {
      return _resolveServe(def, flagKey, rule['serve'] as Map<String, dynamic>, context, 'RULE_MATCH', defaultValue);
    }
  }
  // 4. Fallthrough.
  return _resolveServe(def, flagKey, config['fallthrough'] as Map<String, dynamic>, context, 'FALLTHROUGH', defaultValue);
}

EvalResult _resolveIndex(Map<String, dynamic> def, int index, String reason, Object? defaultValue) {
  final variations = def['variations'] as List;
  if (index < 0 || index >= variations.length) {
    return EvalResult(defaultValue, null, 'ERROR');
  }
  return EvalResult(variations[index]['value'], index, reason);
}

EvalResult _resolveServe(Map<String, dynamic> def, String flagKey, Map<String, dynamic> serve,
    Map<String, dynamic> context, String reason, Object? defaultValue) {
  if (serve['variation'] is int) {
    return _resolveIndex(def, serve['variation'] as int, reason, defaultValue);
  }
  final rollout = serve['rollout'] as Map<String, dynamic>?;
  if (rollout != null) {
    final bucketBy = rollout['bucketBy'] != null
        ? (_stringify(_getAttribute(context, rollout['bucketBy'] as String)) ?? context['key'] as String)
        : context['key'] as String;
    final index = pickBucket(bucketValue(flagKey, bucketBy), rollout['buckets'] as List);
    return _resolveIndex(def, index, reason, defaultValue);
  }
  return EvalResult(defaultValue, null, 'ERROR');
}

bool _ruleMatches(Map<String, dynamic> rule, Map<String, dynamic> context, Map segments) {
  return (rule['clauses'] as List).every((c) => _clauseMatches(c as Map<String, dynamic>, context, segments, {}));
}

bool _clauseMatches(Map<String, dynamic> clause, Map<String, dynamic> context, Map segments, Set<String> visited) {
  bool result;
  if (clause['op'] == 'segmentMatch') {
    result = (clause['values'] as List).any((v) => v is String && _contextInSegment(v, context, segments, visited));
  } else {
    final actual = _getAttribute(context, clause['attribute'] as String);
    if (actual is List) {
      result = actual.any((a) => (clause['values'] as List).any((v) => _compare(clause['op'] as String, a, v)));
    } else {
      result = (clause['values'] as List).any((v) => _compare(clause['op'] as String, actual, v));
    }
  }
  return (clause['negate'] == true) ? !result : result;
}

bool _contextInSegment(String segKey, Map<String, dynamic> context, Map segments, Set<String> visited) {
  if (visited.contains(segKey)) return false;
  final segment = segments[segKey] as Map<String, dynamic>?;
  if (segment == null) return false;
  final next = {...visited, segKey};
  final key = context['key'];
  if ((segment['excluded'] as List).contains(key)) return false;
  if ((segment['included'] as List).contains(key)) return true;
  return (segment['rules'] as List).any((rule) =>
      (rule['clauses'] as List).every((c) => _clauseMatches(c as Map<String, dynamic>, context, segments, next)));
}

Object? _getAttribute(Map<String, dynamic> context, String path) {
  if (path == 'key') return context['key'];
  if (path == 'kind') return context['kind'];
  if (path == 'anonymous') return context['anonymous'] ?? false;
  final trimmed = path.startsWith('attributes.') ? path.substring('attributes.'.length) : path;
  Object? current = context['attributes'];
  for (final part in trimmed.split('.')) {
    if (current is! Map) return null;
    current = current[part];
  }
  return current;
}

bool _compare(String op, Object? actual, Object? expected) {
  switch (op) {
    case 'in':
    case 'equals':
      return actual == expected;
    case 'notIn':
    case 'notEquals':
      return actual != expected;
    case 'contains':
      return actual is String && expected is String && actual.contains(expected);
    case 'startsWith':
      return actual is String && expected is String && actual.startsWith(expected);
    case 'endsWith':
      return actual is String && expected is String && actual.endsWith(expected);
    case 'greaterThan':
      return actual is num && expected is num && actual > expected;
    case 'lessThan':
      return actual is num && expected is num && actual < expected;
    case 'greaterThanOrEqual':
      return actual is num && expected is num && actual >= expected;
    case 'lessThanOrEqual':
      return actual is num && expected is num && actual <= expected;
    case 'regexMatch':
      if (actual is! String || expected is! String) return false;
      try {
        return RegExp(expected).hasMatch(actual);
      } catch (_) {
        return false;
      }
    default:
      return false;
  }
}

String? _stringify(Object? v) {
  if (v is String) return v;
  if (v is bool) return v ? 'true' : 'false';
  if (v is int) return v.toString();
  if (v is double) return v == v.roundToDouble() ? v.toInt().toString() : v.toString();
  return null;
}
