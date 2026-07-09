package com.launchsoftly

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/** Result of evaluating a flag. `reason` is one of OFF/TARGET_MATCH/RULE_MATCH/FALLTHROUGH/ERROR. */
data class EvalResult(val value: JsonElement, val variationIndex: Int?, val reason: String)

/**
 * Pure, deterministic flag evaluation over a decoded wire snapshot — mirrors
 * `@launchsoftly/eval-core`. Held to the shared test-vectors.json.
 */
fun evaluate(
    snapshot: JsonObject,
    flagKey: String,
    context: JsonObject,
    defaultValue: JsonElement,
): EvalResult {
    val def = snapshot["flags"]?.jsonObject?.get(flagKey)?.jsonObject
    val config = snapshot["configs"]?.jsonObject?.get(flagKey)?.jsonObject
    val segments = snapshot["segments"]?.jsonObject ?: JsonObject(emptyMap())

    if (def == null || config == null) return EvalResult(defaultValue, null, "ERROR")
    val key = (context["key"] as? JsonPrimitive)?.content
    if (key.isNullOrEmpty()) return EvalResult(defaultValue, null, "ERROR")

    // 1. Off.
    if (config["on"]?.jsonPrimitive?.booleanOrNull != true) {
        return resolveIndex(def, config["offVariation"]!!.jsonPrimitive.int, "OFF", defaultValue)
    }
    // 2. Individual targets.
    for (t in config["targets"]?.jsonArray ?: JsonArray(emptyList())) {
        val obj = t.jsonObject
        if (obj["keys"]!!.jsonArray.any { (it as JsonPrimitive).content == key }) {
            return resolveIndex(def, obj["variation"]!!.jsonPrimitive.int, "TARGET_MATCH", defaultValue)
        }
    }
    // 3. Rules (first match wins).
    for (rule in config["rules"]?.jsonArray ?: JsonArray(emptyList())) {
        if (ruleMatches(rule.jsonObject, context, segments)) {
            return resolveServe(def, flagKey, rule.jsonObject["serve"]!!.jsonObject, context, "RULE_MATCH", defaultValue)
        }
    }
    // 4. Fallthrough.
    return resolveServe(def, flagKey, config["fallthrough"]!!.jsonObject, context, "FALLTHROUGH", defaultValue)
}

private fun resolveIndex(def: JsonObject, index: Int, reason: String, defaultValue: JsonElement): EvalResult {
    val variations = def["variations"]!!.jsonArray
    if (index < 0 || index >= variations.size) return EvalResult(defaultValue, null, "ERROR")
    return EvalResult(variations[index].jsonObject["value"]!!, index, reason)
}

private fun resolveServe(
    def: JsonObject,
    flagKey: String,
    serve: JsonObject,
    context: JsonObject,
    reason: String,
    defaultValue: JsonElement,
): EvalResult {
    val variation = serve["variation"]?.jsonPrimitive?.intOrNull()
    if (variation != null) return resolveIndex(def, variation, reason, defaultValue)

    val rollout = serve["rollout"]?.jsonObject
    if (rollout != null) {
        val bucketBy = rollout["bucketBy"]?.let { (it as? JsonPrimitive)?.content }
            ?.let { stringify(getAttribute(context, it)) } ?: primString(context["key"])
        val buckets = rollout["buckets"]!!.jsonArray.map {
            RolloutBucket(it.jsonObject["variation"]!!.jsonPrimitive.int, it.jsonObject["weight"]!!.jsonPrimitive.int)
        }
        val index = pickBucket(bucketValue(flagKey, bucketBy ?: ""), buckets)
        return resolveIndex(def, index, reason, defaultValue)
    }
    return EvalResult(defaultValue, null, "ERROR")
}

private fun ruleMatches(rule: JsonObject, context: JsonObject, segments: JsonObject): Boolean =
    rule["clauses"]!!.jsonArray.all { clauseMatches(it.jsonObject, context, segments, emptySet()) }

private fun clauseMatches(clause: JsonObject, context: JsonObject, segments: JsonObject, visited: Set<String>): Boolean {
    val op = clause["op"]!!.jsonPrimitive.content
    val result: Boolean
    if (op == "segmentMatch") {
        result = clause["values"]!!.jsonArray.any { v ->
            val s = (v as? JsonPrimitive)?.takeIf { it.isString }?.content
            s != null && contextInSegment(s, context, segments, visited)
        }
    } else {
        val actual = getAttribute(context, clause["attribute"]!!.jsonPrimitive.content)
        val values = clause["values"]!!.jsonArray
        result = if (actual is JsonArray) {
            actual.any { a -> values.any { compare(op, a, it) } }
        } else {
            values.any { compare(op, actual, it) }
        }
    }
    return if (clause["negate"]?.jsonPrimitive?.booleanOrNull == true) !result else result
}

private fun contextInSegment(segKey: String, context: JsonObject, segments: JsonObject, visited: Set<String>): Boolean {
    if (visited.contains(segKey)) return false
    val segment = segments[segKey]?.jsonObject ?: return false
    val next = visited + segKey
    val key = primString(context["key"])
    if (segment["excluded"]!!.jsonArray.any { (it as JsonPrimitive).content == key }) return false
    if (segment["included"]!!.jsonArray.any { (it as JsonPrimitive).content == key }) return true
    return segment["rules"]!!.jsonArray.any { rule ->
        rule.jsonObject["clauses"]!!.jsonArray.all { clauseMatches(it.jsonObject, context, segments, next) }
    }
}

private fun getAttribute(context: JsonObject, path: String): JsonElement? {
    when (path) {
        "key" -> return context["key"]
        "kind" -> return context["kind"]
        "anonymous" -> return context["anonymous"] ?: JsonPrimitive(false)
    }
    val trimmed = if (path.startsWith("attributes.")) path.substring("attributes.".length) else path
    var current: JsonElement? = context["attributes"]
    for (part in trimmed.split(".")) {
        val obj = current as? JsonObject ?: return null
        current = obj[part]
    }
    return current
}

private fun compare(op: String, actual: JsonElement?, expected: JsonElement): Boolean = when (op) {
    "in", "equals" -> actual == expected
    "notIn", "notEquals" -> actual != expected
    "contains" -> strBoth(actual, expected) { a, b -> a.contains(b) }
    "startsWith" -> strBoth(actual, expected) { a, b -> a.startsWith(b) }
    "endsWith" -> strBoth(actual, expected) { a, b -> a.endsWith(b) }
    "greaterThan" -> numBoth(actual, expected) { a, b -> a > b }
    "lessThan" -> numBoth(actual, expected) { a, b -> a < b }
    "greaterThanOrEqual" -> numBoth(actual, expected) { a, b -> a >= b }
    "lessThanOrEqual" -> numBoth(actual, expected) { a, b -> a <= b }
    "regexMatch" -> {
        val a = str(actual); val p = str(expected)
        if (a == null || p == null) false else runCatching { Regex(p).containsMatchIn(a) }.getOrDefault(false)
    }
    else -> false
}

private fun strBoth(a: JsonElement?, b: JsonElement, f: (String, String) -> Boolean): Boolean {
    val x = str(a); val y = str(b); return if (x == null || y == null) false else f(x, y)
}
private fun numBoth(a: JsonElement?, b: JsonElement, f: (Double, Double) -> Boolean): Boolean {
    val x = num(a); val y = num(b); return if (x == null || y == null) false else f(x, y)
}
private fun str(e: JsonElement?): String? = (e as? JsonPrimitive)?.takeIf { it.isString }?.content
private fun num(e: JsonElement?): Double? = (e as? JsonPrimitive)?.doubleOrNull
private fun primString(e: JsonElement?): String? = (e as? JsonPrimitive)?.content

private fun JsonPrimitive.intOrNull(): Int? = if (isString) null else content.toIntOrNull()

private fun stringify(v: JsonElement?): String? {
    val p = v as? JsonPrimitive ?: return null
    return p.content
}
