package com.kapah.tv

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Build
import androidx.core.app.NotificationCompat
import org.json.JSONArray
import org.json.JSONObject

/**
 * Gestor persistente de temporizadores y recordatorios en Android TV.
 * - Conserva los temporizadores activos en SharedPreferences ante cambios de pestaña o reinicio de la app.
 * - Dispara alerta sonora y notificación local al finalizar un temporizador o vencer un recordatorio.
 */
object TimerAndReminderManager {
    private const val CHANNEL_ID = "kapah_tv_alerts"

    fun loadLocalTimers(context: Context): MutableList<TvTimerModel> {
        val raw = KapahTvPrefs.prefs(context).getString(KapahTvPrefs.KEY_LOCAL_TIMERS_JSON, "[]") ?: "[]"
        val arr = runCatching { JSONArray(raw) }.getOrDefault(JSONArray())
        val list = mutableListOf<TvTimerModel>()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            list.add(
                TvTimerModel(
                    id = o.optLong("id", 0L),
                    label = o.optString("label", "Temporizador"),
                    durationSeconds = o.optInt("durationSeconds", 0),
                    targetEpochMs = o.optLong("targetEpochMs", 0L),
                    status = o.optString("status", "running"),
                )
            )
        }
        return list
    }

    fun saveLocalTimers(context: Context, timers: List<TvTimerModel>) {
        val arr = JSONArray()
        timers.forEach { t ->
            arr.put(
                JSONObject().apply {
                    put("id", t.id)
                    put("label", t.label)
                    put("durationSeconds", t.durationSeconds)
                    put("targetEpochMs", t.targetEpochMs)
                    put("status", t.status)
                }
            )
        }
        KapahTvPrefs.prefs(context).edit().putString(KapahTvPrefs.KEY_LOCAL_TIMERS_JSON, arr.toString()).apply()
    }

    fun mergeRemoteTimers(context: Context, remote: List<TvTimerModel>): List<TvTimerModel> {
        val local = loadLocalTimers(context).associateBy { it.id }.toMutableMap()
        val now = System.currentTimeMillis()
        remote.forEach { r ->
            if (r.status == "running" && r.targetEpochMs > now - 15_000L) {
                local[r.id] = r
            } else if (r.status != "running") {
                local.remove(r.id)
            }
        }
        val active = local.values.filter { it.status == "running" }.sortedBy { it.targetEpochMs }
        saveLocalTimers(context, active)
        return active
    }

    fun checkExpiredTimers(context: Context, nowMs: Long = System.currentTimeMillis()): List<TvTimerModel> {
        val current = loadLocalTimers(context)
        val expired = current.filter { it.status == "running" && it.targetEpochMs <= nowMs }
        if (expired.isNotEmpty()) {
            val remaining = current.filter { it.status == "running" && it.targetEpochMs > nowMs }
            saveLocalTimers(context, remaining)
        }
        return expired
    }

    fun playAlertChime() {
        runCatching {
            val tg = ToneGenerator(AudioManager.STREAM_NOTIFICATION, 90)
            tg.startTone(ToneGenerator.TONE_PROP_BEEP2, 900)
        }
    }

    fun postTvNotification(context: Context, title: String, body: String, notificationId: Int) {
        runCatching {
            val mgr = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val ch = NotificationChannel(
                    CHANNEL_ID,
                    "Alertas KAPAH TV",
                    NotificationManager.IMPORTANCE_HIGH
                )
                mgr.createNotificationChannel(ch)
            }
            val notif = NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                .setContentTitle(title)
                .setContentText(body)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .build()
            mgr.notify(notificationId, notif)
        }
    }

    fun formatCountdown(remainingSeconds: Long): String {
        val clamped = remainingSeconds.coerceAtLeast(0L)
        val h = clamped / 3600
        val m = (clamped % 3600) / 60
        val s = clamped % 60
        return if (h > 0) {
            String.format("%02d:%02d:%02d", h, m, s)
        } else {
            String.format("%02d:%02d", m, s)
        }
    }
}
