package com.launchsoftly

import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import java.time.Instant
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

@Serializable
private data class EvalEventDTO(
    val flagKey: String,
    val variationIndex: Int?,
    val reasonKind: String,
    val contextKey: String,
    val at: String,
)

@Serializable
private data class EventBatchDTO(val events: List<EvalEventDTO>)

/**
 * LaunchSoftly client SDK. Subscribes to the gateway's `/v1/stream` (SSE),
 * keeps a local snapshot, and evaluates flags locally. Speaks only the wire
 * protocol — no knowledge of the backend.
 */
class LaunchSoftlyClient(
    gatewayUrl: String,
    private val sdkKey: String,
    private val sendEvents: Boolean = true,
    private val eventsFlushIntervalSeconds: Long = 10,
) {
    private val gatewayUrl: String = gatewayUrl.trimEnd('/')
    private val http: HttpClient = HttpClient.newHttpClient()
    private val json = Json { encodeDefaults = true }

    @Volatile private var snapshot: JsonObject? = null
    @Volatile private var running = false
    private var thread: Thread? = null

    private val eventQueue = ArrayList<EvalEventDTO>()
    private var flusher: ScheduledExecutorService? = null

    var onChange: (() -> Unit)? = null

    fun start() {
        running = true
        thread = Thread(::stream).apply { isDaemon = true; start() }
        if (sendEvents) {
            flusher = Executors.newSingleThreadScheduledExecutor { r -> Thread(r).apply { isDaemon = true } }
            flusher!!.scheduleAtFixedRate({ flushEvents() }, eventsFlushIntervalSeconds, eventsFlushIntervalSeconds, TimeUnit.SECONDS)
        }
    }

    fun stop() {
        running = false
        thread?.interrupt()
        flusher?.shutdown()
        flushEvents()
    }

    /** Synchronously evaluate a flag against the cached snapshot. */
    fun variation(flagKey: String, context: JsonObject, defaultValue: JsonElement): JsonElement =
        detail(flagKey, context, defaultValue).value

    fun detail(flagKey: String, context: JsonObject, defaultValue: JsonElement): EvalResult {
        val snap = snapshot
        val result = if (snap == null) EvalResult(defaultValue, null, "ERROR")
        else evaluate(snap, flagKey, context, defaultValue)
        if (sendEvents) {
            val contextKey = (context["key"] as? kotlinx.serialization.json.JsonPrimitive)?.content ?: ""
            synchronized(eventQueue) {
                eventQueue.add(EvalEventDTO(flagKey, result.variationIndex, result.reason, contextKey, Instant.now().toString()))
            }
        }
        return result
    }

    /** Sends any queued evaluation events to the gateway. */
    fun flushEvents() {
        val batch: List<EvalEventDTO>
        synchronized(eventQueue) {
            if (eventQueue.isEmpty()) return
            batch = ArrayList(eventQueue)
            eventQueue.clear()
        }
        try {
            val body = json.encodeToString(EventBatchDTO(batch))
            val req = HttpRequest.newBuilder(URI.create("$gatewayUrl/v1/events"))
                .header("Authorization", "Bearer $sdkKey")
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build()
            http.send(req, HttpResponse.BodyHandlers.discarding())
        } catch (e: Exception) {
            synchronized(eventQueue) { eventQueue.addAll(0, batch) } // re-queue on failure
        }
    }

    private fun stream() {
        val request = HttpRequest.newBuilder(URI.create("$gatewayUrl/v1/stream"))
            .header("Authorization", "Bearer $sdkKey")
            .header("Accept", "text/event-stream")
            .timeout(Duration.ofDays(1))
            .GET()
            .build()
        val response = http.send(request, HttpResponse.BodyHandlers.ofLines())

        val data = StringBuilder()
        var event = "message"
        val iterator = response.body().iterator()
        while (running && iterator.hasNext()) {
            val line = iterator.next()
            when {
                line.isEmpty() -> {
                    if (data.isNotEmpty()) handleFrame(event, data.toString())
                    data.clear(); event = "message"
                }
                line.startsWith("event:") -> event = line.substring(6).trim()
                line.startsWith("data:") -> data.append(line.substring(5).trim())
            }
        }
    }

    private fun handleFrame(event: String, payload: String) {
        val json = Json.parseToJsonElement(payload)
        when (event) {
            "put" -> snapshot = json.jsonObject
            "patch" -> {
                val snap = snapshot ?: return
                val obj = json.jsonObject
                val flagKey = obj["flagKey"]!!.jsonPrimitive.content
                val configs = snap["configs"]!!.jsonObject.toMutableMap()
                configs[flagKey] = obj["config"]!!
                val updated = snap.toMutableMap()
                updated["configs"] = JsonObject(configs)
                snapshot = JsonObject(updated)
            }
            else -> return
        }
        onChange?.invoke()
    }
}
