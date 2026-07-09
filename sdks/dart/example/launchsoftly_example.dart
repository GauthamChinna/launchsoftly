import 'package:launchsoftly/launchsoftly.dart';

/// Minimal example: connect, evaluate a flag, react to updates.
Future<void> main() async {
  final client = LaunchSoftlyClient(
    gatewayUrl: 'https://gateway.launchsoftly.example',
    sdkKey: 'client-xxxxxxxx',
  );

  client.onChange = () => print('flags updated');

  await client.start();

  final context = {
    'key': 'user-123',
    'attributes': {'plan': 'pro'},
  };

  final enabled = client.variation('new-checkout', context, false);
  print('new-checkout => $enabled');

  final result = client.detail('new-checkout', context, false);
  print('served ${result.value} because ${result.reason}');

  await client.stop();
}
