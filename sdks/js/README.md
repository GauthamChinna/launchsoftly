# @launchsoftly/js

Isomorphic **LaunchSoftly** feature-flag client SDK for the browser, React Native and Node.js.

It connects to the LaunchSoftly gateway stream (`/v1/stream`), keeps a flag
snapshot in memory, and evaluates flags **locally** — so `variation()` is
synchronous and keeps working through network blips. The evaluation engine and
wire types are bundled in; you install a single package with no runtime
dependencies.

## Install

```sh
npm install @launchsoftly/js
```

## Usage

```ts
import { LaunchSoftlyClient } from "@launchsoftly/js";

const client = new LaunchSoftlyClient({
  gatewayUrl: "https://gateway.launchsoftly.example",
  sdkKey: "client-xxxxxxxx", // a client-side SDK key for one environment
});

await client.start(); // opens the stream and loads the first snapshot

const context = { key: "user-123", attributes: { plan: "pro" } };

// Synchronous, offline-tolerant evaluation with a default fallback.
if (client.variation("new-checkout", context, false) === true) {
  // …serve the new checkout
}

// Full detail (value + the reason it was served).
const { value, reason } = client.detail("new-checkout", context, false);

// React to flag changes pushed over the stream.
const unsubscribe = client.onChange(() => rerender());

// On teardown:
unsubscribe();
client.close();
```

## API

| Member | Description |
| --- | --- |
| `new LaunchSoftlyClient(options)` | Create a client. See options below. |
| `start(): Promise<void>` | Open the stream and load the initial snapshot. |
| `variation(key, context, default)` | Evaluate a flag synchronously; returns `default` if unknown. |
| `detail(key, context, default)` | Like `variation` but returns `{ value, variationIndex, reason }`. |
| `onChange(listener): () => void` | Subscribe to snapshot updates; returns an unsubscribe function. |
| `flushEvents(): Promise<void>` | Force-flush queued evaluation events to the gateway. |
| `close()` | Close the stream and stop event reporting. |

### `ClientOptions`

| Option | Default | Description |
| --- | --- | --- |
| `gatewayUrl` | — | Base URL of the LaunchSoftly gateway. |
| `sdkKey` | — | A **client** SDK key scoped to one environment. |
| `reconnect` | `true` | Auto-reconnect on stream drop. |
| `reconnectBaseMs` | `1000` | Base reconnect backoff (capped at 30s). |
| `sendEvents` | `true` | Report evaluation events for insights. |
| `eventsFlushIntervalMs` | `10000` | How often to flush queued events. |

## License

[MIT](./LICENSE)
