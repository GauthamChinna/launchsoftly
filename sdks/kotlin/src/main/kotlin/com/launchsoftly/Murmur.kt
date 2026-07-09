package com.launchsoftly

/**
 * MurmurHash3 x86 32-bit — the bucketing hash for percentage rollouts.
 * Ported from the reference `@launchsoftly/eval-core`; pinned by the shared
 * test-vectors.json so this port cannot drift. UInt arithmetic wraps modulo
 * 2^32, matching the reference's 32-bit overflow behaviour.
 */
fun murmur3_32(input: String, seed: UInt = 0u): UInt {
    val data = input.encodeToByteArray()
    val len = data.size
    var h1 = seed
    val c1 = 0xcc9e2d51u
    val c2 = 0x1b873593u
    val nblocks = len / 4

    for (i in 0 until nblocks) {
        val j = i * 4
        var k1 = (data[j].toUInt() and 0xffu) or
            ((data[j + 1].toUInt() and 0xffu) shl 8) or
            ((data[j + 2].toUInt() and 0xffu) shl 16) or
            ((data[j + 3].toUInt() and 0xffu) shl 24)
        k1 *= c1
        k1 = (k1 shl 15) or (k1 shr 17)
        k1 *= c2
        h1 = h1 xor k1
        h1 = (h1 shl 13) or (h1 shr 19)
        h1 = h1 * 5u + 0xe6546b64u
    }

    var k1 = 0u
    val tail = nblocks * 4
    when (len and 3) {
        3 -> {
            k1 = k1 xor ((data[tail + 2].toUInt() and 0xffu) shl 16)
            k1 = k1 xor ((data[tail + 1].toUInt() and 0xffu) shl 8)
            k1 = k1 xor (data[tail].toUInt() and 0xffu)
            k1 *= c1; k1 = (k1 shl 15) or (k1 shr 17); k1 *= c2; h1 = h1 xor k1
        }
        2 -> {
            k1 = k1 xor ((data[tail + 1].toUInt() and 0xffu) shl 8)
            k1 = k1 xor (data[tail].toUInt() and 0xffu)
            k1 *= c1; k1 = (k1 shl 15) or (k1 shr 17); k1 *= c2; h1 = h1 xor k1
        }
        1 -> {
            k1 = k1 xor (data[tail].toUInt() and 0xffu)
            k1 *= c1; k1 = (k1 shl 15) or (k1 shr 17); k1 *= c2; h1 = h1 xor k1
        }
    }

    h1 = h1 xor len.toUInt()
    h1 = h1 xor (h1 shr 16)
    h1 *= 0x85ebca6bu
    h1 = h1 xor (h1 shr 13)
    h1 *= 0xc2b2ae35u
    h1 = h1 xor (h1 shr 16)
    return h1
}

const val BUCKET_SCALE = 100_000.0

fun bucketValue(flagKey: String, bucketBy: String): Double {
    val hash = murmur3_32("$flagKey.$bucketBy")
    return hash.toDouble() / 4_294_967_296.0 // 2^32
}

fun pickBucket(value: Double, buckets: List<RolloutBucket>): Int {
    val scaled = value * BUCKET_SCALE
    var cumulative = 0.0
    for (b in buckets) {
        cumulative += b.weight.toDouble()
        if (scaled < cumulative) return b.variation
    }
    return buckets.lastOrNull()?.variation ?: 0
}

data class RolloutBucket(val variation: Int, val weight: Int)
