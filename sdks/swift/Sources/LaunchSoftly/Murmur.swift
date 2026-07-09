import Foundation

/// MurmurHash3 x86 32-bit — the bucketing hash for percentage rollouts.
/// Ported byte-for-byte from the reference `@launchsoftly/eval-core`; pinned by
/// the shared test-vectors.json so this port cannot drift from the others.
public func murmur3_32(_ input: String, seed: UInt32 = 0) -> UInt32 {
    let data = Array(input.utf8)
    let len = data.count
    var h1 = seed
    let c1: UInt32 = 0xcc9e2d51
    let c2: UInt32 = 0x1b873593
    let nblocks = len / 4

    for i in 0..<nblocks {
        let j = i * 4
        var k1 = UInt32(data[j])
            | (UInt32(data[j + 1]) << 8)
            | (UInt32(data[j + 2]) << 16)
            | (UInt32(data[j + 3]) << 24)
        k1 = k1 &* c1
        k1 = (k1 << 15) | (k1 >> 17)
        k1 = k1 &* c2
        h1 ^= k1
        h1 = (h1 << 13) | (h1 >> 19)
        h1 = (h1 &* 5) &+ 0xe6546b64
    }

    var k1: UInt32 = 0
    let tail = nblocks * 4
    let rem = len & 3
    if rem >= 3 { k1 ^= UInt32(data[tail + 2]) << 16 }
    if rem >= 2 { k1 ^= UInt32(data[tail + 1]) << 8 }
    if rem >= 1 {
        k1 ^= UInt32(data[tail])
        k1 = k1 &* c1
        k1 = (k1 << 15) | (k1 >> 17)
        k1 = k1 &* c2
        h1 ^= k1
    }

    h1 ^= UInt32(truncatingIfNeeded: len)
    h1 ^= h1 >> 16
    h1 = h1 &* 0x85ebca6b
    h1 ^= h1 >> 13
    h1 = h1 &* 0xc2b2ae35
    h1 ^= h1 >> 16
    return h1
}

let bucketScale = 100_000.0

/// Stable float in [0, 1) for a bucketing key.
func bucketValue(flagKey: String, bucketBy: String) -> Double {
    let hash = murmur3_32("\(flagKey).\(bucketBy)")
    return Double(hash) / 4_294_967_296.0 // 2^32
}

func pickBucket(_ value: Double, _ buckets: [RolloutBucket]) -> Int {
    let scaled = value * bucketScale
    var cumulative = 0.0
    for b in buckets {
        cumulative += Double(b.weight)
        if scaled < cumulative { return b.variation }
    }
    return buckets.last?.variation ?? 0
}
