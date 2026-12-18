package com.kapah.tv

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.sqrt

enum class VoiceEngineState {
    MUTED,
    STANDBY_WAKEWORD,
    ACTIVE_CONVERSATION,
    THINKING,
    SPEAKING,
    TRANSCRIBING_FALLBACK,
    ERROR_NO_MIC,
}

data class WakeParseResult(
    val accepted: Boolean,
    val wakeOnly: Boolean,
    val commandText: String,
)

/**
 * Motor de voz continuo en primer plano para Android TV (Sony Bravia KD-32W800).
 * - Solo escucha mientras la app está en primer plano y no silenciada.
 * - Detiene completamente el micrófono en onPause()/onStop().
 * - Usa SpeechRecognizer en bucle continuo cuando está disponible y cae automáticamente
 *   a captura PCM AudioRecord -> /api/brain/transcribe si el sistema Android TV falla.
 */
class VoiceAssistantEngine(
    private val context: Context,
    private val scope: CoroutineScope,
    private val getServerUrl: () -> String,
    private val getWakeWord: () -> String,
    private val onStateChanged: (VoiceEngineState, String) -> Unit,
    private val onAudioLevel: (Float) -> Unit,
    private val onCommandRecognized: (String) -> Unit,
    private val onWakeChime: () -> Unit,
) {
    private val mainHandler = Handler(Looper.getMainLooper())
    private var speechRecognizer: SpeechRecognizer? = null
    private var vadJob: Job? = null

    private var foregroundActive = false
    private var muted = false
    private var isThinkingOrSpeaking = false
    private var followUpExpiresAtMs = 0L
    private var consecutiveSpeechErrors = 0
    private var restartScheduled = false

    fun setForeground(active: Boolean) {
        foregroundActive = active
        if (!active) {
            stopAllCapture()
            onStateChanged(VoiceEngineState.MUTED, "App en segundo plano (micrófono cerrado)")
        } else {
            refreshListeningState()
        }
    }

    fun setMuted(isMuted: Boolean) {
        muted = isMuted
        if (muted) {
            followUpExpiresAtMs = 0L
            stopAllCapture()
            onAudioLevel(0f)
            onStateChanged(VoiceEngineState.MUTED, "Micrófono silenciado por usuario")
        } else {
            consecutiveSpeechErrors = 0
            refreshListeningState()
        }
    }

    fun isMuted(): Boolean = muted

    fun setBusyProcessing(busy: Boolean) {
        isThinkingOrSpeaking = busy
        if (busy) {
            stopAllCapture()
        } else {
            refreshListeningState()
        }
    }

    /** Llamado tras terminar la respuesta hablada (TTS) para reanudar escucha continua de seguimiento. */
    fun openFollowUpConversationWindow(durationMs: Long = 15_000L) {
        followUpExpiresAtMs = System.currentTimeMillis() + durationMs
        isThinkingOrSpeaking = false
        refreshListeningState()
    }

    /** Prueba real de entrada PCM AudioRecord (sin grabar archivos) para diagnóstico de hardware. */
    @SuppressLint("MissingPermission")
    suspend fun measureRealMicrophoneRms(): Result<Float> = withContext(Dispatchers.IO) {
        if (!hasRecordPermission()) {
            return@withContext Result.failure(IllegalStateException("Falta permiso RECORD_AUDIO"))
        }
        val wasListening = speechRecognizer != null
        if (wasListening) {
            withContext(Dispatchers.Main) { stopSpeechRecognizer() }
        }
        try {
            val sampleRate = 16000
            val minBuf = AudioRecord.getMinBufferSize(
                sampleRate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            ).coerceAtLeast(3200)
            val rec = AudioRecord(
                MediaRecorder.AudioSource.VOICE_RECOGNITION,
                sampleRate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                minBuf
            )
            if (rec.state != AudioRecord.STATE_INITIALIZED) {
                rec.release()
                return@withContext Result.failure(IllegalStateException("AudioRecord no inicializado en TV"))
            }
            val buf = ShortArray(minBuf / 2)
            rec.startRecording()
            var peak = 0f
            repeat(6) {
                val read = rec.read(buf, 0, buf.size)
                if (read > 0) {
                    var sumSq = 0.0
                    for (i in 0 until read) {
                        val v = buf[i].toDouble() / 32768.0
                        sumSq += v * v
                    }
                    val rms = sqrt(sumSq / read).toFloat()
                    if (rms > peak) peak = rms
                }
            }
            rec.stop()
            rec.release()
            Result.success((peak * 6f).coerceIn(0f, 1f))
        } catch (e: Exception) {
            Result.failure(e)
        } finally {
            if (wasListening && foregroundActive && !muted && !isThinkingOrSpeaking) {
                withContext(Dispatchers.Main) { refreshListeningState() }
            }
        }
    }

    /** Captura manual/respaldo por voz usando AudioRecord -> /api/brain/transcribe (funciona sin Google Speech). */
    fun triggerDirectCloudVoiceCapture(durationMs: Long = 4500L) {
        if (!hasRecordPermission()) {
            onStateChanged(VoiceEngineState.ERROR_NO_MIC, "Concede permiso de micrófono para hablar")
            return
        }
        stopAllCapture()
        vadJob = scope.launch {
            onStateChanged(VoiceEngineState.TRANSCRIBING_FALLBACK, "Escuchando audio directo (respaldo cloud)...")
            val wavResult = captureWavSnippet(durationMs)
            wavResult.onSuccess { wavBytes ->
                val trans = KapahBackendClient.transcribeWavAudio(getServerUrl(), wavBytes)
                trans.onSuccess { text ->
                    if (text.isNotBlank()) {
                        val parsed = parseWakeCommand(text, getWakeWord(), inFollowUpWindow = true)
                        onCommandRecognized(parsed.commandText.ifBlank { text })
                    } else {
                        onStateChanged(VoiceEngineState.STANDBY_WAKEWORD, "No se detectó voz clara; vuelve a intentarlo.")
                        refreshListeningState()
                    }
                }.onFailure { err ->
                    onStateChanged(VoiceEngineState.ERROR_NO_MIC, "Error transcribiendo: ${err.message}")
                }
            }.onFailure { err ->
                onStateChanged(VoiceEngineState.ERROR_NO_MIC, "Micrófono no disponible: ${err.message}")
            }
        }
    }

    private fun hasRecordPermission(): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED

    fun refreshListeningState() {
        mainHandler.post {
            if (!foregroundActive || muted || isThinkingOrSpeaking) {
                return@post
            }
            if (!hasRecordPermission()) {
                onStateChanged(VoiceEngineState.ERROR_NO_MIC, "Permiso de micrófono pendiente")
                return@post
            }
            val inFollowUp = System.currentTimeMillis() < followUpExpiresAtMs
            val useSpeechRecognizer =
                SpeechRecognizer.isRecognitionAvailable(context) && consecutiveSpeechErrors < 3

            if (useSpeechRecognizer) {
                startSpeechRecognizerLoop(inFollowUp)
            } else {
                startAudioRecordVadFallbackLoop(inFollowUp)
            }
        }
    }

    private fun startSpeechRecognizerLoop(inFollowUp: Boolean) {
        if (speechRecognizer != null) return
        try {
            val sr = SpeechRecognizer.createSpeechRecognizer(context)
            speechRecognizer = sr
            sr.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {
                    val label = if (inFollowUp) {
                        "Conversación activa · Puedes seguir hablando"
                    } else {
                        "Escuchando «${getWakeWord().uppercase()}»..."
                    }
                    onStateChanged(
                        if (inFollowUp) VoiceEngineState.ACTIVE_CONVERSATION else VoiceEngineState.STANDBY_WAKEWORD,
                        label
                    )
                }

                override fun onBeginningOfSpeech() {}

                override fun onRmsChanged(rmsdB: Float) {
                    val norm = ((rmsdB + 2f) / 12f).coerceIn(0.05f, 1f)
                    onAudioLevel(norm)
                }

                override fun onBufferReceived(buffer: ByteArray?) {}

                override fun onEndOfSpeech() {
                    onAudioLevel(0.1f)
                }

                override fun onError(error: Int) {
                    stopSpeechRecognizer()
                    onAudioLevel(0f)
                    if (!foregroundActive || muted || isThinkingOrSpeaking) return
                    if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                        onStateChanged(VoiceEngineState.ERROR_NO_MIC, "Permiso RECORD_AUDIO requerido")
                        return
                    }
                    if (error == SpeechRecognizer.ERROR_AUDIO || error == SpeechRecognizer.ERROR_CLIENT) {
                        consecutiveSpeechErrors += 1
                    }
                    scheduleRestart(if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) 350L else 1000L)
                }

                override fun onResults(results: Bundle?) {
                    stopSpeechRecognizer()
                    onAudioLevel(0f)
                    consecutiveSpeechErrors = 0
                    val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    val best = matches?.firstOrNull()?.trim().orEmpty()
                    if (best.isNotEmpty()) {
                        val inFollowUpNow = System.currentTimeMillis() < followUpExpiresAtMs
                        val parsed = parseWakeCommand(best, getWakeWord(), inFollowUpNow)
                        if (parsed.accepted) {
                            if (parsed.wakeOnly) {
                                onWakeChime()
                                followUpExpiresAtMs = System.currentTimeMillis() + 14_000L
                                onStateChanged(
                                    VoiceEngineState.ACTIVE_CONVERSATION,
                                    "Te escucho, di tu orden..."
                                )
                                scheduleRestart(250L)
                            } else {
                                onWakeChime()
                                onCommandRecognized(parsed.commandText)
                            }
                            return
                        }
                    }
                    scheduleRestart(300L)
                }

                override fun onPartialResults(partialResults: Bundle?) {
                    val partial = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
                    if (!partial.isNullOrBlank()) {
                        val lower = partial.lowercase()
                        if (lower.contains(getWakeWord().lowercase())) {
                            onStateChanged(VoiceEngineState.ACTIVE_CONVERSATION, "Detectado «${getWakeWord().uppercase()}»...")
                        }
                    }
                }

                override fun onEvent(eventType: Int, params: Bundle?) {}
            })

            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, "es-ES")
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            }
            sr.startListening(intent)
        } catch (e: Exception) {
            stopSpeechRecognizer()
            consecutiveSpeechErrors += 1
            scheduleRestart(1200L)
        }
    }

    /** Respaldo real VAD cuando SpeechRecognizer no existe o falla en la TV */
    @SuppressLint("MissingPermission")
    private fun startAudioRecordVadFallbackLoop(inFollowUp: Boolean) {
        if (vadJob?.isActive == true) return
        vadJob = scope.launch {
            onStateChanged(
                if (inFollowUp) VoiceEngineState.ACTIVE_CONVERSATION else VoiceEngineState.STANDBY_WAKEWORD,
                "Escucha directa activa (modo respaldo TV)"
            )
            while (foregroundActive && !muted && !isThinkingOrSpeaking && hasRecordPermission()) {
                val wav = captureWavOnSpeechEnergy()
                if (wav != null && wav.size > 4400) {
                    onStateChanged(VoiceEngineState.TRANSCRIBING_FALLBACK, "Transcribiendo orden...")
                    val res = KapahBackendClient.transcribeWavAudio(getServerUrl(), wav)
                    val text = res.getOrNull()?.trim().orEmpty()
                    if (text.isNotEmpty()) {
                        val inFollowNow = System.currentTimeMillis() < followUpExpiresAtMs
                        val parsed = parseWakeCommand(text, getWakeWord(), inFollowNow)
                        if (parsed.accepted) {
                            if (parsed.wakeOnly) {
                                onWakeChime()
                                followUpExpiresAtMs = System.currentTimeMillis() + 14_000L
                            } else {
                                onWakeChime()
                                onCommandRecognized(parsed.commandText)
                                break
                            }
                        }
                    }
                }
                kotlinx.coroutines.delay(250)
            }
        }
    }

    @SuppressLint("MissingPermission")
    private suspend fun captureWavOnSpeechEnergy(): ByteArray? = withContext(Dispatchers.IO) {
        val sampleRate = 16000
        val minBuf = AudioRecord.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        ).coerceAtLeast(3200)

        val rec = runCatching {
            AudioRecord(
                MediaRecorder.AudioSource.VOICE_RECOGNITION,
                sampleRate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                minBuf * 2
            )
        }.getOrNull() ?: return@withContext null

        if (rec.state != AudioRecord.STATE_INITIALIZED) {
            rec.release()
            return@withContext null
        }

        val pcmOut = ByteArrayOutputStream()
        val buf = ShortArray(minBuf / 2)
        var speechDetected = false
        var silentChunks = 0
        val startedMs = System.currentTimeMillis()

        try {
            rec.startRecording()
            while (foregroundActive && !muted && !isThinkingOrSpeaking) {
                val read = rec.read(buf, 0, buf.size)
                if (read <= 0) break

                var sumSq = 0.0
                for (i in 0 until read) {
                    val v = buf[i].toDouble() / 32768.0
                    sumSq += v * v
                }
                val rms = sqrt(sumSq / read).toFloat()
                withContext(Dispatchers.Main) { onAudioLevel((rms * 7f).coerceIn(0.05f, 1f)) }

                if (rms > 0.025f) {
                    speechDetected = true
                    silentChunks = 0
                } else if (speechDetected) {
                    silentChunks += 1
                }

                if (speechDetected) {
                    val bb = ByteBuffer.allocate(read * 2).order(ByteOrder.LITTLE_ENDIAN)
                    for (i in 0 until read) bb.putShort(buf[i])
                    pcmOut.write(bb.array())
                }

                val elapsed = System.currentTimeMillis() - startedMs
                if (speechDetected && silentChunks >= 10) break
                if (!speechDetected && elapsed > 3500) break
                if (elapsed > 7000) break
            }
        } finally {
            runCatching { rec.stop() }
            runCatching { rec.release() }
            withContext(Dispatchers.Main) { onAudioLevel(0f) }
        }

        val pcm = pcmOut.toByteArray()
        if (!speechDetected || pcm.size < 6400) return@withContext null
        encodePcm16ToWav(pcm, sampleRate, 1)
    }

    @SuppressLint("MissingPermission")
    private suspend fun captureWavSnippet(durationMs: Long): Result<ByteArray> = withContext(Dispatchers.IO) {
        val sampleRate = 16000
        val minBuf = AudioRecord.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        ).coerceAtLeast(3200)

        val rec = AudioRecord(
            MediaRecorder.AudioSource.VOICE_RECOGNITION,
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
            minBuf * 2
        )
        if (rec.state != AudioRecord.STATE_INITIALIZED) {
            rec.release()
            return@withContext Result.failure(IllegalStateException("Hardware de audio no disponible"))
        }

        val pcmOut = ByteArrayOutputStream()
        val buf = ShortArray(minBuf / 2)
        val endMs = System.currentTimeMillis() + durationMs

        try {
            rec.startRecording()
            while (System.currentTimeMillis() < endMs && foregroundActive && !muted) {
                val read = rec.read(buf, 0, buf.size)
                if (read > 0) {
                    var sumSq = 0.0
                    for (i in 0 until read) {
                        val v = buf[i].toDouble() / 32768.0
                        sumSq += v * v
                    }
                    val rms = sqrt(sumSq / read).toFloat()
                    withContext(Dispatchers.Main) { onAudioLevel((rms * 7f).coerceIn(0.08f, 1f)) }
                    val bb = ByteBuffer.allocate(read * 2).order(ByteOrder.LITTLE_ENDIAN)
                    for (i in 0 until read) bb.putShort(buf[i])
                    pcmOut.write(bb.array())
                }
            }
        } finally {
            runCatching { rec.stop() }
            runCatching { rec.release() }
            withContext(Dispatchers.Main) { onAudioLevel(0f) }
        }
        Result.success(encodePcm16ToWav(pcmOut.toByteArray(), sampleRate, 1))
    }

    private fun scheduleRestart(delayMs: Long) {
        if (restartScheduled || !foregroundActive || muted || isThinkingOrSpeaking) return
        restartScheduled = true
        mainHandler.postDelayed({
            restartScheduled = false
            refreshListeningState()
        }, delayMs)
    }

    private fun stopSpeechRecognizer() {
        runCatching { speechRecognizer?.stopListening() }
        runCatching { speechRecognizer?.destroy() }
        speechRecognizer = null
    }

    private fun stopAllCapture() {
        mainHandler.removeCallbacksAndMessages(null)
        restartScheduled = false
        stopSpeechRecognizer()
        vadJob?.cancel()
        vadJob = null
    }

    companion object {
        fun parseWakeCommand(
            transcript: String,
            wakeWord: String,
            inFollowUpWindow: Boolean,
        ): WakeParseResult {
            val clean = transcript.trim()
            if (clean.isEmpty()) return WakeParseResult(false, false, "")
            val lower = clean.lowercase()
            val cleanWake = wakeWord.trim().lowercase().ifEmpty { "kapah" }

            // Accept common phonetic variants in Spanish ASR for "Kapah"
            val variants = listOf(cleanWake, "capa", "kapa", "capah", "cappa", "kapaa")
            var matchedVariant: String? = null
            var idx = -1
            for (v in variants) {
                val found = lower.indexOf(v)
                if (found >= 0) {
                    idx = found
                    matchedVariant = v
                    break
                }
            }

            if (matchedVariant != null && idx >= 0) {
                val after = clean
                    .substring(idx + matchedVariant.length)
                    .trimStart(',', ':', '.', ' ', '!', '?')
                    .trim()
                return if (after.length >= 2) {
                    WakeParseResult(accepted = true, wakeOnly = false, commandText = after)
                } else {
                    WakeParseResult(accepted = true, wakeOnly = true, commandText = "")
                }
            }

            return if (inFollowUpWindow) {
                WakeParseResult(accepted = true, wakeOnly = false, commandText = clean)
            } else {
                WakeParseResult(accepted = false, wakeOnly = false, commandText = "")
            }
        }

        fun encodePcm16ToWav(pcmData: ByteArray, sampleRate: Int, channels: Int): ByteArray {
            val byteRate = sampleRate * channels * 2
            val totalDataLen = pcmData.size + 36
            val header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
            header.put("RIFF".toByteArray(Charsets.US_ASCII))
            header.putInt(totalDataLen)
            header.put("WAVE".toByteArray(Charsets.US_ASCII))
            header.put("fmt ".toByteArray(Charsets.US_ASCII))
            header.putInt(16)
            header.putShort(1) // PCM
            header.putShort(channels.toShort())
            header.putInt(sampleRate)
            header.putInt(byteRate)
            header.putShort((channels * 2).toShort())
            header.putShort(16)
            header.put("data".toByteArray(Charsets.US_ASCII))
            header.putInt(pcmData.size)
            return header.array() + pcmData
        }
    }
}
