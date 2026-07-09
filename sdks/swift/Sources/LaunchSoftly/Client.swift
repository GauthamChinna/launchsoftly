import Foundation

/// LaunchSoftly client SDK. Subscribes to the gateway's `/v1/stream` (SSE),
/// keeps a local snapshot, and evaluates flags locally — so `variation` is
/// synchronous and offline-tolerant. Speaks only the wire protocol; it has no
/// knowledge of the backend.
public final class LaunchSoftlyClient: NSObject {
    private let gatewayURL: String
    private let sdkKey: String
    private let sendEvents: Bool
    private let eventsFlushInterval: TimeInterval
    private let lock = NSLock()
    private var snapshot: EnvFlagSnapshot?
    private var session: URLSession?
    private var task: URLSessionDataTask?
    private var buffer = Data()

    private let eventsLock = NSLock()
    private var eventQueue: [EvalEventDTO] = []
    private var flushTimer: DispatchSourceTimer?

    public var onChange: (() -> Void)?

    public init(gatewayURL: String, sdkKey: String, sendEvents: Bool = true, eventsFlushInterval: TimeInterval = 10) {
        self.gatewayURL = gatewayURL.hasSuffix("/") ? String(gatewayURL.dropLast()) : gatewayURL
        self.sdkKey = sdkKey
        self.sendEvents = sendEvents
        self.eventsFlushInterval = eventsFlushInterval
    }

    /// Opens the stream. The first snapshot arrives asynchronously; observe
    /// `onChange` (or just call `variation`, which returns the default until then).
    public func start() {
        guard let url = URL(string: "\(gatewayURL)/v1/stream") else { return }
        var request = URLRequest(url: url)
        request.setValue("Bearer \(sdkKey)", forHTTPHeaderField: "Authorization")
        request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
        request.timeoutInterval = TimeInterval(Int.max)

        let session = URLSession(configuration: .default, delegate: self, delegateQueue: nil)
        self.session = session
        let task = session.dataTask(with: request)
        self.task = task
        task.resume()

        if sendEvents {
            let timer = DispatchSource.makeTimerSource(queue: .global())
            timer.schedule(deadline: .now() + eventsFlushInterval, repeating: eventsFlushInterval)
            timer.setEventHandler { [weak self] in self?.flushEvents() }
            timer.resume()
            flushTimer = timer
        }
    }

    public func stop() {
        task?.cancel()
        session?.invalidateAndCancel()
        flushTimer?.cancel()
        flushTimer = nil
        flushEvents()
    }

    /// Synchronously evaluate a flag against the cached snapshot.
    public func variation(_ flagKey: String, _ context: EvalContext, default defaultValue: JSONValue) -> JSONValue {
        detail(flagKey, context, default: defaultValue).value
    }

    public func detail(_ flagKey: String, _ context: EvalContext, default defaultValue: JSONValue) -> EvalResult {
        lock.lock(); let snap = snapshot; lock.unlock()
        let result: EvalResult
        if let snap = snap {
            result = evaluate(snapshot: snap, flagKey: flagKey, context: context, defaultValue: defaultValue)
        } else {
            result = EvalResult(value: defaultValue, variationIndex: nil, reason: .error)
        }
        if sendEvents {
            let event = EvalEventDTO(
                flagKey: flagKey,
                variationIndex: result.variationIndex,
                reasonKind: result.reason.rawValue,
                contextKey: context.key,
                at: iso8601Now()
            )
            eventsLock.lock(); eventQueue.append(event); eventsLock.unlock()
        }
        return result
    }

    /// Sends any queued evaluation events to the gateway.
    public func flushEvents() {
        eventsLock.lock()
        guard !eventQueue.isEmpty else { eventsLock.unlock(); return }
        let batch = eventQueue
        eventQueue = []
        eventsLock.unlock()

        guard let url = URL(string: "\(gatewayURL)/v1/events"),
              let body = try? JSONEncoder().encode(EventBatchDTO(events: batch)) else { return }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("Bearer \(sdkKey)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = body
        URLSession.shared.dataTask(with: request) { [weak self] _, _, error in
            if error != nil {
                // Re-queue on failure so events aren't lost.
                self?.eventsLock.lock(); self?.eventQueue.insert(contentsOf: batch, at: 0); self?.eventsLock.unlock()
            }
        }.resume()
    }

    // MARK: - SSE frame handling

    private func handleFrame(_ frame: String) {
        var event = "message"
        var dataLines: [String] = []
        for line in frame.split(separator: "\n", omittingEmptySubsequences: false) {
            if line.hasPrefix("event:") {
                event = line.dropFirst("event:".count).trimmingCharacters(in: .whitespaces)
            } else if line.hasPrefix("data:") {
                dataLines.append(line.dropFirst("data:".count).trimmingCharacters(in: .whitespaces))
            }
        }
        guard !dataLines.isEmpty, let payload = dataLines.joined(separator: "\n").data(using: .utf8) else { return }
        let decoder = JSONDecoder()

        switch event {
        case "put":
            guard let snap = try? decoder.decode(EnvFlagSnapshot.self, from: payload) else { return }
            lock.lock(); snapshot = snap; lock.unlock()
        case "patch":
            struct Patch: Codable { let flagKey: String; let config: FlagConfig }
            guard let patch = try? decoder.decode(Patch.self, from: payload) else { return }
            lock.lock()
            if var snap = snapshot {
                snap.configs[patch.flagKey] = patch.config
                snap.version = max(snap.version, patch.config.version)
                snapshot = snap
            }
            lock.unlock()
        default:
            return // ping / unknown
        }
        onChange?()
    }
}

extension LaunchSoftlyClient: URLSessionDataDelegate {
    public func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        buffer.append(data)
        // Split on the SSE frame separator ("\n\n").
        let separator = Data([0x0a, 0x0a])
        while let range = buffer.range(of: separator) {
            let frameData = buffer.subdata(in: buffer.startIndex..<range.lowerBound)
            buffer.removeSubrange(buffer.startIndex..<range.upperBound)
            if let frame = String(data: frameData, encoding: .utf8) {
                handleFrame(frame)
            }
        }
    }
}
