package com.kapah.tv

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.util.Log
import android.view.KeyEvent
import android.view.accessibility.AccessibilityEvent

/**
 * Servicio de Accesibilidad reversible y SIN ROOT para inspeccionar y reasignar teclas del
 * mando Sony RMF-TX520E (por ejemplo Prime Video si el firmware de la Bravia lo permite).
 */
class KeyMapperAccessibilityService : AccessibilityService() {

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Sin acceso a contenido de ventanas por privacidad (canRetrieveWindowContent=false)
    }

    override fun onInterrupt() {
        // Sin estado persistente
    }

    override fun onKeyEvent(event: KeyEvent): Boolean {
        if (event.action != KeyEvent.ACTION_DOWN) {
            return super.onKeyEvent(event)
        }

        val prefs = KapahTvPrefs.prefs(this)
        val summary = "keyCode=${event.keyCode} (${KeyEvent.keyCodeToString(event.keyCode)}), scanCode=${event.scanCode}"
        prefs.edit().putString(KapahTvPrefs.KEY_LAST_REMOTE_KEY, summary).apply()
        Log.d("KAPAH_RMF", "Tecla detectada -> $summary")

        val remapEnabled = prefs.getBoolean(KapahTvPrefs.KEY_REMAP_PRIME_ENABLED, false)
        if (!remapEnabled) {
            return super.onKeyEvent(event)
        }

        val targetScanCode = prefs.getInt(KapahTvPrefs.KEY_PRIME_SCANCODE, -1)
        val targetKeyCode = prefs.getInt(KapahTvPrefs.KEY_PRIME_KEYCODE, -1)

        if (matchesKeyMapping(event.keyCode, event.scanCode, targetKeyCode, targetScanCode)) {
            try {
                val launch = Intent(this, MainActivity::class.java).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                }
                startActivity(launch)
                return true
            } catch (e: Exception) {
                Log.w("KAPAH_RMF", "Error lanzando KAPAH TV desde acceso directo: ${e.message}")
            }
        }

        return super.onKeyEvent(event)
    }

    companion object {
        fun matchesKeyMapping(
            eventKeyCode: Int,
            eventScanCode: Int,
            targetKeyCode: Int,
            targetScanCode: Int,
        ): Boolean {
            return (targetScanCode > 0 && eventScanCode == targetScanCode) ||
                (targetKeyCode > 0 && eventKeyCode == targetKeyCode)
        }
    }
}
