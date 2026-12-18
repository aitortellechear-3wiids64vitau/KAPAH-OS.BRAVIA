package com.kapah.tv

import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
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
    val toolsUsed: List<String> = emptyList(),
    val failoverNote: String? = null,
    val mode: String = "llm",
)

data class TvTimerModel(
    val id: Long,
    val label: String,
    val durationSeconds: Int,
    val targetEpochMs: Long,
    val status: String,
)

data class TvStudySessionModel(
    val id: Long,
    val examId: Long,
    val subject: String,
    val sessionDate: String,
    val topic: String,
    val durationMinutes: Int,
    val isReview: Boolean,
    val status: String,
)

data class TvStudyExamModel(
    val id: Long,
    val subject: String,
    val examDate: String,
    val difficulty: String,
    val totalRecommendedHours: Double,
    val explanation: String,
)

data class TvTransitDepartureModel(
    val line: String,
    val destination: String,
    val estimateMinutes: Int?,
    val scheduledTime: String?,
    val distanceMeters: Int?,
    val isRealtime: Boolean,
    val sourceLabel: String,
)

data class TvTransitStatusModel(
    val stopId: String,
    val stopName: String,
    val favoriteLines: String,
    val dataMode: String,
    val statusMessage: String,
    val lastCheckedAt: String,
    val departures: List<TvTransitDepartureModel>,
    val incidents: List<String>,
)

data class TvReminderModel(
    val id: Long,
    val title: String,
    val triggerTime: String?,
    val triggerType: String,
    val isDone: Boolean,
)

data class TvSyncPayload(
    val operatorName: String,
    val focusMode: String,
    val wakeWord: String,
    val weatherLine: String,
    val tasks: List<String>,
    val events: List<String>,
    val reminders: List<TvReminderModel>,
    val timers: List<TvTimerModel>,
    val studyExams: List<TvStudyExamModel>,
    val studySessions: List<TvStudySessionModel>,
    val studyTodaySummary: String,
    val transit: TvTransitStatusModel,
    val braviaOnTime: String,
    val braviaOffTime: String,
    val braviaWeekdaysOnly: Boolean,
    val rawJson: String,
)

object KapahBackendClient {

    suspend fun fetchSync(baseUrl: String): Result<TvSyncPayload> = withContext(Dispatchers.IO) {
        if (baseUrl.isBlank()) {
            return@withContext Result.failure(IllegalStateException("URL de servidor KAPAH no configurada."))
        }
        try {
            val raw = httpGet("$baseUrl/api/tv/sync", 7000)
            Result.success(parseSyncJson(raw))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun fetchTransit(
        baseUrl: String,
        stopId: String = "5255",
        line: String = "174",
    ): Result<TvTransitStatusModel> = withContext(Dispatchers.IO) {
        if (baseUrl.isBlank()) {
            return@withContext Result.failure(IllegalStateException("Sin URL de servidor."))
        }
        try {
            val raw = httpGet("$baseUrl/api/transit/status?stopId=$stopId&line=$line", 7000)
            Result.success(parseTransitObject(JSONObject(raw)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    fun parseTransitObject(transitObj: JSONObject?): TvTransitStatusModel {
        val configObj = transitObj?.optJSONObject("config")
        val stopId = configObj?.optString("stop_id", "5255")?.ifBlank { "5255" } ?: "5255"
        val stopName = configObj?.optString("stop_name", "Parada 5255 · Línea 174") ?: "Parada 5255"
        val favLines = configObj?.optString("favorite_lines", "174")?.ifBlank { "174" } ?: "174"
        val dataMode = transitObj?.optString("dataMode", "unconfigured") ?: "unconfigured"
        val statusMessage = transitObj?.optString("statusMessage", "Configura credenciales EMT Madrid en servidor.") ?: ""
        val lastCheckedAt = transitObj?.optString("lastCheckedAt", "") ?: ""

        val depsArr = transitObj?.optJSONArray("departures")
        val deps = mutableListOf<TvTransitDepartureModel>()
        if (depsArr != null) {
            for (i in 0 until depsArr.length()) {
                val d = depsArr.optJSONObject(i) ?: continue
                val mins = if (!d.isNull("estimateMinutes")) d.optInt("estimateMinutes") else null
                val dist = if (!d.isNull("distanceMeters")) d.optInt("distanceMeters") else null
                deps.add(
                    TvTransitDepartureModel(
                        line = d.optString("line", "174"),
                        destination = d.optString("destination", "EMT Madrid"),
                        estimateMinutes = mins,
                        scheduledTime = d.optString("scheduledTime", "").ifBlank { null },
                        distanceMeters = dist,
                        isRealtime = d.optBoolean("isRealtime", false),
                        sourceLabel = d.optString("sourceLabel", ""),
                    )
                )
            }
        }

        val incArr = transitObj?.optJSONArray("incidents")
        val incidents = mutableListOf<String>()
        if (incArr != null) {
            for (i in 0 until incArr.length()) {
                val s = incArr.optString(i).trim()
                if (s.isNotEmpty()) incidents.add(s)
            }
        }

        return TvTransitStatusModel(
            stopId = stopId,
            stopName = stopName,
            favoriteLines = favLines,
            dataMode = dataMode,
            statusMessage = statusMessage,
            lastCheckedAt = lastCheckedAt,
            departures = deps,
            incidents = incidents,
        )
    }

    fun parseSyncJson(raw: String): TvSyncPayload {
        val obj = JSONObject(raw)
        val operator = obj.optString("operatorName", "Aitor")
        val focusMode = obj.optString("focusMode", "Estándar")
        val flagsObj = obj.optJSONObject("systemFlags")
        val wakeWord = flagsObj?.optString("wakeWord", "Kapah") ?: "Kapah"

        val weatherObj = obj.optJSONObject("weather")
        val weatherLine = if (weatherObj != null && weatherObj.optBoolean("online", false)) {
            val temp = weatherObj.optDouble("temperatureC", Double.NaN)
            val cond = weatherObj.optString("conditionLabel", "")
            val city = weatherObj.optString("city", "Madrid")
            if (!temp.isNaN()) "$city · ${temp.toInt()}°C · $cond" else "$city · $cond"
        } else {
            weatherObj?.optString("conditionLabel", "Clima sin conexión") ?: "Clima sin conexión"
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

        val remArr = obj.optJSONArray("reminders")
        val reminders = mutableListOf<TvReminderModel>()
        if (remArr != null) {
            for (i in 0 until remArr.length()) {
                val r = remArr.optJSONObject(i) ?: continue
                reminders.add(
                    TvReminderModel(
                        id = r.optLong("id", 0L),
                        title = r.optString("title"),
                        triggerTime = r.optString("trigger_time", "").ifBlank { null },
                        triggerType = r.optString("trigger_type", "time"),
                        isDone = r.optInt("is_done", 0) == 1,
                    )
                )
            }
        }

        val timersArr = obj.optJSONArray("timers")
        val timers = mutableListOf<TvTimerModel>()
        if (timersArr != null) {
            for (i in 0 until timersArr.length()) {
                val t = timersArr.optJSONObject(i) ?: continue
                timers.add(
                    TvTimerModel(
                        id = t.optLong("id", 0L),
                        label = t.optString("label", "Temporizador"),
                        durationSeconds = t.optInt("duration_seconds", 0),
                        targetEpochMs = t.optLong("target_epoch_ms", 0L),
                        status = t.optString("status", "running"),
                    )
                )
            }
        }

        val examsArr = obj.optJSONArray("studyExams")
        val exams = mutableListOf<TvStudyExamModel>()
        if (examsArr != null) {
            for (i in 0 until examsArr.length()) {
                val e = examsArr.optJSONObject(i) ?: continue
                exams.add(
                    TvStudyExamModel(
                        id = e.optLong("id", 0L),
                        subject = e.optString("subject", ""),
                        examDate = e.optString("exam_date", ""),
                        difficulty = e.optString("difficulty", "media"),
                        totalRecommendedHours = e.optDouble("total_recommended_hours", 0.0),
                        explanation = e.optString("explanation", ""),
                    )
                )
            }
        }

        val sessArr = obj.optJSONArray("studySessions")
        val sessions = mutableListOf<TvStudySessionModel>()
        if (sessArr != null) {
            for (i in 0 until sessArr.length()) {
                val s = sessArr.optJSONObject(i) ?: continue
                sessions.add(
                    TvStudySessionModel(
                        id = s.optLong("id", 0L),
                        examId = s.optLong("exam_id", 0L),
                        subject = s.optString("subject", ""),
                        sessionDate = s.optString("session_date", ""),
                        topic = s.optString("topic", ""),
                        durationMinutes = s.optInt("duration_minutes", 45),
                        isReview = s.optInt("is_review", 0) == 1,
                        status = s.optString("status", "pending"),
                    )
                )
            }
        }

        val braviaObj = obj.optJSONObject("braviaSchedule")
        val transit = parseTransitObject(obj.optJSONObject("transit"))

        return TvSyncPayload(
            operatorName = operator,
            focusMode = focusMode,
            wakeWord = wakeWord,
            weatherLine = weatherLine,
            tasks = tasks,
            events = events,
            reminders = reminders,
            timers = timers,
            studyExams = exams,
            studySessions = sessions,
            studyTodaySummary = obj.optString("studyTodaySummary", ""),
            transit = transit,
            braviaOnTime = braviaObj?.optString("power_on_time", "07:15") ?: "07:15",
            braviaOffTime = braviaObj?.optString("power_off_time", "08:00") ?: "08:00",
            braviaWeekdaysOnly = (braviaObj?.optInt("weekdays_only", 1) ?: 1) == 1,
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
                IllegalStateException("Servidor cloud KAPAH no configurado.")
            )
        }
        try {
            val payload = JSONObject().apply {
                put("message", message)
                put("briefMode", briefMode)
                put("platform", "tv")
            }
            val resp = httpPost("$baseUrl/api/brain/chat", payload.toString(), 24000)
            val json = JSONObject(resp)
            if (json.has("error")) {
                return@withContext Result.failure(IllegalStateException(json.getString("error")))
            }
            val toolsArr = json.optJSONArray("toolsUsed") ?: JSONArray()
            val tools = (0 until toolsArr.length()).map { toolsArr.optString(it) }.filter { it.isNotBlank() }
            val failoverNote = json.optString("failoverNote", "").ifBlank { null }
            Result.success(
                BrainReply(
                    reply = json.optString("reply", "Sin respuesta del servidor."),
                    providerUsed = json.optString("providerUsed", "groq"),
                    modelUsed = json.optString("modelUsed", "openai/gpt-oss-20b"),
                    toolsUsed = tools,
                    failoverNote = failoverNote,
                    mode = json.optString("mode", "llm"),
                )
            )
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun transcribeWavAudio(
        baseUrl: String,
        wavBytes: ByteArray,
    ): Result<String> = withContext(Dispatchers.IO) {
        if (baseUrl.isBlank()) {
            return@withContext Result.failure(IllegalStateException("Sin URL cloud KAPAH."))
        }
        try {
            val b64 = Base64.encodeToString(wavBytes, Base64.NO_WRAP)
            val payload = JSONObject().apply {
                put("audioBase64", b64)
                put("mimeType", "audio/wav")
            }
            val resp = httpPost("$baseUrl/api/brain/transcribe", payload.toString(), 18000)
            val json = JSONObject(resp)
            Result.success(json.optString("transcript", "").trim())
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun createRemoteTimer(baseUrl: String, label: String, durationSec: Int): Result<TvTimerModel> =
        withContext(Dispatchers.IO) {
            try {
                val payload = JSONObject().apply {
                    put("label", label)
                    put("duration_seconds", durationSec)
                }
                val resp = httpPost("$baseUrl/api/timers", payload.toString(), 6000)
                val obj = JSONObject(resp)
                Result.success(
                    TvTimerModel(
                        id = obj.optLong("id", System.currentTimeMillis()),
                        label = obj.optString("label", label),
                        durationSeconds = obj.optInt("duration_seconds", durationSec),
                        targetEpochMs = obj.optLong("target_epoch_ms", System.currentTimeMillis() + durationSec * 1000L),
                        status = "running",
                    )
                )
            } catch (e: Exception) {
                Result.failure(e)
            }
        }

    suspend fun cancelRemoteTimer(baseUrl: String, id: Long): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            httpPatch("$baseUrl/api/timers/$id", JSONObject().apply { put("status", "cancelled") }.toString(), 5000)
            Result.success(Unit)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun createRemoteReminder(baseUrl: String, title: String, triggerTime: String?): Result<Unit> =
        withContext(Dispatchers.IO) {
            try {
                val payload = JSONObject().apply {
                    put("title", title)
                    put("trigger_type", "time")
                    if (!triggerTime.isNullOrBlank()) put("trigger_time", triggerTime)
                }
                httpPost("$baseUrl/api/reminders", payload.toString(), 6000)
                Result.success(Unit)
            } catch (e: Exception) {
                Result.failure(e)
            }
        }

    suspend fun toggleStudySessionCompleted(baseUrl: String, sessionId: Long, completed: Boolean): Result<Unit> =
        withContext(Dispatchers.IO) {
            try {
                val payload = JSONObject().apply {
                    put("status", if (completed) "completed" else "pending")
                }
                httpPatch("$baseUrl/api/study/sessions/$sessionId", payload.toString(), 7000)
                Result.success(Unit)
            } catch (e: Exception) {
                Result.failure(e)
            }
        }

    suspend fun markStudyDayUnavailable(baseUrl: String, dayDate: String): Result<Unit> =
        withContext(Dispatchers.IO) {
            try {
                val payload = JSONObject().apply {
                    put("day_date", dayDate)
                    put("reason", "Marcado desde TV")
                }
                httpPost("$baseUrl/api/study/unavailable", payload.toString(), 7000)
                Result.success(Unit)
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
                "Madrid · ${temp.toInt()}°C (Open-Meteo directo)"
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

    private fun httpPost(urlStr: String, jsonBody: String, timeoutMs: Int): String =
        httpWithBody("POST", urlStr, jsonBody, timeoutMs)

    private fun httpPatch(urlStr: String, jsonBody: String, timeoutMs: Int): String =
        httpWithBody("PATCH", urlStr, jsonBody, timeoutMs)

    private fun httpWithBody(method: String, urlStr: String, jsonBody: String, timeoutMs: Int): String {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = method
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
