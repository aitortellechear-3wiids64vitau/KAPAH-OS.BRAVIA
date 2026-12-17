package com.kapah.tv

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/**
 * Arranque automático al encender en frío la Sony Bravia KD-32W800.
 * Envuelto en try/catch para no provocar cierres en Android 10+ si el sistema restringe
 * inicios de actividad desde segundo plano o al despertar desde reposo profundo (Standby/Eco).
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (action == Intent.ACTION_BOOT_COMPLETED || action == Intent.ACTION_LOCKED_BOOT_COMPLETED) {
            val prefs = KapahTvPrefs.prefs(context)
            val autoStartEnabled = prefs.getBoolean(KapahTvPrefs.KEY_AUTO_START_BOOT, true)
            if (autoStartEnabled) {
                try {
                    val launchIntent = Intent(context, MainActivity::class.java).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                    }
                    context.startActivity(launchIntent)
                } catch (e: Exception) {
                    Log.w("KAPAH_BOOT", "Sistema restringió arranque automático desde segundo plano: ${e.message}")
                }
            }
        }
    }
}
