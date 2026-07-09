/**
 * MurmurHash3 x86 32-bit — the bucketing hash for percentage rollouts.
 *
 * Chosen deliberately: it is tiny, deterministic, and trivial to reimplement
 * byte-for-byte in Kotlin, Swift and Dart, so every SDK buckets a given
 * context into the exact same slice. The shared test-vectors.json pins the
 * outputs so ports can't drift.
 */

const C1 = 0xcc9e2d51;
const C2 = 0x1b873593;

function mul32(a: number, b: number): number {
  // 32-bit integer multiply without precision loss (split into 16-bit halves).
  const aHi = (a >>> 16) & 0xffff;
  const aLo = a & 0xffff;
  return ((aLo * b + (((aHi * b) & 0xffff) << 16)) & 0xffffffff) >>> 0;
}

function rotl32(x: number, r: number): number {
  return ((x << r) | (x >>> (32 - r))) >>> 0;
}

/** Returns an unsigned 32-bit hash of the UTF-8 bytes of `input`. */
export function murmur3_32(input: string, seed = 0): number {
  const bytes = new TextEncoder().encode(input);
  const len = bytes.length;
  let h1 = seed >>> 0;
  const nblocks = len >> 2;

  for (let i = 0; i < nblocks; i++) {
    const j = i * 4;
    let k1 =
      (bytes[j]! |
        (bytes[j + 1]! << 8) |
        (bytes[j + 2]! << 16) |
        (bytes[j + 3]! << 24)) >>>
      0;
    k1 = mul32(k1, C1);
    k1 = rotl32(k1, 15);
    k1 = mul32(k1, C2);
    h1 = (h1 ^ k1) >>> 0;
    h1 = rotl32(h1, 13);
    h1 = (mul32(h1, 5) + 0xe6546b64) >>> 0;
  }

  // tail
  let k1 = 0;
  const tail = nblocks * 4;
  switch (len & 3) {
    case 3:
      k1 ^= bytes[tail + 2]! << 16;
    // falls through
    case 2:
      k1 ^= bytes[tail + 1]! << 8;
    // falls through
    case 1:
      k1 ^= bytes[tail]!;
      k1 = mul32(k1, C1);
      k1 = rotl32(k1, 15);
      k1 = mul32(k1, C2);
      h1 = (h1 ^ k1) >>> 0;
  }

  // finalization
  h1 = (h1 ^ len) >>> 0;
  h1 = (h1 ^ (h1 >>> 16)) >>> 0;
  h1 = mul32(h1, 0x85ebca6b);
  h1 = (h1 ^ (h1 >>> 13)) >>> 0;
  h1 = mul32(h1, 0xc2b2ae35);
  h1 = (h1 ^ (h1 >>> 16)) >>> 0;
  return h1 >>> 0;
}
