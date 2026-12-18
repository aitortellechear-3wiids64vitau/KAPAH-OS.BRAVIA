package com.kapah.tv

import android.content.Context
import android.content.SharedPreferences

object KapahTvPrefs {
    private const val PREFS_NAME = "kapah_tv_prefs"

    const val DEFAULT_CLOUD_SERVER_URL =
        "https://ais-pre-5hhqyf2mic2kxphjgqf4zp-685024783788.europe-west1.run.app"
    private const val LEGACY_MAC_URL = "http://192.168.1.50:3000"

    const val KEY_SERVER_URL = "server_url"
    const val KEY_OPERATOR_NAME = "operator_name"
    const val KEY_AI_PROVIDER = "ai_provider"
    const val KEY_AI_MODEL = "ai_model"
    const val KEY_BRIEF_TV_REPLIES = "brief_tv_replies"
    const val KEY_REMEMBER_PREFS = "remember_prefs"
    const val KEY_MIC_ENABLED = "mic_enabled"
    const val KEY_CONTINUOUS_VOICE = "continuous_voice_enabled"
    const val KEY_WAKE_WORD = "wake_word"
    const val KEY_CAMERA_ENABLED = "camera_enabled"
    const val KEY_AUTO_START_BOOT = "auto_start_enabled"
    const val KEY_REMAP_PRIME_ENABLED = "remap_prime_enabled"
    const val KEY_PRIME_KEYCODE = "prime_keycode"
    const val KEY_PRIME_SCANCODE = "prime_scancode"
    const val KEY_LAST_REMOTE_KEY = "last_remote_key"
    const val KEY_CACHED_SYNC_JSON = "cached_sync_json"
    const val KEY_LOCAL_TIMERS_JSON = "local_timers_json"
    const val KEY_LOCAL_REMINDERS_JSON = "local_reminders_json"
    const val KEY_BRAVIA_MAC = "bravia_mac_address"
    const val KEY_BRAVIA_AUTO_SCHEDULE = "bravia_auto_schedule"

    fun prefs(context: Context): SharedPreferences =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun normalizeServerBaseUrl(raw: String): String {
        val trimmed = raw.trim().trimEnd('/')
        if (trimmed.isEmpty()) return ""
        val withoutQuery = trimmed.substringBefore("?").trimEnd('/')
        return if (withoutQuery.startsWith("http://") || withoutQuery.startsWith("https://")) {
            withoutQuery
        } else {
            "https://$withoutQuery"
        }
    }

    /**
     * Independencia total respecto al MacBook:
     * Si no hay URL configurada o aún conserva la antigua IP LAN de ejemplo del Mac,
     * devuelve automáticamente la URL cloud operativa de KAPAH OS.
     */
    fun getServerBaseUrl(context: Context): String {
        val stored = prefs(context).getString(KEY_SERVER_URL, "") ?: ""
        val normalized = normalizeServerBaseUrl(stored)
        return if (normalized.isEmpty() || normalized == LEGACY_MAC_URL) {
            DEFAULT_CLOUD_SERVER_URL
        } else {
            normalized
        }
    }

    fun setServerBaseUrl(context: Context, url: String) {
        val clean = normalizeServerBaseUrl(url).ifEmpty { DEFAULT_CLOUD_SERVER_URL }
        prefs(context).edit().putString(KEY_SERVER_URL, clean).apply()
    }
}
