import type { RolloutBucket } from "@launchsoftly/types";
import { murmur3_32 } from "./murmur.js";

/** Total weight of a rollout = 100% expressed in hundred-thousandths. */
export const BUCKET_SCALE = 100_000;

/**
 * Maps a bucketing key to a stable float in [0, 1). Sticky: the same
 * (flagKey, bucketByValue) always lands in the same place, so a user does not
 * flip between variations as long as the rollout weights are unchanged.
 */
export function bucketValue(flagKey: string, bucketBy: string): number {
  const hash = murmur3_32(`${flagKey}.${bucketBy}`);
  return hash / 0x1_0000_0000; // hash / 2^32  → [0, 1)
}

/**
 * Given a bucket value in [0,1) and weighted buckets, returns the variation
 * index whose cumulative weight window the value falls into. Falls back to the
 * last bucket's variation to absorb floating-point/weight-rounding gaps.
 */
export function pickBucket(value: number, buckets: RolloutBucket[]): number {
  const scaled = value * BUCKET_SCALE;
  let cumulative = 0;
  for (const b of buckets) {
    cumulative += b.weight;
    if (scaled < cumulative) return b.variation;
  }
  return buckets.length > 0 ? buckets[buckets.length - 1]!.variation : 0;
}
