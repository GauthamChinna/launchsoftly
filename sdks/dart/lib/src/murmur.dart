import 'dart:convert';

/// MurmurHash3 x86 32-bit — the bucketing hash for percentage rollouts.
/// Ported from the reference `@launchsoftly/eval-core`; pinned by the shared
/// test-vectors.json so this port cannot drift.
int murmur3_32(String input, [int seed = 0]) {
  final bytes = utf8.encode(input);
  final len = bytes.length;
  var h1 = seed & 0xFFFFFFFF;
  const c1 = 0xcc9e2d51;
  const c2 = 0x1b873593;
  final nblocks = len >> 2;

  for (var i = 0; i < nblocks; i++) {
    final j = i * 4;
    var k1 = (bytes[j] |
            (bytes[j + 1] << 8) |
            (bytes[j + 2] << 16) |
            (bytes[j + 3] << 24)) &
        0xFFFFFFFF;
    k1 = _mul32(k1, c1);
    k1 = _rotl32(k1, 15);
    k1 = _mul32(k1, c2);
    h1 ^= k1;
    h1 = _rotl32(h1, 13);
    h1 = (_mul32(h1, 5) + 0xe6546b64) & 0xFFFFFFFF;
  }

  var k1 = 0;
  final tail = nblocks * 4;
  switch (len & 3) {
    case 3:
      k1 ^= bytes[tail + 2] << 16;
      continue two;
    two:
    case 2:
      k1 ^= bytes[tail + 1] << 8;
      continue one;
    one:
    case 1:
      k1 ^= bytes[tail];
      k1 = _mul32(k1, c1);
      k1 = _rotl32(k1, 15);
      k1 = _mul32(k1, c2);
      h1 ^= k1;
  }

  h1 = (h1 ^ len) & 0xFFFFFFFF;
  h1 ^= h1 >>> 16;
  h1 = _mul32(h1, 0x85ebca6b);
  h1 ^= h1 >>> 13;
  h1 = _mul32(h1, 0xc2b2ae35);
  h1 ^= h1 >>> 16;
  return h1 & 0xFFFFFFFF;
}

int _mul32(int a, int b) => (a * b) & 0xFFFFFFFF;
int _rotl32(int x, int r) => ((x << r) | (x >>> (32 - r))) & 0xFFFFFFFF;

const bucketScale = 100000;

double bucketValue(String flagKey, String bucketBy) {
  final hash = murmur3_32('$flagKey.$bucketBy');
  return hash / 4294967296.0; // 2^32
}

int pickBucket(double value, List buckets) {
  final scaled = value * bucketScale;
  var cumulative = 0.0;
  for (final b in buckets) {
    cumulative += (b['weight'] as num).toDouble();
    if (scaled < cumulative) return b['variation'] as int;
  }
  return buckets.isNotEmpty ? buckets.last['variation'] as int : 0;
}
