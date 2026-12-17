package com.kapah.tv

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

data class BrainReply(
    val reply: String,
    val providerUsed: String,
    val modelUsed: String,
)

data class TvSyncPayload(
    val operatorName: String,
    val weatherLine: String,
    val tasks: List<String>,
    val events: List<String>,
    val transitLine: String,
    val rawJson: String,
)

object KapahBackendClient {

    suspend fun fetchSync(baseUrl: String): Result<TvSyncPayload> = withContext(Dispatchers.IO) {
        if (baseUrl.isBlank()) {
            return@withContext Result.failure(IllegalStateException("URL de servidor KAPAH no configurada."))
        }
        try {
            val raw = httpGet("$baseUrl/api/crt/sync", 5500)
            Result.success(parseSyncJson(raw))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    fun parseSyncJson(raw: String): TvSyncPayload {
        val obj = JSONObject(raw)
        val operator = obj.optString("operatorName", "Aitor")
        val weatherObj = obj.optJSONObject("weather")
        val weatherLine = if (weatherObj != null && weatherObj.optBoolean("online", false)) {
            val temp = weatherObj.optDouble("temperatureC", Double.NaN)
            val cond = weatherObj.optString("conditionLabel", "")
            val city = weatherObj.optString("city", "Madrid")
            if (!temp.isNaN()) "$city: ${temp}°C · $cond" else "$city: $cond"
        } else {
            weatherObj?.optString("conditionLabel", "Clima no disponible") ?: "Clima sin conexión"
        }

        val tasksArr = obj.optJSONArray("tasks")
        val tasks = mutableListOf<String>()
        if (tasksArr != null) {
            for (i in 0 until tasksArr.length()) {
                val t = tasksArr.optJSONObject(i) ?: continue
                if (t.optString("status") != "completed") {
                    tasks.add(t.optString("title"))
                }
            }
        }

        val eventsArr = obj.optJSONArray("calendarEvents")
        val events = mutableListOf<String>()
        if (eventsArr != null) {
            for (i in 0 until eventsArr.length()) {
                val e = eventsArr.optJSONObject(i) ?: continue
                val start = e.optString("start_time").takeLast(8).take(5)
                events.add("$start · ${e.optString("title")}")
            }
        }

        val transitObj = obj.optJSONObject("transit")
        val departures = transitObj?.optJSONArray("departures")
        val transitLine = if (departures != null && departures.length() > 0) {
            val d = departures.optJSONObject(0)
            val line = d?.optString("line", "?") ?: "?"
            val dest = d?.optString("destination", "") ?: ""
            val isRt = d?.optBoolean("isRealtime", false) == true
            val mins = if (isRt && !d.isNull("estimateMinutes")) "${d.optInt("estimateMinutes")} min" else d?.optString("scheduledTime", "")
            "L$line ($dest): $mins ${if (isRt) "[Tiempo real]" else "[Programado]"}"
        } else {
            transitObj?.optString("statusMessage", "Autobús pendiente de configurar")
                ?: "Autobús sin configurar"
        }

        return TvSyncPayload(
            operatorName = operator,
            weatherLine = weatherLine,
            tasks = tasks,
            events = events,
            transitLine = transitLine,
            rawJson = raw,
        )
    }

    suspend fun sendBrainPrompt(
        baseUrl: String,
        message: String,
        briefMode: Boolean,
    ): Result<BrainReply> = withContext(Dispatchers.IO) {
        if (baseUrl.isBlank()) {
            return@withContext Result.failure(
                IllegalStateException("Servidor KAPAH no configurado. Ve a Preferencias para indicar la IP de tu Mac.")
            )
        }
        try {
            val payload = JSONObject().apply {
                put("message", message)
                put("briefMode", briefMode)
                put("platform", "tv")
            }
            val resp = httpPost("$baseUrl/api/brain/chat", payload.toString(), 20000)
            val json = JSONObject(resp)
            if (json.has("error")) {
                return@withContext Result.failure(IllegalStateException(json.getString("error")))
            }
            Result.success(
                BrainReply(
                    reply = json.optString("reply", "Sin respuesta del servidor."),
                    providerUsed = json.optString("providerUsed", "gemini"),
                    modelUsed = json.optString("modelUsed", "gemini-4-hydrogen"),
                )
            )
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun syncPreferencesToServer(
        baseUrl: String,
        aiProvider: String,
        aiModel: String,
        briefTvReplies: Boolean,
        rememberPreferences: Boolean,
    ): Result<Unit> = withContext(Dispatchers.IO) {
        if (baseUrl.isBlank()) {
            return@withContext Result.failure(IllegalStateException("Sin URL de servidor."))
        }
        try {
            val payload = JSONObject().apply {
                put("aiProvider", aiProvider)
                put("aiModel", aiModel)
                put("briefTvReplies", briefTvReplies)
                put("rememberPreferences", rememberPreferences)
            }
            httpPost("$baseUrl/api/system/flags", payload.toString(), 5000)
            Result.success(Unit)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun fetchOpenMeteoFallback(lat: Double = 40.4168, lon: Double = -3.7038): String =
        withContext(Dispatchers.IO) {
            try {
                val url =
                    "https://api.open-meteo.com/v1/forecast?latitude=$lat&longitude=$lon&current=temperature_2m,weather_code&timezone=auto"
                val raw = httpGet(url, 4000)
                val current = JSONObject(raw).getJSONObject("current")
                val temp = current.getDouble("temperature_2m")
                "Madrid (directo): ${temp}°C"
            } catch (_: Exception) {
                "Clima sin conexión"
            }
        }

    private fun httpGet(urlStr: String, timeoutMs: Int): String {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = timeoutMs
            readTimeout = timeoutMs
        }
        return try {
            val stream = if (conn.responseCode in 200..299) conn.inputStream else conn.errorStream
            val body = BufferedReader(InputStreamReader(stream)).use { it.readText() }
            if (conn.responseCode !in 200..299) {
                val msg = runCatching { JSONObject(body).optString("error", body) }.getOrDefault(body)
                throw IllegalStateException("HTTP ${conn.responseCode}: $msg")
            }
            body
        } finally {
            conn.disconnect()
        }
    }

    private fun httpPost(urlStr: String, jsonBody: String, timeoutMs: Int): String {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            connectTimeout = timeoutMs
            readTimeout = timeoutMs
            setRequestProperty("Content-Type", "application/json; charset=utf-8")
        }
        return try {
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(jsonBody) }
            val stream = if (conn.responseCode in 200..299) conn.inputStream else conn.errorStream
            val body = BufferedReader(InputStreamReader(stream)).use { it.readText() }
            if (conn.responseCode !in 200..299) {
                val msg = runCatching { JSONObject(body).optString("error", body) }.getOrDefault(body)
                throw IllegalStateException(msg.ifBlank { "HTTP ${conn.responseCode}" })
            }
            body
        } finally {
            conn.disconnect()
        }
    }
}
