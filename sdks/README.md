# LaunchSoftly SDKs

Client SDKs for four runtimes. Every SDK is thin: it subscribes to the
gateway's `/v1/stream` (SSE), keeps a local snapshot of the environment's
flags, and evaluates **locally** — so `variation()` is synchronous and
offline-tolerant. None of them import Firebase; they speak only the wire
protocol, so the backend can change without re-releasing a single SDK.

## One spec, many runtimes

The evaluation algorithm (individual targets → rules → segments → murmur3
percentage bucketing → fallthrough → default) has a single reference
implementation: [`packages/eval-core`](../packages/eval-core). Its outputs are
frozen into **canonical test vectors** that every port must reproduce exactly:

```
packages/eval-core/test-vectors.json      # generated — do not hand-edit
pnpm --filter @launchsoftly/eval-core gen:vectors   # regenerate after a spec change
```

The file contains murmur3 hash vectors and full evaluation scenarios (snapshot
+ context + expected result). Each SDK ships a test that loads this exact file
and asserts — that's what keeps the ports from drifting.

| SDK | Path | Covers | Verified here |
|-----|------|--------|---------------|
| JS/TS | [`sdks/js`](js) | browser + React Native | ✅ (eval-core tests) |
| Swift | [`sdks/swift`](swift) | iOS / macOS | ✅ `swift test` |
| Dart | [`sdks/dart`](dart) | Flutter | ✅ `dart run test/vectors_test.dart` |
| Kotlin | [`sdks/kotlin`](kotlin) | Android / JVM | build-ready (`./gradlew test`) |

## Running each SDK's vector test

```bash
# Swift
cd sdks/swift && swift test

# Dart (dependency-free, runs offline)
cd sdks/dart && dart run test/vectors_test.dart

# Kotlin (needs a Kotlin/Gradle toolchain)
cd sdks/kotlin && gradle test      # or ./gradlew test with a wrapper
```

## Usage shape (identical across runtimes)

```
client = LaunchSoftlyClient(gatewayUrl, sdkKey)   // client-side SDK key for the env
client.start()                                     // opens the SSE stream
value = client.variation("new-checkout", context, defaultValue)  // sync, local eval
```

`context` carries a stable `key` (used for sticky bucketing) plus optional
attributes used by targeting rules.

## Evaluation events (flag insights)

Every `variation()`/`detail()` call is recorded and periodically flushed to the
gateway (`POST /v1/events`), which aggregates per-flag counts for the dashboard's
Insights panel. All four SDKs implement this (opt out with `sendEvents: false`,
tune the interval via the flush-interval option). JS and Dart are verified
end-to-end against the gateway; Swift builds with it; Kotlin mirrors the same
wire contract (`EventBatch` in `packages/types`).
