package com.kapah.tv

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Arranque automático al encender o reiniciar la Sony Bravia KD-32W800.
 *
 * NOTA TÉCNICA DE COMPATIBILIDAD KD-32W800:
 * - En Android TV, BOOT_COMPLETED se ejecuta al encender en frío el televisor.
 * - Al salir del modo reposo rápido (Standby / Eco), Android TV NO vuelve a emitir BOOT_COMPLETED;
 *   en muchos televisores Bravia es necesario verificar si ACTION_SCREEN_ON se despacha o usar
 *   KeyMapperAccessibilityService / botón de acceso directo para despertar KAPAH TV.
 * - No marcar como operativo hasta probar en la KD-32W800 real.
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (action == Intent.ACTION_BOOT_COMPLETED || action == Intent.ACTION_LOCKED_BOOT_COMPLETED) {
            val prefs = context.getSharedPreferences("kapah_tv_prefs", Context.MODE_PRIVATE)
            val autoStartEnabled = prefs.getBoolean("auto_start_enabled", true)
            if (autoStartEnabled) {
                val launchIntent = Intent(context, MainActivity::class.java).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                }
                context.startActivity(launchIntent)
            }
        }
    }
}
