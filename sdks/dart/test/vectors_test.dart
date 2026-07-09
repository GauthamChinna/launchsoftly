// Validates the Dart port against the canonical cross-language vectors
// generated from @launchsoftly/eval-core. Dependency-free so it runs offline:
//
//   dart run test/vectors_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:launchsoftly/src/murmur.dart';
import 'package:launchsoftly/src/evaluate.dart';

void main() {
  final file = _findVectors();
  final vectors = jsonDecode(file.readAsStringSync()) as Map<String, dynamic>;

  var passed = 0;
  var failed = 0;
  void check(bool ok, String label) {
    if (ok) {
      passed++;
    } else {
      failed++;
      stderr.writeln('  ✗ $label');
    }
  }

  // murmur3 vectors
  for (final v in vectors['murmur3'] as List) {
    check(murmur3_32(v['input'] as String) == v['hash'], 'murmur3(${jsonEncode(v['input'])})');
  }

  // evaluation vectors
  for (final v in vectors['evaluations'] as List) {
    final r = evaluate(
      (v['snapshot'] as Map).cast<String, dynamic>(),
      v['flagKey'] as String,
      (v['context'] as Map).cast<String, dynamic>(),
      v['defaultValue'],
    );
    final e = v['expected'] as Map<String, dynamic>;
    final name = v['name'];
    check(_deepEquals(r.value, e['value']), 'value: $name (got ${r.value}, want ${e['value']})');
    check(r.variationIndex == e['variationIndex'], 'index: $name');
    check(r.reason == e['reasonKind'], 'reason: $name (got ${r.reason}, want ${e['reasonKind']})');
  }

  print('Dart SDK vectors: $passed passed, $failed failed');
  if (failed > 0) exit(1);
}

bool _deepEquals(Object? a, Object? b) {
  if (a is num && b is num) return a == b;
  return a == b;
}

/// Walk up from this script's directory to find the shared vectors file.
File _findVectors() {
  var dir = File.fromUri(Platform.script).parent;
  for (var i = 0; i < 8; i++) {
    final candidate = File('${dir.path}/packages/eval-core/test-vectors.json');
    if (candidate.existsSync()) return candidate;
    dir = dir.parent;
  }
  throw StateError('Could not locate packages/eval-core/test-vectors.json');
}
