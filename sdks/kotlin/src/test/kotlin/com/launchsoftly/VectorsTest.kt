package com.launchsoftly

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * Validates the Kotlin port against the canonical cross-language vectors
 * generated from @launchsoftly/eval-core. If this passes, the Kotlin SDK
 * evaluates flags identically to the reference implementation.
 */
class VectorsTest {
    private fun loadVectors(): JsonObject {
        var dir: File? = File("").absoluteFile
        repeat(8) {
            val f = File(dir, "packages/eval-core/test-vectors.json")
            if (f.exists()) return Json.parseToJsonElement(f.readText()).jsonObject
            dir = dir?.parentFile
        }
        error("Could not locate packages/eval-core/test-vectors.json")
    }

    @Test
    fun murmur3Vectors() {
        val vectors = loadVectors()
        val list = vectors["murmur3"]!!.jsonArray
        assertTrue(list.isNotEmpty())
        for (m in list) {
            val o = m.jsonObject
            val expected = o["hash"]!!.jsonPrimitive.long.toUInt()
            assertEquals(expected, murmur3_32(o["input"]!!.jsonPrimitive.content), "murmur3(${o["input"]})")
        }
    }

    @Test
    fun evaluationVectors() {
        val vectors = loadVectors()
        val list = vectors["evaluations"]!!.jsonArray
        assertTrue(list.isNotEmpty())
        for (c in list) {
            val o = c.jsonObject
            val name = o["name"]!!.jsonPrimitive.content
            val r = evaluate(
                o["snapshot"]!!.jsonObject,
                o["flagKey"]!!.jsonPrimitive.content,
                o["context"]!!.jsonObject,
                o["defaultValue"]!!,
            )
            val e = o["expected"]!!.jsonObject
            assertEquals(e["value"]!!, r.value, "value: $name")
            assertEquals((e["variationIndex"] as? JsonPrimitive)?.intOrNull, r.variationIndex, "index: $name")
            assertEquals(e["reasonKind"]!!.jsonPrimitive.content, r.reason, "reason: $name")
        }
    }
}
