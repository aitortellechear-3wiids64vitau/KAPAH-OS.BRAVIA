package com.kapah.tv

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.os.Handler
import android.os.HandlerThread
import android.view.Surface
import android.view.TextureView
import androidx.core.content.ContextCompat

/**
 * Controlador Camera2 real para Sony Bravia KD-32W800 + cámaras USB UVC.
 * - Utiliza HandlerThread dedicado para no bloquear el hilo UI.
 * - Registra AvailabilityCallback para detectar cámaras USB en caliente (hotplug).
 * - Nunca simula vídeo si no existe cámara física conectada.
 */
class CameraHardwareController(
    private val context: Context,
    private val onStatusChanged: (active: Boolean, message: String) -> Unit,
) {
    private val cameraManager = context.getSystemService(Context.CAMERA_SERVICE) as? CameraManager
    private var bgThread: HandlerThread? = null
    private var bgHandler: Handler? = null
    private var activeDevice: CameraDevice? = null
    private var activeSession: CameraCaptureSession? = null
    private var availabilityCallback: CameraManager.AvailabilityCallback? = null

    fun startMonitoringAvailability(onHotplugChanged: () -> Unit) {
        ensureThread()
        if (availabilityCallback != null) return
        val cb = object : CameraManager.AvailabilityCallback() {
            override fun onCameraAvailable(cameraId: String) {
                onHotplugChanged()
            }

            override fun onCameraUnavailable(cameraId: String) {
                onHotplugChanged()
            }
        }
        availabilityCallback = cb
        runCatching { cameraManager?.registerAvailabilityCallback(cb, bgHandler) }
    }

    fun stopMonitoringAvailability() {
        availabilityCallback?.let { cb ->
            runCatching { cameraManager?.unregisterAvailabilityCallback(cb) }
        }
        availabilityCallback = null
    }

    @SuppressLint("MissingPermission")
    fun openPreview(textureView: TextureView) {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            onStatusChanged(false, "Permiso CAMERA pendiente de autorización.")
            return
        }

        val mgr = cameraManager
        val ids = runCatching { mgr?.cameraIdList }.getOrNull() ?: emptyArray()
        if (mgr == null || ids.isEmpty()) {
            onStatusChanged(
                false,
                "Sin cámara USB ni integrada detectada en Sony Bravia KD-32W800. Conecta una webcam USB UVC estándar."
            )
            return
        }

        // Prefer external USB camera on Android TV
        val preferredId = ids.firstOrNull { id ->
            runCatching {
                mgr.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING) ==
                    CameraCharacteristics.LENS_FACING_EXTERNAL
            }.getOrDefault(false)
        } ?: ids.first()

        closePreview()
        ensureThread()

        if (!textureView.isAvailable) {
            onStatusChanged(false, "Esperando superficie gráfica de vista previa...")
            return
        }

        try {
            val st: SurfaceTexture = textureView.surfaceTexture ?: return
            st.setDefaultBufferSize(1280, 720)
            val surface = Surface(st)

            mgr.openCamera(preferredId, object : CameraDevice.StateCallback() {
                override fun onOpened(camera: CameraDevice) {
                    activeDevice = camera
                    runCatching {
                        val req = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply {
                            addTarget(surface)
                            set(CaptureRequest.CONTROL_MODE, CaptureRequest.CONTROL_MODE_AUTO)
                        }
                        @Suppress("DEPRECATION")
                        camera.createCaptureSession(
                            listOf(surface),
                            object : CameraCaptureSession.StateCallback() {
                                override fun onConfigured(session: CameraCaptureSession) {
                                    activeSession = session
                                    runCatching {
                                        session.setRepeatingRequest(req.build(), null, bgHandler)
                                        onStatusChanged(true, "Cámara USB #$preferredId en vista previa local (sin grabación).")
                                    }.onFailure { err ->
                                        onStatusChanged(false, "Error iniciando stream de cámara: ${err.message}")
                                    }
                                }

                                override fun onConfigureFailed(session: CameraCaptureSession) {
                                    onStatusChanged(false, "No se pudo configurar sesión Camera2 en cámara #$preferredId.")
                                }
                            },
                            bgHandler
                        )
                    }.onFailure { err ->
                        onStatusChanged(false, "Error abriendo sesión de cámara: ${err.message}")
                    }
                }

                override fun onDisconnected(camera: CameraDevice) {
                    camera.close()
                    activeDevice = null
                    onStatusChanged(false, "Cámara USB #$preferredId desconectada.")
                }

                override fun onError(camera: CameraDevice, error: Int) {
                    camera.close()
                    activeDevice = null
                    onStatusChanged(false, "Error de hardware de cámara (código $error).")
                }
            }, bgHandler)
        } catch (e: Exception) {
            onStatusChanged(false, "No se pudo abrir cámara: ${e.message}")
        }
    }

    fun closePreview() {
        runCatching { activeSession?.close() }
        activeSession = null
        runCatching { activeDevice?.close() }
        activeDevice = null
        onStatusChanged(false, "Cámara desactivada.")
    }

    fun release() {
        closePreview()
        stopMonitoringAvailability()
        bgThread?.quitSafely()
        bgThread = null
        bgHandler = null
    }

    private fun ensureThread() {
        if (bgThread == null) {
            bgThread = HandlerThread("KapahCameraThread").apply { start() }
            bgHandler = Handler(bgThread!!.looper)
        }
    }
}
