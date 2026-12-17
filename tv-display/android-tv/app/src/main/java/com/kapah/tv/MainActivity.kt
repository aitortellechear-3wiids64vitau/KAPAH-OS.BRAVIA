package com.kapah.tv

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.SurfaceTexture
import android.graphics.Typeface
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.text.TextUtils
import android.view.Gravity
import android.view.KeyEvent
import android.view.Surface
import android.view.TextureView
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class MainActivity : AppCompatActivity(), TextToSpeech.OnInitListener {

    private enum class TvTab { ASSISTANT, HARDWARE, REMOTE, PREFS }
    private enum class AiUiState(val label: String, val colorHex: String) {
        IDLE("EN REPOSO", "#94A3B8"),
        LISTENING("ESCUCHANDO", "#22D3EE"),
        THINKING("PROCESANDO", "#F59E0B"),
        SPEAKING("RESPONDIENDO", "#34D399"),
        ERROR("AVISO", "#FB7185"),
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val clockHandler = Handler(Looper.getMainLooper())

    private var currentTab = TvTab.ASSISTANT
    private var aiState = AiUiState.IDLE
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var speechRecognizer: SpeechRecognizer? = null
    private var micListeningNow = false
    private var cameraPreviewActive = false
    private var activeCameraDevice: CameraDevice? = null
    private var webView: WebView? = null
    private var webModeOpen = false

    // Top HUD views
    private lateinit var rootContainer: FrameLayout
    private lateinit var nativeShell: LinearLayout
    private lateinit var webOverlay: LinearLayout
    private lateinit var webContainer: FrameLayout
    private lateinit var webStatusBanner: TextView

    private lateinit var clockText: TextView
    private lateinit var dateText: TextView
    private lateinit var weatherText: TextView
    private lateinit var aiStateBadge: TextView
    private lateinit var hwActiveBadge: TextView
    private lateinit var tabContentScroll: ScrollView
    private lateinit var tabContentContainer: LinearLayout

    // Live assistant references
    private var lastTranscript = ""
    private var lastAssistantReply = "Listo para ayudarte en tu Sony Bravia KD-32W800. Pulsa 'Dictar por voz' o escribe una consulta."
    private var cachedSync: TvSyncPayload? = null
    private var fallbackWeather = "Clima pendiente"

    private val tabButtons = mutableMapOf<TvTab, Button>()

    private val clockRunnable = object : Runnable {
        override fun run() {
            updateClockAndBadges()
            clockHandler.postDelayed(this, 1000L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        tts = runCatching { TextToSpeech(this, this) }.getOrNull()

        loadCachedSync()
        buildRootUi()
        renderCurrentTab()
        refreshRemoteData()

        clockHandler.post(clockRunnable)
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            val res = tts?.setLanguage(Locale("es", "ES"))
            ttsReady = res != TextToSpeech.LANG_MISSING_DATA && res != TextToSpeech.LANG_NOT_SUPPORTED
        }
    }

    private fun loadCachedSync() {
        val raw = KapahTvPrefs.prefs(this).getString(KapahTvPrefs.KEY_CACHED_SYNC_JSON, null)
        if (!raw.isNullOrBlank()) {
            cachedSync = runCatching { KapahBackendClient.parseSyncJson(raw) }.getOrNull()
        }
    }

    private fun refreshRemoteData() {
        val baseUrl = KapahTvPrefs.getServerBaseUrl(this)
        scope.launch {
            if (baseUrl.isNotBlank()) {
                val res = KapahBackendClient.fetchSync(baseUrl)
                res.onSuccess { sync ->
                    cachedSync = sync
                    KapahTvPrefs.prefs(this@MainActivity).edit()
                        .putString(KapahTvPrefs.KEY_CACHED_SYNC_JSON, sync.rawJson)
                        .apply()
                    updateClockAndBadges()
                    if (currentTab == TvTab.ASSISTANT) renderCurrentTab()
                }
            } else {
                fallbackWeather = KapahBackendClient.fetchOpenMeteoFallback()
                updateClockAndBadges()
            }
        }
    }

    private fun buildRootUi() {
        rootContainer = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#050912"))
        }

        nativeShell = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(28), dp(20), dp(28), dp(20))
        }

        // Top HUD Header
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, 0, 0, dp(12))
        }

        val leftTitleCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        val brand = TextView(this).apply {
            text = "KAPAH OS · SONY BRAVIA TV"
            textSize = 22f
            setTypeface(Typeface.DEFAULT_BOLD)
            setTextColor(Color.parseColor("#22D3EE"))
        }
        dateText = TextView(this).apply {
            textSize = 14f
            setTextColor(Color.parseColor("#94A3B8"))
        }
        weatherText = TextView(this).apply {
            textSize = 14f
            setTextColor(Color.parseColor("#CBD5E1"))
        }
        leftTitleCol.addView(brand)
        leftTitleCol.addView(dateText)
        leftTitleCol.addView(weatherText)

        val rightStatusCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.END
        }
        clockText = TextView(this).apply {
            textSize = 34f
            typeface = Typeface.MONOSPACE
            setTextColor(Color.parseColor("#F1F5F9"))
            gravity = Gravity.END
        }
        val badgesRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END
        }
        hwActiveBadge = TextView(this).apply {
            textSize = 12f
            typeface = Typeface.MONOSPACE
            setPadding(0, 0, dp(14), 0)
        }
        aiStateBadge = TextView(this).apply {
            textSize = 12f
            typeface = Typeface.MONOSPACE
        }
        badgesRow.addView(hwActiveBadge)
        badgesRow.addView(aiStateBadge)
        rightStatusCol.addView(clockText)
        rightStatusCol.addView(badgesRow)

        header.addView(leftTitleCol)
        header.addView(rightStatusCol)
        nativeShell.addView(header)

        // Navigation Tabs (D-pad friendly)
        val navRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, 0, 0, dp(14))
        }
        val tabDefs = listOf(
            TvTab.ASSISTANT to "Inicio y Asistente",
            TvTab.HARDWARE to "Cámara y Micrófono",
            TvTab.REMOTE to "Mando RMF-TX520E",
            TvTab.PREFS to "Preferencias y Web",
        )
        tabDefs.forEachIndexed { index, (tab, title) ->
            val btn = createTvButton(title) {
                currentTab = tab
                updateTabHighlights()
                renderCurrentTab()
            }.apply {
                val lp = LinearLayout.LayoutParams(0, dp(48), 1f)
                if (index < tabDefs.lastIndex) lp.rightMargin = dp(10)
                layoutParams = lp
            }
            tabButtons[tab] = btn
            navRow.addView(btn)
        }
        nativeShell.addView(navRow)

        tabContentContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        tabContentScroll = ScrollView(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
            addView(tabContentContainer)
        }
        nativeShell.addView(tabContentScroll)

        // WebView overlay (launched explicitly or when preferred, with safe error recovery)
        webOverlay = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
            setBackgroundColor(Color.parseColor("#050912"))
        }
        val webTopBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(10), dp(16), dp(10))
            setBackgroundColor(Color.parseColor("#0B1324"))
        }
        webStatusBanner = TextView(this).apply {
            text = "Modo Web HUD KAPAH (?mode=tv) · Pulsa Atrás para volver a TV nativa"
            textSize = 13f
            setTextColor(Color.parseColor("#CBD5E1"))
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        val closeWebBtn = createTvButton("Volver a TV Nativa") { closeWebHud() }.apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(42))
        }
        webTopBar.addView(webStatusBanner)
        webTopBar.addView(closeWebBtn)
        webContainer = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
        }
        webOverlay.addView(webTopBar)
        webOverlay.addView(webContainer)

        rootContainer.addView(nativeShell)
        rootContainer.addView(webOverlay)
        setContentView(rootContainer)

        updateTabHighlights()
        updateClockAndBadges()
        tabButtons[TvTab.ASSISTANT]?.requestFocus()
    }

    private fun updateTabHighlights() {
        tabButtons.forEach { (tab, btn) ->
            btn.isSelected = (tab == currentTab)
            btn.setTextColor(
                Color.parseColor(if (tab == currentTab) "#22D3EE" else "#E2E8F0")
            )
        }
    }

    private fun updateClockAndBadges() {
        val now = Date()
        clockText.text = SimpleDateFormat("HH:mm:ss", Locale("es", "ES")).format(now)
        dateText.text = SimpleDateFormat("EEEE, d 'de' MMMM yyyy", Locale("es", "ES"))
            .format(now)
            .replaceFirstChar { it.uppercase() }

        weatherText.text = cachedSync?.weatherLine ?: fallbackWeather

        aiStateBadge.text = "IA: ${aiState.label}"
        aiStateBadge.setTextColor(Color.parseColor(aiState.colorHex))

        val micFlag = if (micListeningNow) "MIC ACTIVO" else "MIC INACTIVO"
        val camFlag = if (cameraPreviewActive) "CÁM ACTIVA" else "CÁM INACTIVA"
        hwActiveBadge.text = "$micFlag · $camFlag"
        hwActiveBadge.setTextColor(
            Color.parseColor(
                if (micListeningNow || cameraPreviewActive) "#22D3EE" else "#64748B"
            )
        )
    }

    private fun setAiUiState(next: AiUiState) {
        aiState = next
        runOnUiThread { updateClockAndBadges() }
    }

    private fun renderCurrentTab() {
        tabContentContainer.removeAllViews()
        when (currentTab) {
            TvTab.ASSISTANT -> renderAssistantTab()
            TvTab.HARDWARE -> renderHardwareTab()
            TvTab.REMOTE -> renderRemoteTab()
            TvTab.PREFS -> renderPrefsTab()
        }
    }

    private fun renderAssistantTab() {
        val prefs = KapahTvPrefs.prefs(this)
        val serverUrl = KapahTvPrefs.getServerBaseUrl(this)
        val briefMode = prefs.getBoolean(KapahTvPrefs.KEY_BRIEF_TV_REPLIES, true)

        val split = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }

        // Left column: Conversational AI + Voice + Keyboard
        val leftCard = createSectionCard("Asistente Conversacional KAPAH (${if (briefMode) "Respuestas breves TV" else "Modo completo"})").apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1.3f).apply {
                rightMargin = dp(14)
            }
        }

        if (serverUrl.isBlank()) {
            leftCard.addView(
                makeMutedLabel("Servidor local no configurado. Puedes usar reloj, agenda en caché y pruebas de hardware, o configurar la IP de tu Mac en Preferencias para conectar la IA.")
            )
        }

        if (lastTranscript.isNotBlank()) {
            leftCard.addView(makeBodyLabel("Tú: «$lastTranscript»", "#22D3EE"))
        }

        val replyView = makeBodyLabel(lastAssistantReply, "#F1F5F9").apply {
            textSize = 18f
            setPadding(0, dp(8), 0, dp(12))
        }
        leftCard.addView(replyView)

        val promptInput = EditText(this).apply {
            hint = "Escribe con el teclado o mando (ej. ¿Qué tengo hoy?)"
            setHintTextColor(Color.parseColor("#64748B"))
            setTextColor(Color.parseColor("#F1F5F9"))
            setBackgroundColor(Color.parseColor("#050912"))
            setPadding(dp(12), dp(10), dp(12), dp(10))
            isSingleLine = true
            setOnEditorActionListener { _, _, _ ->
                val text = text.toString().trim()
                if (text.isNotEmpty()) {
                    setText("")
                    submitAiPrompt(text)
                }
                true
            }
        }
        leftCard.addView(promptInput)

        val actionRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(10), 0, 0)
        }
        val sendBtn = createTvButton("Enviar consulta") {
            val text = promptInput.text.toString().trim()
            if (text.isNotEmpty()) {
                promptInput.setText("")
                submitAiPrompt(text)
            }
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(46), 1f).apply { rightMargin = dp(8) }
        }
        val voiceBtn = createTvButton(if (micListeningNow) "Detener micro" else "Hablar por voz") {
            if (micListeningNow) stopVoiceDictation() else startVoiceDictation()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(46), 1f).apply { rightMargin = dp(8) }
        }
        val speakBtn = createTvButton("Repetir en voz") {
            speakSpanish(lastAssistantReply)
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(46), 1f)
        }
        actionRow.addView(sendBtn)
        actionRow.addView(voiceBtn)
        actionRow.addView(speakBtn)
        leftCard.addView(actionRow)

        // Quick TV Prompts (1-click D-pad)
        val quickRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(10), 0, 0)
        }
        listOf(
            "¿Qué tengo hoy?" to "¿Qué tengo hoy?",
            "Próximo autobús" to "¿Cuándo pasa el siguiente autobús?",
            "Modo Descanso" to "Activa la rutina Modo Descanso",
        ).forEachIndexed { idx, (label, prompt) ->
            val qBtn = createTvButton(label) { submitAiPrompt(prompt) }.apply {
                textSize = 13f
                layoutParams = LinearLayout.LayoutParams(0, dp(42), 1f).apply {
                    if (idx < 2) rightMargin = dp(8)
                }
            }
            quickRow.addView(qBtn)
        }
        leftCard.addView(quickRow)

        // Right column: Useful Info (Tasks, Agenda, Transit)
        val rightCard = createSectionCard("Información de Hoy").apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        val sync = cachedSync
        if (sync == null) {
            rightCard.addView(makeMutedLabel("Sin sincronización reciente con KAPAH Core. Configura la IP del Mac en Preferencias."))
        } else {
            rightCard.addView(makeBodyLabel("Autobús: ${sync.transitLine}", "#22D3EE"))
            rightCard.addView(makeBodyLabel("Tareas pendientes (${sync.tasks.size}):", "#93C5FD").apply {
                setPadding(0, dp(10), 0, dp(4))
            })
            if (sync.tasks.isEmpty()) {
                rightCard.addView(makeMutedLabel("Sin tareas pendientes."))
            } else {
                sync.tasks.take(4).forEach { t ->
                    rightCard.addView(makeBodyLabel("• $t", "#E2E8F0"))
                }
            }
            rightCard.addView(makeBodyLabel("Agenda (${sync.events.size}):", "#93C5FD").apply {
                setPadding(0, dp(10), 0, dp(4))
            })
            if (sync.events.isEmpty()) {
                rightCard.addView(makeMutedLabel("Sin eventos hoy."))
            } else {
                sync.events.take(3).forEach { ev ->
                    rightCard.addView(makeBodyLabel("• $ev", "#CBD5E1"))
                }
            }
        }
        val syncBtn = createTvButton("Actualizar datos") { refreshRemoteData() }.apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(44)).apply {
                topMargin = dp(12)
            }
        }
        rightCard.addView(syncBtn)

        split.addView(leftCard)
        split.addView(rightCard)
        tabContentContainer.addView(split)
    }

    private fun submitAiPrompt(prompt: String) {
        val prefs = KapahTvPrefs.prefs(this)
        val serverUrl = KapahTvPrefs.getServerBaseUrl(this)
        val briefMode = prefs.getBoolean(KapahTvPrefs.KEY_BRIEF_TV_REPLIES, true)
        lastTranscript = prompt
        setAiUiState(AiUiState.THINKING)
        if (currentTab == TvTab.ASSISTANT) renderCurrentTab()

        scope.launch {
            val res = KapahBackendClient.sendBrainPrompt(serverUrl, prompt, briefMode)
            res.onSuccess { replyObj ->
                lastAssistantReply = replyObj.reply
                setAiUiState(AiUiState.IDLE)
                if (currentTab == TvTab.ASSISTANT) renderCurrentTab()
                speakSpanish(replyObj.reply)
            }.onFailure { err ->
                lastAssistantReply = "No se pudo obtener respuesta de IA: ${err.message ?: "Error de conexión"}. Comprueba la clave API en el servidor sin inventar respuestas."
                setAiUiState(AiUiState.ERROR)
                if (currentTab == TvTab.ASSISTANT) renderCurrentTab()
            }
        }
    }

    private fun speakSpanish(text: String) {
        if (!ttsReady || text.isBlank()) return
        setAiUiState(AiUiState.SPEAKING)
        tts?.speak(text.take(450), TextToSpeech.QUEUE_FLUSH, null, "kapah_tv_tts")
        clockHandler.postDelayed({
            if (aiState == AiUiState.SPEAKING) setAiUiState(AiUiState.IDLE)
        }, 4500L)
    }

    private fun startVoiceDictation() {
        val prefs = KapahTvPrefs.prefs(this)
        if (!prefs.getBoolean(KapahTvPrefs.KEY_MIC_ENABLED, false)) {
            lastAssistantReply = "El permiso funcional de micrófono está desactivado en 'Cámara y Micrófono'. Actívalo explícitamente antes de dictar."
            renderCurrentTab()
            return
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.RECORD_AUDIO), REQ_MIC)
            return
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            lastAssistantReply = "Esta Sony Bravia no tiene un servicio SpeechRecognizer disponible para apps de terceros. Utiliza el teclado en pantalla o el botón de micrófono del sistema."
            renderCurrentTab()
            return
        }

        stopVoiceDictation()
        try {
            speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this).apply {
                setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {
                        micListeningNow = true
                        setAiUiState(AiUiState.LISTENING)
                    }
                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {}
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {
                        micListeningNow = false
                        updateClockAndBadges()
                    }
                    override fun onError(error: Int) {
                        micListeningNow = false
                        setAiUiState(AiUiState.ERROR)
                        lastAssistantReply = "Error de captura de voz Android (código $error). Puedes escribir tu consulta con el mando."
                        if (currentTab == TvTab.ASSISTANT) renderCurrentTab()
                    }
                    override fun onResults(results: Bundle?) {
                        micListeningNow = false
                        val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val spoken = matches?.firstOrNull()?.trim() ?: ""
                        if (spoken.isNotEmpty()) {
                            submitAiPrompt(spoken)
                        } else {
                            setAiUiState(AiUiState.IDLE)
                        }
                    }
                    override fun onPartialResults(partialResults: Bundle?) {}
                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })
            }
            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, "es-ES")
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
            }
            micListeningNow = true
            setAiUiState(AiUiState.LISTENING)
            speechRecognizer?.startListening(intent)
        } catch (e: Exception) {
            micListeningNow = false
            setAiUiState(AiUiState.ERROR)
            lastAssistantReply = "No se pudo iniciar el micrófono: ${e.message}"
            if (currentTab == TvTab.ASSISTANT) renderCurrentTab()
        }
    }

    private fun stopVoiceDictation() {
        runCatching { speechRecognizer?.stopListening() }
        runCatching { speechRecognizer?.destroy() }
        speechRecognizer = null
        micListeningNow = false
        if (aiState == AiUiState.LISTENING) setAiUiState(AiUiState.IDLE)
        updateClockAndBadges()
    }

    private fun renderHardwareTab() {
        val prefs = KapahTvPrefs.prefs(this)
        val report = HardwareProbe.inspect(this)

        val card = createSectionCard("Diagnóstico Real de Hardware · Cámara y Micrófono (Sony Bravia KD-32W800)")
        card.addView(makeBodyLabel("CÁMARA: ${report.cameraSummary}", if (report.cameraIds.isNotEmpty()) "#34D399" else "#FBBF24"))
        card.addView(makeBodyLabel("MICRÓFONO: ${report.micSummary}", if (report.audioInputNames.isNotEmpty()) "#34D399" else "#FBBF24").apply {
            setPadding(0, dp(8), 0, dp(10))
        })

        val micToggle = CheckBox(this).apply {
            text = "Permitir uso del micrófono cuando pulse 'Hablar' (Permiso sistema: ${if (report.hasMicPermission) "CONCEDIDO" else "PENDIENTE"})"
            isChecked = prefs.getBoolean(KapahTvPrefs.KEY_MIC_ENABLED, false) && report.hasMicPermission
            setTextColor(Color.parseColor("#F1F5F9"))
            setOnCheckedChangeListener { _, checked ->
                if (checked && !report.hasMicPermission) {
                    ActivityCompat.requestPermissions(this@MainActivity, arrayOf(Manifest.permission.RECORD_AUDIO), REQ_MIC)
                }
                prefs.edit().putBoolean(KapahTvPrefs.KEY_MIC_ENABLED, checked).apply()
            }
        }
        val camToggle = CheckBox(this).apply {
            text = "Permitir uso de cámara USB/integrada únicamente bajo prueba manual (Permiso sistema: ${if (report.hasCameraPermission) "CONCEDIDO" else "PENDIENTE"})"
            isChecked = prefs.getBoolean(KapahTvPrefs.KEY_CAMERA_ENABLED, false) && report.hasCameraPermission
            setTextColor(Color.parseColor("#F1F5F9"))
            setOnCheckedChangeListener { _, checked ->
                if (checked && !report.hasCameraPermission) {
                    ActivityCompat.requestPermissions(this@MainActivity, arrayOf(Manifest.permission.CAMERA), REQ_CAMERA)
                }
                if (!checked) closeCameraPreview()
                prefs.edit().putBoolean(KapahTvPrefs.KEY_CAMERA_ENABLED, checked).apply()
            }
        }
        card.addView(micToggle)
        card.addView(camToggle)

        val btnRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(12), 0, dp(10))
        }
        val reqPermsBtn = createTvButton("Solicitar Permisos Android") {
            ActivityCompat.requestPermissions(
                this,
                arrayOf(Manifest.permission.RECORD_AUDIO, Manifest.permission.CAMERA),
                REQ_BOTH
            )
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(46), 1f).apply { rightMargin = dp(10) }
        }
        val camTestBtn = createTvButton(if (cameraPreviewActive) "Cerrar Cámara" else "Probar Cámara Real") {
            if (cameraPreviewActive) {
                closeCameraPreview()
                renderCurrentTab()
            } else {
                renderCurrentTab()
            }
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(46), 1f)
        }
        btnRow.addView(reqPermsBtn)
        btnRow.addView(camTestBtn)
        card.addView(btnRow)

        if (prefs.getBoolean(KapahTvPrefs.KEY_CAMERA_ENABLED, false) &&
            report.hasCameraPermission &&
            report.cameraIds.isNotEmpty()
        ) {
            val preview = TextureView(this).apply {
                layoutParams = LinearLayout.LayoutParams(dp(384), dp(216))
                surfaceTextureListener = object : TextureView.SurfaceTextureListener {
                    override fun onSurfaceTextureAvailable(surface: SurfaceTexture, w: Int, h: Int) {
                        openFirstCameraOnSurface(Surface(surface))
                    }
                    override fun onSurfaceTextureSizeChanged(s: SurfaceTexture, w: Int, h: Int) {}
                    override fun onSurfaceTextureDestroyed(s: SurfaceTexture): Boolean {
                        closeCameraPreview()
                        return true
                    }
                    override fun onSurfaceTextureUpdated(s: SurfaceTexture) {}
                }
            }
            card.addView(preview)
        } else if (report.cameraIds.isEmpty()) {
            card.addView(
                makeMutedLabel("Nota de hardware: la KD-32W800 no trae cámara integrada. Para videovisión local conecta una webcam USB UVC (o Sony BRAVIA CAM) a un puerto USB del televisor y vuelve a pulsar esta pestaña.")
            )
        }

        tabContentContainer.addView(card)
    }

    @SuppressLint("MissingPermission")
    private fun openFirstCameraOnSurface(surface: Surface) {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            return
        }
        try {
            val mgr = getSystemService(CAMERA_SERVICE) as CameraManager
            val firstId = mgr.cameraIdList.firstOrNull() ?: return
            mgr.openCamera(firstId, object : CameraDevice.StateCallback() {
                override fun onOpened(camera: CameraDevice) {
                    activeCameraDevice = camera
                    cameraPreviewActive = true
                    runOnUiThread { updateClockAndBadges() }
                    runCatching {
                        val req = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply {
                            addTarget(surface)
                        }
                        @Suppress("DEPRECATION")
                        camera.createCaptureSession(
                            listOf(surface),
                            object : CameraCaptureSession.StateCallback() {
                                override fun onConfigured(session: CameraCaptureSession) {
                                    runCatching { session.setRepeatingRequest(req.build(), null, null) }
                                }
                                override fun onConfigureFailed(session: CameraCaptureSession) {}
                            },
                            null
                        )
                    }
                }
                override fun onDisconnected(camera: CameraDevice) {
                    camera.close()
                    cameraPreviewActive = false
                }
                override fun onError(camera: CameraDevice, error: Int) {
                    camera.close()
                    cameraPreviewActive = false
                }
            }, null)
        } catch (_: Exception) {
            cameraPreviewActive = false
        }
    }

    private fun closeCameraPreview() {
        runCatching { activeCameraDevice?.close() }
        activeCameraDevice = null
        cameraPreviewActive = false
        updateClockAndBadges()
    }

    private fun renderRemoteTab() {
        val prefs = KapahTvPrefs.prefs(this)
        val lastKey = prefs.getString(KapahTvPrefs.KEY_LAST_REMOTE_KEY, "Ninguna pulsación registrada por AccessibilityService todavía.")
        val accessibilityEnabled = isAccessibilityServiceEnabled()

        val card = createSectionCard("Botón Prime Video y Mando Sony RMF-TX520E")
        card.addView(
            makeBodyLabel(
                "Estado Servicio de Accesibilidad (Sin root): ${if (accessibilityEnabled) "ACTIVO" else "INACTIVO"}",
                if (accessibilityEnabled) "#34D399" else "#FBBF24"
            )
        )
        card.addView(
            makeBodyLabel("Última tecla capturada por el servicio: $lastKey", "#22D3EE").apply {
                setPadding(0, dp(6), 0, dp(10))
            }
        )
        card.addView(
            makeMutedLabel(
                "REALIDAD TÉCNICA DEL FIRMWARE SONY BRAVIA:\n" +
                    "• En la mayoría de televisores Sony Android TV, el botón físico 'Prime Video' está reservado por el demonio de sistema de Sony y abre com.amazon.amazonvideo.livingroom antes de pasar por AccessibilityService.\n" +
                    "• Si al pulsar Prime Video no aparece ningún código aquí debajo, el firmware bloquea su intercepción directa sin modificar el sistema.\n" +
                    "• Alternativas legales y seguras sin root:\n" +
                    "  1) Activa 'KAPAH Remap RMF-TX520E' en Ajustes > Accesibilidad y asigna una tecla libre del mando (p. ej. botón TV / color / guía) o el acceso directo en la fila de apps Leanback.\n" +
                    "  2) Si no utilizas Prime Video en la TV, puedes inhabilitar temporalmente su app con ADB reversible (`adb shell pm disable-user --user 0 com.amazon.amazonvideo.livingroom`) o usar apps de reasignación estándar (Button Mapper) sobre teclas no reservadas por hardware."
            )
        )

        val remapToggle = CheckBox(this).apply {
            text = "Activar apertura de KAPAH TV al pulsar el keyCode/scanCode configurado"
            isChecked = prefs.getBoolean(KapahTvPrefs.KEY_REMAP_PRIME_ENABLED, false)
            setTextColor(Color.parseColor("#F1F5F9"))
            setOnCheckedChangeListener { _, checked ->
                prefs.edit().putBoolean(KapahTvPrefs.KEY_REMAP_PRIME_ENABLED, checked).apply()
            }
        }
        card.addView(remapToggle)

        val btnRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(10), 0, 0)
        }
        val openAccBtn = createTvButton("Abrir Ajustes Accesibilidad TV") {
            runCatching { startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(46), 1f).apply { rightMargin = dp(10) }
        }
        val testGreenKeyBtn = createTvButton("Vincular última tecla libre detectada") {
            // Example: binds KeyEvent.KEYCODE_PROG_BLUE / last non-dpad key if stored in logs
            prefs.edit().putInt(KapahTvPrefs.KEY_PRIME_KEYCODE, KeyEvent.KEYCODE_PROG_BLUE).apply()
            prefs.edit().putBoolean(KapahTvPrefs.KEY_REMAP_PRIME_ENABLED, true).apply()
            renderCurrentTab()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(46), 1f)
        }
        btnRow.addView(openAccBtn)
        btnRow.addView(testGreenKeyBtn)
        card.addView(btnRow)

        tabContentContainer.addView(card)
    }

    private fun renderPrefsTab() {
        val prefs = KapahTvPrefs.prefs(this)
        val card = createSectionCard("Preferencias Locales, IA y Conexión con Mac / Backend")

        card.addView(makeMutedLabel("Dirección del backend KAPAH OS en red local (ej. http://192.168.1.50:3000):"))
        val urlInput = EditText(this).apply {
            setText(prefs.getString(KapahTvPrefs.KEY_SERVER_URL, "http://192.168.1.50:3000"))
            setTextColor(Color.parseColor("#F1F5F9"))
            setBackgroundColor(Color.parseColor("#050912"))
            setPadding(dp(12), dp(10), dp(12), dp(10))
            isSingleLine = true
        }
        card.addView(urlInput)

        val briefBox = CheckBox(this).apply {
            text = "Respuestas breves optimizadas para televisión"
            isChecked = prefs.getBoolean(KapahTvPrefs.KEY_BRIEF_TV_REPLIES, true)
            setTextColor(Color.parseColor("#F1F5F9"))
        }
        val memoryBox = CheckBox(this).apply {
            text = "Recordar preferencias y contexto en el servidor"
            isChecked = prefs.getBoolean(KapahTvPrefs.KEY_REMEMBER_PREFS, true)
            setTextColor(Color.parseColor("#F1F5F9"))
        }
        val bootBox = CheckBox(this).apply {
            text = "Intentar arrancar KAPAH TV automáticamente al encender en frío (BootReceiver)"
            isChecked = prefs.getBoolean(KapahTvPrefs.KEY_AUTO_START_BOOT, true)
            setTextColor(Color.parseColor("#F1F5F9"))
        }
        card.addView(briefBox)
        card.addView(memoryBox)
        card.addView(bootBox)

        val currentProvider = prefs.getString(KapahTvPrefs.KEY_AI_PROVIDER, "gemini") ?: "gemini"
        val currentModel = prefs.getString(KapahTvPrefs.KEY_AI_MODEL, "gemini-4-hydrogen") ?: "gemini-4-hydrogen"
        val aiLabel = makeBodyLabel("Proveedor IA activo: $currentProvider · Modelo: $currentModel (las claves API se guardan solo en el servidor)", "#22D3EE").apply {
            setPadding(0, dp(8), 0, dp(8))
        }
        card.addView(aiLabel)

        val providerRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        listOf(
            Triple("Gemini (Gratis)", "gemini", "gemini-4-hydrogen"),
            Triple("Gemini Lite", "gemini", "gemini-3.5-flash-lite"),
            Triple("Groq (Gratis)", "groq", "llama-3.3-70b-versatile"),
        ).forEachIndexed { idx, (label, prov, model) ->
            val pBtn = createTvButton(label) {
                prefs.edit()
                    .putString(KapahTvPrefs.KEY_AI_PROVIDER, prov)
                    .putString(KapahTvPrefs.KEY_AI_MODEL, model)
                    .apply()
                renderCurrentTab()
            }.apply {
                textSize = 13f
                layoutParams = LinearLayout.LayoutParams(0, dp(42), 1f).apply {
                    if (idx < 2) rightMargin = dp(8)
                }
            }
            providerRow.addView(pBtn)
        }
        card.addView(providerRow)

        val actionRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(14), 0, 0)
        }
        val saveBtn = createTvButton("Guardar y Sincronizar") {
            val normalized = KapahTvPrefs.normalizeServerBaseUrl(urlInput.text.toString())
            KapahTvPrefs.setServerBaseUrl(this, normalized)
            prefs.edit()
                .putBoolean(KapahTvPrefs.KEY_BRIEF_TV_REPLIES, briefBox.isChecked)
                .putBoolean(KapahTvPrefs.KEY_REMEMBER_PREFS, memoryBox.isChecked)
                .putBoolean(KapahTvPrefs.KEY_AUTO_START_BOOT, bootBox.isChecked)
                .apply()

            scope.launch {
                val p = prefs.getString(KapahTvPrefs.KEY_AI_PROVIDER, "gemini") ?: "gemini"
                val m = prefs.getString(KapahTvPrefs.KEY_AI_MODEL, "gemini-4-hydrogen") ?: "gemini-4-hydrogen"
                KapahBackendClient.syncPreferencesToServer(
                    normalized,
                    p,
                    m,
                    briefBox.isChecked,
                    memoryBox.isChecked
                )
                refreshRemoteData()
            }
            lastAssistantReply = "Preferencias guardadas localmente en la Sony Bravia."
            currentTab = TvTab.ASSISTANT
            updateTabHighlights()
            renderCurrentTab()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(46), 1f).apply { rightMargin = dp(10) }
        }
        val webBtn = createTvButton("Abrir Web HUD (?mode=tv)") {
            openWebHud(KapahTvPrefs.normalizeServerBaseUrl(urlInput.text.toString()))
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(46), 1f)
        }
        actionRow.addView(saveBtn)
        actionRow.addView(webBtn)
        card.addView(actionRow)

        tabContentContainer.addView(card)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun openWebHud(baseUrl: String) {
        if (baseUrl.isBlank()) {
            lastAssistantReply = "Introduce primero la dirección HTTP de tu servidor KAPAH OS para abrir el Web HUD."
            currentTab = TvTab.ASSISTANT
            updateTabHighlights()
            renderCurrentTab()
            return
        }
        try {
            val wvPkg = WebView.getCurrentWebViewPackage()
            if (wvPkg == null) {
                lastAssistantReply = "Android System WebView no está disponible en esta TV; continúa usando la interfaz nativa de KAPAH TV."
                currentTab = TvTab.ASSISTANT
                updateTabHighlights()
                renderCurrentTab()
                return
            }

            webContainer.removeAllViews()
            webView = WebView(this).apply {
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
                settings.mediaPlaybackRequiresUserGesture = false
                settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                settings.useWideViewPort = true
                settings.loadWithOverviewMode = true
                webViewClient = object : WebViewClient() {
                    override fun onReceivedError(
                        view: WebView?,
                        request: WebResourceRequest?,
                        error: WebResourceError?
                    ) {
                        if (request?.isForMainFrame == true) {
                            runOnUiThread {
                                webStatusBanner.text =
                                    "No se pudo conectar con $baseUrl (${error?.description ?: "error de red"}). Pulsa 'Volver a TV Nativa'."
                            }
                        }
                    }
                }
                webChromeClient = object : WebChromeClient() {
                    override fun onPermissionRequest(request: PermissionRequest) {
                        runOnUiThread {
                            val allowed = mutableListOf<String>()
                            request.resources.forEach { res ->
                                if (res == PermissionRequest.RESOURCE_AUDIO_CAPTURE &&
                                    ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                                ) {
                                    allowed.add(res)
                                } else if (res == PermissionRequest.RESOURCE_VIDEO_CAPTURE &&
                                    ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
                                ) {
                                    allowed.add(res)
                                }
                            }
                            if (allowed.isNotEmpty()) request.grant(allowed.toTypedArray())
                            else request.deny()
                        }
                    }
                }
                loadUrl("$baseUrl/?mode=tv")
            }
            webContainer.addView(webView)
            webOverlay.visibility = View.VISIBLE
            nativeShell.visibility = View.GONE
            webModeOpen = true
        } catch (e: Exception) {
            lastAssistantReply = "WebView no pudo iniciarse de forma segura (${e.message}). KAPAH sigue funcionando en modo nativo."
            closeWebHud()
        }
    }

    private fun closeWebHud() {
        runCatching { webView?.stopLoading() }
        runCatching { webView?.destroy() }
        webView = null
        webContainer.removeAllViews()
        webOverlay.visibility = View.GONE
        nativeShell.visibility = View.VISIBLE
        webModeOpen = false
    }

    private fun isAccessibilityServiceEnabled(): Boolean {
        val expected = "$packageName/${KeyMapperAccessibilityService::class.java.name}"
        val enabled = Settings.Secure.getString(
            contentResolver,
            Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
        ) ?: return false
        return TextUtils.SimpleStringSplitter(':').apply { setString(enabled) }.any {
            it.equals(expected, ignoreCase = true)
        }
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (webModeOpen) {
            closeWebHud()
            return
        }
        if (currentTab != TvTab.ASSISTANT) {
            currentTab = TvTab.ASSISTANT
            updateTabHighlights()
            renderCurrentTab()
            return
        }
        super.onBackPressed()
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        renderCurrentTab()
    }

    override fun onDestroy() {
        clockHandler.removeCallbacks(clockRunnable)
        stopVoiceDictation()
        closeCameraPreview()
        closeWebHud()
        runCatching { tts?.stop(); tts?.shutdown() }
        scope.cancel()
        super.onDestroy()
    }

    private fun createSectionCard(title: String): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#0B1324"))
            setPadding(dp(18), dp(16), dp(18), dp(16))
            addView(
                TextView(this@MainActivity).apply {
                    text = title
                    textSize = 18f
                    setTypeface(Typeface.DEFAULT_BOLD)
                    setTextColor(Color.parseColor("#38BDF8"))
                    setPadding(0, 0, 0, dp(10))
                }
            )
        }
    }

    private fun createTvButton(label: String, onClick: () -> Unit): Button {
        return Button(this).apply {
            text = label
            isAllCaps = false
            textSize = 15f
            setTextColor(Color.parseColor("#F1F5F9"))
            setBackgroundResource(R.drawable.dpad_focus_bg)
            isFocusable = true
            isFocusableInTouchMode = true
            setPadding(dp(14), dp(8), dp(14), dp(8))
            setOnClickListener { onClick() }
        }
    }

    private fun makeBodyLabel(text: String, colorHex: String): TextView =
        TextView(this).apply {
            this.text = text
            textSize = 15f
            setTextColor(Color.parseColor(colorHex))
        }

    private fun makeMutedLabel(text: String): TextView =
        TextView(this).apply {
            this.text = text
            textSize = 13f
            setTextColor(Color.parseColor("#94A3B8"))
        }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    companion object {
        private const val REQ_MIC = 101
        private const val REQ_CAMERA = 102
        private const val REQ_BOTH = 103
    }
}
