import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'evaluate.dart';

/// LaunchSoftly client SDK. Subscribes to the gateway's `/v1/stream` (SSE),
/// keeps a local snapshot, and evaluates flags locally. Speaks only the wire
/// protocol — no knowledge of the backend.
class LaunchSoftlyClient {
  final String gatewayUrl;
  final String sdkKey;
  final bool sendEvents;
  final Duration eventsFlushInterval;
  final HttpClient _http = HttpClient();

  Map<String, dynamic>? _snapshot;
  StreamSubscription<String>? _sub;
  String _buffer = '';

  final List<Map<String, dynamic>> _eventQueue = [];
  Timer? _flushTimer;

  /// Called whenever the snapshot changes.
  void Function()? onChange;

  LaunchSoftlyClient({
    required String gatewayUrl,
    required this.sdkKey,
    this.sendEvents = true,
    this.eventsFlushInterval = const Duration(seconds: 10),
  }) : gatewayUrl = gatewayUrl.endsWith('/') ? gatewayUrl.substring(0, gatewayUrl.length - 1) : gatewayUrl;

  /// Opens the stream and completes once the first snapshot has arrived.
  Future<void> start() async {
    final completer = Completer<void>();
    final req = await _http.getUrl(Uri.parse('$gatewayUrl/v1/stream'));
    req.headers.set('Authorization', 'Bearer $sdkKey');
    req.headers.set('Accept', 'text/event-stream');
    final resp = await req.close();

    _sub = resp.transform(utf8.decoder).listen((chunk) {
      _buffer += chunk;
      var idx = _buffer.indexOf('\n\n');
      while (idx != -1) {
        final frame = _buffer.substring(0, idx);
        _buffer = _buffer.substring(idx + 2);
        _handleFrame(frame);
        if (_snapshot != null && !completer.isCompleted) completer.complete();
        idx = _buffer.indexOf('\n\n');
      }
    });

    if (sendEvents) {
      _flushTimer = Timer.periodic(eventsFlushInterval, (_) => flushEvents());
    }
    return completer.future;
  }

  Future<void> stop() async {
    await _sub?.cancel();
    _flushTimer?.cancel();
    await flushEvents();
    _http.close(force: true);
  }

  /// Synchronously evaluate a flag against the cached snapshot.
  Object? variation(String flagKey, Map<String, dynamic> context, Object? defaultValue) =>
      detail(flagKey, context, defaultValue).value;

  EvalResult detail(String flagKey, Map<String, dynamic> context, Object? defaultValue) {
    final snap = _snapshot;
    final result = snap == null ? EvalResult(defaultValue, null, 'ERROR') : evaluate(snap, flagKey, context, defaultValue);
    if (sendEvents) {
      _eventQueue.add({
        'flagKey': flagKey,
        'variationIndex': result.variationIndex,
        'reasonKind': result.reason,
        'contextKey': context['key'],
        'at': DateTime.now().toUtc().toIso8601String(),
      });
    }
    return result;
  }

  /// Sends any queued evaluation events to the gateway.
  Future<void> flushEvents() async {
    if (_eventQueue.isEmpty) return;
    final events = List<Map<String, dynamic>>.from(_eventQueue);
    _eventQueue.clear();
    try {
      final req = await _http.postUrl(Uri.parse('$gatewayUrl/v1/events'));
      req.headers.set('Authorization', 'Bearer $sdkKey');
      req.headers.set('Content-Type', 'application/json');
      req.add(utf8.encode(jsonEncode({'events': events})));
      final resp = await req.close();
      await resp.drain();
    } catch (_) {
      _eventQueue.insertAll(0, events); // re-queue on failure
    }
  }

  void _handleFrame(String frame) {
    var event = 'message';
    final dataLines = <String>[];
    for (final line in frame.split('\n')) {
      if (line.startsWith('event:')) {
        event = line.substring('event:'.length).trim();
      } else if (line.startsWith('data:')) {
        dataLines.add(line.substring('data:'.length).trim());
      }
    }
    if (dataLines.isEmpty) return;
    final data = jsonDecode(dataLines.join('\n')) as Map<String, dynamic>;

    if (event == 'put') {
      _snapshot = data;
    } else if (event == 'patch') {
      final snap = _snapshot;
      if (snap == null) return;
      (snap['configs'] as Map)[data['flagKey']] = data['config'];
    } else {
      return; // ping / unknown
    }
    onChange?.call();
  }
}
