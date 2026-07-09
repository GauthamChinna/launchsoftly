# LaunchSoftly (Kotlin / JVM)

LaunchSoftly feature-flag client SDK for the **JVM** (Kotlin & Java).

It connects to the LaunchSoftly gateway stream, keeps a flag snapshot in memory,
and evaluates flags **locally** — so `variation` is synchronous and tolerant of
network blips.

## Install

Published to Maven Central as `io.github.gauthamchinna:launchsoftly`.

```kotlin
// build.gradle.kts
dependencies {
    implementation("io.github.gauthamchinna:launchsoftly:0.1.0")
}
```

```xml
<!-- Maven -->
<dependency>
  <groupId>io.github.gauthamchinna</groupId>
  <artifactId>launchsoftly</artifactId>
  <version>0.1.0</version>
</dependency>
```

## Usage

```kotlin
import com.launchsoftly.LaunchSoftlyClient
import kotlinx.serialization.json.*

val client = LaunchSoftlyClient(
    gatewayUrl = "https://gateway.launchsoftly.example",
    sdkKey = "client-xxxxxxxx", // a client SDK key for one environment
)

client.start() // opens the stream and loads the first snapshot

val context = buildJsonObject {
    put("key", "user-123")
    put("attributes", buildJsonObject { put("plan", "pro") })
}

// Synchronous, offline-tolerant evaluation with a default fallback.
val enabled = client.variation("new-checkout", context, JsonPrimitive(false))

// Full detail (value + the reason it was served).
val result = client.detail("new-checkout", context, JsonPrimitive(false))

client.stop() // flush events and close the stream
```

## API

| Member | Description |
| --- | --- |
| `LaunchSoftlyClient(gatewayUrl, sdkKey, sendEvents, eventsFlushIntervalSeconds)` | Create a client. |
| `start()` | Open the stream and load the initial snapshot. |
| `variation(flagKey, context, defaultValue)` | Evaluate a flag synchronously; returns the default if unknown. |
| `detail(flagKey, context, defaultValue)` | Like `variation` but returns an `EvalResult`. |
| `flushEvents()` | Force-flush queued evaluation events. |
| `stop()` | Flush events and close the stream. |

Requires JDK 17+.

## License

[MIT](LICENSE)
