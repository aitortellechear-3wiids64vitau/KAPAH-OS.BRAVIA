package com.kapah.tv

import android.content.Context
import android.content.SharedPreferences

object KapahTvPrefs {
    private const val PREFS_NAME = "kapah_tv_prefs"

    const val KEY_SERVER_URL = "server_url"
    const val KEY_OPERATOR_NAME = "operator_name"
    const val KEY_AI_PROVIDER = "ai_provider"
    const val KEY_AI_MODEL = "ai_model"
    const val KEY_BRIEF_TV_REPLIES = "brief_tv_replies"
    const val KEY_REMEMBER_PREFS = "remember_prefs"
    const val KEY_MIC_ENABLED = "mic_enabled"
    const val KEY_CAMERA_ENABLED = "camera_enabled"
    const val KEY_AUTO_START_BOOT = "auto_start_enabled"
    const val KEY_REMAP_PRIME_ENABLED = "remap_prime_enabled"
    const val KEY_PRIME_KEYCODE = "prime_keycode"
    const val KEY_PRIME_SCANCODE = "prime_scancode"
    const val KEY_LAST_REMOTE_KEY = "last_remote_key"
    const val KEY_CACHED_SYNC_JSON = "cached_sync_json"

    fun prefs(context: Context): SharedPreferences =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun normalizeServerBaseUrl(raw: String): String {
        val trimmed = raw.trim().trimEnd('/')
        if (trimmed.isEmpty()) return ""
        val withoutQuery = trimmed.substringBefore("?").trimEnd('/')
        return if (withoutQuery.startsWith("http://") || withoutQuery.startsWith("https://")) {
            withoutQuery
        } else {
            "http://$withoutQuery"
        }
    }

    fun getServerBaseUrl(context: Context): String {
        val stored = prefs(context).getString(KEY_SERVER_URL, "") ?: ""
        return normalizeServerBaseUrl(stored)
    }

    fun setServerBaseUrl(context: Context, url: String) {
        prefs(context).edit().putString(KEY_SERVER_URL, normalizeServerBaseUrl(url)).apply()
    }
}
