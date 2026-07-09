# LaunchSoftly (Swift)

LaunchSoftly feature-flag client SDK for **iOS** and **macOS** (Swift Package Manager).

It connects to the LaunchSoftly gateway stream, keeps a flag snapshot in memory,
and evaluates flags **locally** — so `variation` is synchronous and tolerant of
network blips.

## Install

Add the package in Xcode (**File ▸ Add Packages…**) or in your `Package.swift`:

```swift
dependencies: [
    .package(url: "https://github.com/GauthamChinna/launchsoftly-swift.git", from: "0.1.0"),
],
```

> SwiftPM resolves a package from the **root** of its git repository. This SDK
> lives in the `sdks/swift` directory of the LaunchSoftly monorepo, so it is
> published to a dedicated `launchsoftly-swift` repository whose root is this
> package (see `scripts/release-swift.sh` and `PUBLISHING.md`).

## Usage

```swift
import LaunchSoftly

let client = LaunchSoftlyClient(
    gatewayURL: "https://gateway.launchsoftly.example",
    sdkKey: "client-xxxxxxxx" // a client SDK key for one environment
)

client.start() // opens the stream and loads the first snapshot

let context: EvalContext = ["key": "user-123", "attributes": ["plan": "pro"]]

// Synchronous, offline-tolerant evaluation with a default fallback.
let enabled = client.variation("new-checkout", context, default: false)

// Full detail (value + the reason it was served).
let result = client.detail("new-checkout", context, default: false)

// On teardown:
client.stop()
```

## API

| Member | Description |
| --- | --- |
| `init(gatewayURL:sdkKey:sendEvents:eventsFlushInterval:)` | Create a client. |
| `start()` | Open the stream and load the initial snapshot. |
| `variation(_:_:default:)` | Evaluate a flag synchronously; returns the default if unknown. |
| `detail(_:_:default:)` | Like `variation` but returns an `EvalResult`. |
| `flushEvents()` | Force-flush queued evaluation events. |
| `stop()` | Flush events and close the stream. |

Requires iOS 13+ / macOS 11+.

## License

[MIT](LICENSE)
