package com.kapah.tv

import android.accessibilityservice.AccessibilityService
import android.content.Context
import android.content.Intent
import android.util.Log
import android.view.KeyEvent
import android.view.accessibility.AccessibilityEvent

/**
 * Servicio de Accesibilidad reversible y SIN ROOT para inspeccionar y reasignar el botón
 * Prime Video del mando Sony RMF-TX520E hacia KAPAH TV.
 *
 * INVESTIGACIÓN SOBRE DISTINCIÓN DE BOTONES (Prime Video vs YouTube vs Disney+):
 * 1. Si el firmware de la Sony Bravia KD-32W800 envía los botones de streaming por InputDispatcher,
 *    cada tecla llega a onKeyEvent() con su propio keyCode o scanCode (p. ej. scancodes Linux
 *    distintos o KEYCODE_BUTTON_X). Este servicio registra en Logcat (tag KAPAH_RMF) el keyCode y
 *    scanCode exacto de cada pulsación para verificarlos en tu televisor real.
 * 2. LIMITACIÓN CONOCIDA EN ALGUNOS BRAVIA: Si Sony intercepta el botón Prime Video en una capa
 *    privilegiada del sistema antes que AccessibilityService (lanzando directamente
 *    com.amazon.amazonvideo.livingroom), onKeyEvent() no recibirá el evento.
 * 3. ALTERNATIVA SIN ROOT NI MODIFICAR FIRMWARE:
 *    - Desactivar temporalmente la app Prime Video vía ADB reversible:
 *      `adb shell pm disable-user --user 0 com.amazon.amazonvideo.livingroom`
 *      (reversible con `adb shell pm enable com.amazon.amazonvideo.livingroom`)
 *    - O asignar un botón libre del RMF-TX520E (por ejemplo botón TV / REC / color) mediante este
 *      mismo servicio de Accesibilidad.
 */
class KeyMapperAccessibilityService : AccessibilityService() {

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // No leemos contenido de ventanas por privacidad (canRetrieveWindowContent=false)
    }

    override fun onInterrupt() {
        // Sin estado persistente
    }

    override fun onKeyEvent(event: KeyEvent): Boolean {
        if (event.action != KeyEvent.ACTION_DOWN) {
            return super.onKeyEvent(event)
        }

        val prefs = getSharedPreferences("kapah_tv_prefs", Context.MODE_PRIVATE)
        val remapEnabled = prefs.getBoolean("remap_prime_enabled", true)
        val targetScanCode = prefs.getInt("prime_scancode", -1)
        val targetKeyCode = prefs.getInt("prime_keycode", -1)

        Log.d(
            "KAPAH_RMF",
            "Tecla detectada -> keyCode=${event.keyCode} (${KeyEvent.keyCodeToString(event.keyCode)}), scanCode=${event.scanCode}"
        )

        if (!remapEnabled) {
            return super.onKeyEvent(event)
        }

        val matchesConfiguredCode =
            (targetScanCode != -1 && event.scanCode == targetScanCode) ||
                (targetKeyCode != -1 && event.keyCode == targetKeyCode)

        if (matchesConfiguredCode) {
            val launch = Intent(this, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            }
            startActivity(launch)
            return true
        }

        return super.onKeyEvent(event)
    }
}
