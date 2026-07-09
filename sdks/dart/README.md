# launchsoftly

LaunchSoftly feature-flag client SDK for **Dart** and **Flutter**.

It connects to the LaunchSoftly gateway stream, keeps a flag snapshot in memory,
and evaluates flags **locally** — so `variation()` is synchronous and tolerant
of network blips.

## Install

```yaml
dependencies:
  launchsoftly: ^0.1.0
```

## Usage

```dart
import 'package:launchsoftly/launchsoftly.dart';

Future<void> main() async {
  final client = LaunchSoftlyClient(
    gatewayUrl: 'https://gateway.launchsoftly.example',
    sdkKey: 'client-xxxxxxxx', // a client SDK key for one environment
  );

  await client.start(); // opens the stream and loads the first snapshot

  final context = {'key': 'user-123', 'attributes': {'plan': 'pro'}};

  // Synchronous, offline-tolerant evaluation with a default fallback.
  final enabled = client.variation('new-checkout', context, false);
  if (enabled == true) {
    // …serve the new checkout
  }

  // Full detail (value + the reason it was served).
  final result = client.detail('new-checkout', context, false);
  print('${result.value} — ${result.reason}');

  // React to flag changes pushed over the stream.
  client.onChange = () => print('flags updated');

  await client.stop(); // flushes queued events and closes the stream
}
```

## API

| Member | Description |
| --- | --- |
| `LaunchSoftlyClient({gatewayUrl, sdkKey, sendEvents, eventsFlushInterval})` | Create a client. |
| `start()` | Open the stream and load the initial snapshot. |
| `variation(key, context, default)` | Evaluate a flag synchronously; returns `default` if unknown. |
| `detail(key, context, default)` | Like `variation` but returns an `EvalResult`. |
| `onChange` | Set a callback invoked on snapshot updates. |
| `flushEvents()` | Force-flush queued evaluation events. |
| `stop()` | Flush events and close the stream. |

## License

[MIT](LICENSE)
