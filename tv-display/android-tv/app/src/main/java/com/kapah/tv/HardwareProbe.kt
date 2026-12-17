package com.kapah.tv

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.speech.SpeechRecognizer
import androidx.core.content.ContextCompat

data class HardwareReport(
    val hasCameraFeature: Boolean,
    val cameraIds: List<String>,
    val cameraSummary: String,
    val hasMicPermission: Boolean,
    val hasCameraPermission: Boolean,
    val audioInputNames: List<String>,
    val speechRecognitionAvailable: Boolean,
    val micSummary: String,
)

object HardwareProbe {
    fun inspect(context: Context): HardwareReport {
        val pm = context.packageManager
        val hasCameraFeature =
            pm.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY) ||
                pm.hasSystemFeature(PackageManager.FEATURE_CAMERA_EXTERNAL)

        val hasCameraPerm =
            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
                PackageManager.PERMISSION_GRANTED
        val hasMicPerm =
            ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) ==
                PackageManager.PERMISSION_GRANTED

        val cameraDescriptions = mutableListOf<String>()
        try {
            val camMgr = context.getSystemService(Context.CAMERA_SERVICE) as? CameraManager
            val ids = camMgr?.cameraIdList ?: emptyArray()
            for (id in ids) {
                val chars = camMgr?.getCameraCharacteristics(id)
                val facing = chars?.get(CameraCharacteristics.LENS_FACING)
                val label = when (facing) {
                    CameraCharacteristics.LENS_FACING_EXTERNAL -> "USB/Externa (#$id)"
                    CameraCharacteristics.LENS_FACING_FRONT -> "Frontal (#$id)"
                    CameraCharacteristics.LENS_FACING_BACK -> "Trasera (#$id)"
                    else -> "Cámara (#$id)"
                }
                cameraDescriptions.add(label)
            }
        } catch (_: Exception) {
            // Camera service unavailable on ROM
        }

        val camSummary = if (cameraDescriptions.isEmpty()) {
            "Sin cámara integrada o USB detectada en la Sony Bravia KD-32W800. Necesitas conectar una webcam USB UVC estándar o Sony BRAVIA CAM compatible."
        } else {
            "Cámaras detectadas: ${cameraDescriptions.joinToString(", ")}"
        }

        val inputs = mutableListOf<String>()
        try {
            val audioMgr = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            val devices = audioMgr?.getDevices(AudioManager.GET_DEVICES_INPUTS) ?: emptyArray()
            for (dev in devices) {
                val typeName = when (dev.type) {
                    AudioDeviceInfo.TYPE_BUILTIN_MIC -> "Mic integrado"
                    AudioDeviceInfo.TYPE_USB_DEVICE,
                    AudioDeviceInfo.TYPE_USB_HEADSET -> "Mic USB / Cámara USB"
                    AudioDeviceInfo.TYPE_BLUETOOTH_SCO -> "Mic Bluetooth / Mando"
                    AudioDeviceInfo.TYPE_WIRED_HEADSET -> "Mic Jack"
                    else -> "Entrada audio (${dev.type})"
                }
                inputs.add("$typeName (${dev.productName})")
            }
        } catch (_: Exception) {
            // AudioManager restricted
        }

        val speechOk = try {
            SpeechRecognizer.isRecognitionAvailable(context)
        } catch (_: Exception) {
            false
        }

        val micSummary = buildString {
            if (inputs.isEmpty()) {
                append("Sin entrada de micrófono activa detectada ahora (pulsa el botón de micrófono del mando RMF-TX520E o conecta un mic USB).")
            } else {
                append("Entradas detectadas: ${inputs.distinct().joinToString(", ")}.")
            }
            append(
                if (speechOk) " Reconocimiento Android disponible."
                else " Sin servicio Google SpeechRecognizer en esta TV (usa teclado o backend /api/brain/transcribe)."
            )
        }

        return HardwareReport(
            hasCameraFeature = hasCameraFeature || cameraDescriptions.isNotEmpty(),
            cameraIds = cameraDescriptions,
            cameraSummary = camSummary,
            hasMicPermission = hasMicPerm,
            hasCameraPermission = hasCameraPerm,
            audioInputNames = inputs.distinct(),
            speechRecognitionAvailable = speechOk,
            micSummary = micSummary,
        )
    }
}
