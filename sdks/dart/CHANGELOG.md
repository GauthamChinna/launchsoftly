# Changelog

## 0.1.0

- Initial release.
- `LaunchSoftlyClient`: connect to the gateway stream, load a local flag
  snapshot, and evaluate flags synchronously with `variation` / `detail`.
- Local evaluation engine (targeting rules, segments, rollouts, semver ops)
  with murmur3 bucketing, matching the other LaunchSoftly SDKs.
- Optional evaluation-event reporting for insights.
