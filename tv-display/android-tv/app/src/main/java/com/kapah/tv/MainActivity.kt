package com.kapah.tv

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.SurfaceTexture
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.text.TextUtils
import android.view.Gravity
import android.view.KeyEvent
import android.view.TextureView
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

enum class TvTab {
    ASSISTANT,
    BUS_174,
    TIMERS,
    STUDY,
    AGENDA,
    HARDWARE,
    SETTINGS,
}

data class ConversationTurn(
    val role: String,
    val text: String,
)

class MainActivity : AppCompatActivity(), TextToSpeech.OnInitListener {

    private val scope = CoroutineScope(Dispatchers.Main + Job())
    private val uiHandler = Handler(Looper.getMainLooper())

    private lateinit var rootLayout: LinearLayout
    private lateinit var clockText: TextView
    private lateinit var dateWeatherText: TextView
    private lateinit var cloudBadge: TextView
    private lateinit var timerStripBadge: TextView
    private lateinit var micMuteTopBtn: Button
    private lateinit var tabContentContainer: LinearLayout
    private lateinit var navButtons: MutableMap<TvTab, Button>

    private var orbView: KapahOrbView? = null
    private var voiceStatusText: TextView? = null
    private var activeTimersInlineText: TextView? = null
    private var cameraStatusText: TextView? = null
    private var micRmsText: TextView? = null

    private var currentTab: TvTab = TvTab.ASSISTANT
    private var voiceState: VoiceEngineState = VoiceEngineState.STANDBY_WAKEWORD
    private var voiceStatusMsg: String = "Iniciando asistente de voz continuo..."
    private var lastTranscript: String = ""
    private var lastAssistantReply: String = ""
    private val conversationLog = mutableListOf<ConversationTurn>()

    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var isOfflineMode = false
    private var cachedSync: TvSyncPayload? = null
    private var activeTimers: MutableList<TvTimerModel> = mutableListOf()

    private lateinit var voiceEngine: VoiceAssistantEngine
    private lateinit var cameraController: CameraHardwareController

    private val tickRunnable = object : Runnable {
        override fun run() {
            updateTopTelemetry()
            checkExpiredTimersAndRefreshLabels()
            uiHandler.postDelayed(this, 1000L)
        }
    }

    private val remoteSyncRunnable = object : Runnable {
        override fun run() {
            refreshRemoteData(silent = true)
            uiHandler.postDelayed(this, 60_000L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        ensureInitialCloudDefaults()
        activeTimers = TimerAndReminderManager.loadLocalTimers(this)

        runCatching { tts = TextToSpeech(this, this) }

        voiceEngine = VoiceAssistantEngine(
            context = this,
            scope = scope,
            getServerUrl = { KapahTvPrefs.getServerBaseUrl(this) },
            getWakeWord = {
                KapahTvPrefs.prefs(this).getString(KapahTvPrefs.KEY_WAKE_WORD, "kapah") ?: "kapah"
            },
            onStateChanged = { st, msg ->
                runOnUiThread {
                    voiceState = st
                    voiceStatusMsg = msg
                    orbView?.orbMode = st
                    voiceStatusText?.text = msg
                    updateMicMuteButtonLabel()
                }
            },
            onAudioLevel = { amp ->
                runOnUiThread {
                    orbView?.audioAmplitude = amp
                }
            },
            onCommandRecognized = { cmd ->
                runOnUiThread {
                    submitAiPrompt(cmd)
                }
            },
            onWakeChime = {
                TimerAndReminderManager.playAlertChime()
            },
        )

        cameraController = CameraHardwareController(this) { active, message ->
            runOnUiThread {
                cameraStatusText?.text = message
                cameraStatusText?.setTextColor(
                    Color.parseColor(if (active) "#34D399" else "#FBBF24")
                )
            }
        }
        cameraController.startMonitoringAvailability {
            runOnUiThread {
                if (currentTab == TvTab.HARDWARE) renderCurrentTab()
            }
        }

        buildHudLayout()
        setContentView(rootLayout)

        loadCachedSync()
        renderCurrentTab()
        refreshRemoteData(silent = false)
        requestAudioAndNotificationPermissionsIfNeeded()
    }

    override fun onResume() {
        super.onResume()
        uiHandler.removeCallbacks(tickRunnable)
        uiHandler.post(tickRunnable)
        uiHandler.removeCallbacks(remoteSyncRunnable)
        uiHandler.postDelayed(remoteSyncRunnable, 60_000L)

        val micEnabled = KapahTvPrefs.prefs(this).getBoolean(KapahTvPrefs.KEY_MIC_ENABLED, true)
        voiceEngine.setMuted(!micEnabled)
        voiceEngine.setForeground(true)
    }

    override fun onPause() {
        super.onPause()
        // Privacidad estricta: nunca grabar ni escuchar en segundo plano
        voiceEngine.setForeground(false)
        cameraController.closePreview()
        uiHandler.removeCallbacks(tickRunnable)
        uiHandler.removeCallbacks(remoteSyncRunnable)
    }

    override fun onDestroy() {
        super.onDestroy()
        voiceEngine.setForeground(false)
        cameraController.release()
        runCatching {
            tts?.stop()
            tts?.shutdown()
        }
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            tts?.language = Locale("es", "ES")
            tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {
                    runOnUiThread {
                        voiceState = VoiceEngineState.SPEAKING
                        orbView?.orbMode = VoiceEngineState.SPEAKING
                        voiceStatusText?.text = "KAPAH respondiendo..."
                    }
                }

                override fun onDone(utteranceId: String?) {
                    runOnUiThread {
                        // Reanudar conversación continua tras responder
                        voiceEngine.openFollowUpConversationWindow(15_000L)
                    }
                }

                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) {
                    runOnUiThread {
                        voiceEngine.openFollowUpConversationWindow(10_000L)
                    }
                }
            })
            ttsReady = true
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        val granted = grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
        if (requestCode == REQ_MIC || requestCode == REQ_BOTH) {
            KapahTvPrefs.prefs(this).edit().putBoolean(KapahTvPrefs.KEY_MIC_ENABLED, granted).apply()
            voiceEngine.setMuted(!granted)
            voiceEngine.refreshListeningState()
        }
        renderCurrentTab()
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_BACK && currentTab != TvTab.ASSISTANT) {
            switchTab(TvTab.ASSISTANT)
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    private fun ensureInitialCloudDefaults() {
        val prefs = KapahTvPrefs.prefs(this)
        val currentUrl = prefs.getString(KapahTvPrefs.KEY_SERVER_URL, "") ?: ""
        if (currentUrl.isBlank() || currentUrl == "http://192.168.1.50:3000") {
            prefs.edit().putString(KapahTvPrefs.KEY_SERVER_URL, KapahTvPrefs.DEFAULT_CLOUD_SERVER_URL).apply()
        }
        if (!prefs.contains(KapahTvPrefs.KEY_MIC_ENABLED)) {
            prefs.edit().putBoolean(KapahTvPrefs.KEY_MIC_ENABLED, true).apply()
        }
        if (!prefs.contains(KapahTvPrefs.KEY_CONTINUOUS_VOICE)) {
            prefs.edit().putBoolean(KapahTvPrefs.KEY_CONTINUOUS_VOICE, true).apply()
        }
    }

    private fun requestAudioAndNotificationPermissionsIfNeeded() {
        val needed = mutableListOf<String>()
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            needed.add(Manifest.permission.RECORD_AUDIO)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        if (needed.isNotEmpty()) {
            ActivityCompat.requestPermissions(this, needed.toTypedArray(), REQ_BOTH)
        }
    }

    private fun buildHudLayout() {
        navButtons = mutableMapOf()
        rootLayout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#040812"))
            setPadding(dp(22), dp(14), dp(22), dp(14))
        }

        // Top Bar
        val topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(4), 0, dp(4), dp(12))
        }

        val brandCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        val title = TextView(this).apply {
            text = "KAPAH OS  ·  BRAVIA HUD"
            textSize = 20f
            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            setTextColor(Color.parseColor("#F8FAFC"))
        }
        dateWeatherText = TextView(this).apply {
            text = "Cargando fecha y clima..."
            textSize = 13f
            setTextColor(Color.parseColor("#38BDF8"))
        }
        brandCol.addView(title)
        brandCol.addView(dateWeatherText)

        timerStripBadge = TextView(this).apply {
            text = ""
            textSize = 14f
            typeface = Typeface.MONOSPACE
            setTextColor(Color.parseColor("#22D3EE"))
            setPadding(dp(12), dp(6), dp(12), dp(6))
            visibility = View.GONE
        }

        cloudBadge = TextView(this).apply {
            text = "CLOUD AUTÓNOMO"
            textSize = 11f
            typeface = Typeface.MONOSPACE
            setTextColor(Color.parseColor("#34D399"))
            setPadding(dp(10), dp(4), dp(12), dp(4))
        }

        micMuteTopBtn = createTvButton("MIC ACTIVO") {
            val prefs = KapahTvPrefs.prefs(this)
            val nextEnabled = !prefs.getBoolean(KapahTvPrefs.KEY_MIC_ENABLED, true)
            prefs.edit().putBoolean(KapahTvPrefs.KEY_MIC_ENABLED, nextEnabled).apply()
            if (nextEnabled && ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.RECORD_AUDIO), REQ_MIC)
            } else {
                voiceEngine.setMuted(!nextEnabled)
            }
            updateMicMuteButtonLabel()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(40)).apply {
                rightMargin = dp(14)
            }
        }

        clockText = TextView(this).apply {
            text = "--:--"
            textSize = 28f
            typeface = Typeface.MONOSPACE
            setTextColor(Color.parseColor("#F1F5F9"))
        }

        topBar.addView(brandCol)
        topBar.addView(timerStripBadge)
        topBar.addView(cloudBadge)
        topBar.addView(micMuteTopBtn)
        topBar.addView(clockText)
        rootLayout.addView(topBar)

        // Divider
        rootLayout.addView(View(this).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1))
            setBackgroundColor(Color.parseColor("#162544"))
        })

        // Body: Slim Left Rail + Right Main HUD Area
        val bodyRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            ).apply { topMargin = dp(14) }
        }

        val leftRail = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(dp(186), ViewGroup.LayoutParams.MATCH_PARENT).apply {
                rightMargin = dp(16)
            }
        }

        val navDefs = listOf(
            TvTab.ASSISTANT to "Asistente",
            TvTab.BUS_174 to "Bus 174 · 5255",
            TvTab.TIMERS to "Temporizadores",
            TvTab.STUDY to "Plan Estudio",
            TvTab.AGENDA to "Agenda y Tareas",
            TvTab.HARDWARE to "Cámara y Mic",
            TvTab.SETTINGS to "Ajustes Cloud",
        )
        navDefs.forEach { (tab, label) ->
            val btn = createTvButton(label) { switchTab(tab) }.apply {
                layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    dp(48)
                ).apply { bottomMargin = dp(8) }
                gravity = Gravity.START or Gravity.CENTER_VERTICAL
                setPadding(dp(14), 0, dp(14), 0)
            }
            navButtons[tab] = btn
            leftRail.addView(btn)
        }

        val mainScroll = ScrollView(this).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f)
            isFocusable = false
        }
        tabContentContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }
        mainScroll.addView(tabContentContainer)

        bodyRow.addView(leftRail)
        bodyRow.addView(mainScroll)
        rootLayout.addView(bodyRow)
        updateNavHighlights()
        updateMicMuteButtonLabel()
    }

    private fun switchTab(tab: TvTab) {
        if (currentTab == TvTab.HARDWARE && tab != TvTab.HARDWARE) {
            cameraController.closePreview()
        }
        currentTab = tab
        updateNavHighlights()
        renderCurrentTab()
    }

    private fun updateNavHighlights() {
        navButtons.forEach { (tab, btn) ->
            val active = tab == currentTab
            btn.setTextColor(Color.parseColor(if (active) "#22D3EE" else "#CBD5E1"))
            btn.textSize = if (active) 15f else 14f
        }
    }

    private fun updateMicMuteButtonLabel() {
        val enabled = KapahTvPrefs.prefs(this).getBoolean(KapahTvPrefs.KEY_MIC_ENABLED, true)
        val permOk = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED
        micMuteTopBtn.text = when {
            !permOk -> "ACTIVAR MIC"
            !enabled -> "MIC SILENCIADO"
            voiceState == VoiceEngineState.ACTIVE_CONVERSATION -> "ESCUCHANDO..."
            else -> "MIC CONTINUO"
        }
        micMuteTopBtn.setTextColor(
            Color.parseColor(
                if (!permOk || !enabled) "#F87171" else "#22D3EE"
            )
        )
    }

    private fun updateTopTelemetry() {
        val now = Date()
        clockText.text = SimpleDateFormat("HH:mm:ss", Locale("es", "ES")).format(now)
        val dateStr = SimpleDateFormat("EEEE d MMM", Locale("es", "ES")).format(now)
        val weather = cachedSync?.weatherLine ?: "Clima cargando..."
        dateWeatherText.text = "$dateStr  ·  $weather"

        cloudBadge.text = if (isOfflineMode) "SIN INTERNET · MODO LOCAL" else "CLOUD AUTÓNOMO"
        cloudBadge.setTextColor(Color.parseColor(if (isOfflineMode) "#FBBF24" else "#34D399"))
    }

    private fun checkExpiredTimersAndRefreshLabels() {
        val nowMs = System.currentTimeMillis()
        val expired = TimerAndReminderManager.checkExpiredTimers(this, nowMs)
        if (expired.isNotEmpty()) {
            activeTimers = TimerAndReminderManager.loadLocalTimers(this)
            expired.forEach { t ->
                TimerAndReminderManager.playAlertChime()
                TimerAndReminderManager.postTvNotification(
                    this,
                    "Temporizador finalizado",
                    "${t.label} ha terminado.",
                    t.id.toInt()
                )
                speakSpanish("Aitor, el temporizador ${t.label} ha terminado.")
                val baseUrl = KapahTvPrefs.getServerBaseUrl(this)
                scope.launch {
                    KapahBackendClient.cancelRemoteTimer(baseUrl, t.id)
                }
            }
            if (currentTab == TvTab.TIMERS || currentTab == TvTab.ASSISTANT) {
                renderCurrentTab()
            }
        }

        val running = activeTimers.filter { it.status == "running" && it.targetEpochMs > nowMs }
        if (running.isEmpty()) {
            timerStripBadge.visibility = View.GONE
            activeTimersInlineText?.text = "Sin temporizadores activos."
        } else {
            val first = running.first()
            val remSec = (first.targetEpochMs - nowMs) / 1000L
            val formatted = TimerAndReminderManager.formatCountdown(remSec)
            timerStripBadge.visibility = View.VISIBLE
            timerStripBadge.text = "⏱ ${first.label}: $formatted"
            activeTimersInlineText?.text = running.joinToString("\n") { t ->
                val sec = (t.targetEpochMs - nowMs) / 1000L
                "• ${t.label}: ${TimerAndReminderManager.formatCountdown(sec)}"
            }
        }
    }

    private fun renderCurrentTab() {
        tabContentContainer.removeAllViews()
        orbView = null
        voiceStatusText = null
        activeTimersInlineText = null
        cameraStatusText = null
        micRmsText = null

        when (currentTab) {
            TvTab.ASSISTANT -> renderAssistantHud()
            TvTab.BUS_174 -> renderBus174Hud()
            TvTab.TIMERS -> renderTimersHud()
            TvTab.STUDY -> renderStudyHud()
            TvTab.AGENDA -> renderAgendaHud()
            TvTab.HARDWARE -> renderHardwareHud()
            TvTab.SETTINGS -> renderSettingsHud()
        }
    }

    private fun renderAssistantHud() {
        val sync = cachedSync
        val split = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }

        // Left Column: Orb + Voice Status + Conversation Stream + Composer
        val leftCard = createSectionCard("Asistente Continuo · «${sync?.wakeWord ?: "Kapah"}»").apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1.35f).apply {
                rightMargin = dp(14)
            }
        }

        val orbRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(4), 0, dp(10))
        }
        val orb = KapahOrbView(this).apply {
            layoutParams = LinearLayout.LayoutParams(dp(116), dp(116)).apply { rightMargin = dp(14) }
            orbMode = voiceState
        }
        orbView = orb

        val statusCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        statusCol.addView(makeBodyLabel("Hola, ${sync?.operatorName ?: "Aitor"}", "#F8FAFC", 18f))
        val stLabel = makeBodyLabel(voiceStatusMsg, "#22D3EE", 14f).apply {
            setPadding(0, dp(4), 0, dp(6))
        }
        voiceStatusText = stLabel
        statusCol.addView(stLabel)

        val fallbackMicBtn = createTvButton("Capturar voz directa (respaldo)") {
            voiceEngine.triggerDirectCloudVoiceCapture(4500L)
        }.apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(38))
        }
        statusCol.addView(fallbackMicBtn)

        orbRow.addView(orb)
        orbRow.addView(statusCol)
        leftCard.addView(orbRow)

        // Conversation Stream
        val replyBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#060D1E"))
            setPadding(dp(12), dp(10), dp(12), dp(10))
        }
        if (conversationLog.isEmpty()) {
            replyBox.addView(
                makeMutedLabel("Di «Kapah, ¿cuánto le falta al bus 174?», «Kapah, pon un temporizador de 15 minutos» o escribe abajo.")
            )
        } else {
            conversationLog.takeLast(4).forEach { turn ->
                val prefix = if (turn.role == "user") "Tú: " else "KAPAH: "
                val col = if (turn.role == "user") "#93C5FD" else "#F1F5F9"
                replyBox.addView(makeBodyLabel("$prefix${turn.text}", col, 14f).apply {
                    setPadding(0, dp(2), 0, dp(4))
                })
            }
        }
        leftCard.addView(replyBox)

        // Text Input + Quick Action Commands
        val inputRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(10), 0, dp(8))
        }
        val promptInput = EditText(this).apply {
            hint = "Escribe orden con el mando..."
            setHintTextColor(Color.parseColor("#64748B"))
            setTextColor(Color.parseColor("#F8FAFC"))
            setBackgroundColor(Color.parseColor("#050912"))
            setPadding(dp(12), dp(10), dp(12), dp(10))
            isSingleLine = true
            layoutParams = LinearLayout.LayoutParams(0, dp(44), 1f).apply { rightMargin = dp(8) }
        }
        val sendBtn = createTvButton("Enviar") {
            val txt = promptInput.text.toString().trim()
            if (txt.isNotEmpty()) {
                promptInput.setText("")
                submitAiPrompt(txt)
            }
        }.apply {
            layoutParams = LinearLayout.LayoutParams(dp(110), dp(44))
        }
        inputRow.addView(promptInput)
        inputRow.addView(sendBtn)
        leftCard.addView(inputRow)

        val quickRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        listOf(
            "Bus 174" to "¿Cuánto le falta al bus 174?",
            "Estudio hoy" to "¿Qué me toca estudiar hoy?",
            "Timer 15m" to "Pon un temporizador de 15 minutos",
        ).forEach { (label, cmd) ->
            val qBtn = createTvButton(label) { submitAiPrompt(cmd) }.apply {
                layoutParams = LinearLayout.LayoutParams(0, dp(40), 1f).apply { rightMargin = dp(6) }
            }
            quickRow.addView(qBtn)
        }
        leftCard.addView(quickRow)

        // Right Column: Live Summary (Bus 174, Active Timers, Today Study)
        val rightCard = createSectionCard("Telemetría en Tiempo Real").apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        rightCard.addView(makeBodyLabel("EMT PARADA ${sync?.transit?.stopId ?: "5255"} · LÍNEA ${sync?.transit?.favoriteLines ?: "174"}", "#22D3EE", 13f))
        val deps = sync?.transit?.departures.orEmpty()
        if (deps.isEmpty()) {
            rightCard.addView(makeMutedLabel(sync?.transit?.statusMessage ?: "Sin llegadas disponibles ahora."))
        } else {
            deps.take(2).forEach { d ->
                val eta = if (d.isRealtime && d.estimateMinutes != null) "${d.estimateMinutes} min" else (d.scheduledTime ?: "--")
                rightCard.addView(makeBodyLabel("L${d.line} → ${d.destination}: $eta", "#F8FAFC", 15f))
            }
        }

        rightCard.addView(makeBodyLabel("TEMPORIZADORES", "#93C5FD", 13f).apply {
            setPadding(0, dp(12), 0, dp(4))
        })
        val timersLabel = makeBodyLabel("Sin temporizadores activos.", "#E2E8F0", 14f)
        activeTimersInlineText = timersLabel
        rightCard.addView(timersLabel)

        rightCard.addView(makeBodyLabel("ESTUDIO DE HOY", "#93C5FD", 13f).apply {
            setPadding(0, dp(12), 0, dp(4))
        })
        rightCard.addView(
            makeBodyLabel(
                sync?.studyTodaySummary?.ifBlank { "Sin sesiones pendientes hoy." }
                    ?: "Sin sesiones de estudio cargadas.",
                "#E2E8F0",
                14f
            )
        )

        val refreshBtn = createTvButton("Sincronizar Cloud ahora") { refreshRemoteData(silent = false) }.apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(42)).apply {
                topMargin = dp(12)
            }
        }
        rightCard.addView(refreshBtn)

        split.addView(leftCard)
        split.addView(rightCard)
        tabContentContainer.addView(split)
        checkExpiredTimersAndRefreshLabels()
    }

    private fun renderBus174Hud() {
        val t = cachedSync?.transit
        val card = createSectionCard("EMT Madrid · Parada ${t?.stopId ?: "5255"} · Línea ${t?.favoriteLines ?: "174"}")
        card.addView(makeBodyLabel(t?.statusMessage ?: "Consultando EMT Madrid...", "#22D3EE", 15f))
        if (!t?.lastCheckedAt.isNullOrBlank()) {
            card.addView(makeMutedLabel("Última comprobación: ${t!!.lastCheckedAt}"))
        }

        val deps = t?.departures.orEmpty()
        if (deps.isEmpty()) {
            card.addView(
                makeMutedLabel("Sin datos de llegada en este momento. Asegúrate de tener EMT_CLIENT_ID y EMT_PASS_KEY configurados en el servidor remoto.")
                    .apply { setPadding(0, dp(12), 0, dp(12)) }
            )
        } else {
            deps.forEach { d ->
                val eta = if (d.isRealtime && d.estimateMinutes != null) "${d.estimateMinutes} min" else (d.scheduledTime ?: "--")
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    setBackgroundColor(Color.parseColor("#060D1E"))
                    setPadding(dp(14), dp(12), dp(14), dp(12))
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                        topMargin = dp(8)
                    }
                }
                val left = LinearLayout(this).apply {
                    orientation = LinearLayout.VERTICAL
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                }
                left.addView(makeBodyLabel("Línea ${d.line}  ·  ${d.destination}", "#F8FAFC", 16f))
                val dist = if (d.distanceMeters != null) " · a ${d.distanceMeters} m" else ""
                left.addView(makeMutedLabel("${d.sourceLabel}$dist"))

                val rightEta = TextView(this).apply {
                    text = eta
                    textSize = 22f
                    typeface = Typeface.MONOSPACE
                    setTextColor(Color.parseColor("#22D3EE"))
                }
                row.addView(left)
                row.addView(rightEta)
                card.addView(row)
            }
        }

        val incidents = t?.incidents.orEmpty()
        if (incidents.isNotEmpty()) {
            card.addView(makeBodyLabel("INCIDENCIAS:", "#FBBF24", 14f).apply { setPadding(0, dp(12), 0, dp(4)) })
            incidents.forEach { inc -> card.addView(makeBodyLabel("• $inc", "#FDE68A", 13f)) }
        }

        val btnRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(14), 0, 0)
        }
        btnRow.addView(createTvButton("Actualizar Bus 174") {
            scope.launch {
                val res = KapahBackendClient.fetchTransit(KapahTvPrefs.getServerBaseUrl(this@MainActivity), "5255", "174")
                res.onSuccess { updated ->
                    cachedSync = cachedSync?.copy(transit = updated)
                    renderCurrentTab()
                }
            }
        }.apply { layoutParams = LinearLayout.LayoutParams(0, dp(44), 1f).apply { rightMargin = dp(10) } })

        btnRow.addView(createTvButton("Leer llegada en voz alta") {
            val first = deps.firstOrNull()
            val msg = if (first == null) {
                t?.statusMessage ?: "No hay datos disponibles del bus 174 en parada 5255."
            } else if (first.isRealtime && first.estimateMinutes != null) {
                "Al autobús 174 en la parada 5255 hacia ${first.destination} le faltan ${first.estimateMinutes} minutos."
            } else {
                "Horario programado línea ${first.line}: ${first.scheduledTime}."
            }
            speakSpanish(msg)
        }.apply { layoutParams = LinearLayout.LayoutParams(0, dp(44), 1f) })
        card.addView(btnRow)
        tabContentContainer.addView(card)
    }

    private fun renderTimersHud() {
        val card = createSectionCard("Temporizadores Persistentes (Voz y Mando)")
        val timersLabel = makeBodyLabel("Comprobando temporizadores...", "#22D3EE", 16f).apply {
            setPadding(0, dp(6), 0, dp(12))
        }
        activeTimersInlineText = timersLabel
        card.addView(timersLabel)

        val quickRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        listOf(
            "5 min" to 300,
            "15 min" to 900,
            "25 min (Estudio)" to 1500,
        ).forEach { (label, secs) ->
            quickRow.addView(createTvButton("Iniciar $label") {
                startNewTimer(label, secs)
            }.apply {
                layoutParams = LinearLayout.LayoutParams(0, dp(46), 1f).apply { rightMargin = dp(8) }
            })
        }
        card.addView(quickRow)

        val nowMs = System.currentTimeMillis()
        activeTimers.filter { it.status == "running" && it.targetEpochMs > nowMs }.forEach { t ->
            val cancelBtn = createTvButton("Cancelar «${t.label}»") {
                activeTimers.removeAll { it.id == t.id }
                TimerAndReminderManager.saveLocalTimers(this, activeTimers)
                val base = KapahTvPrefs.getServerBaseUrl(this)
                scope.launch { KapahBackendClient.cancelRemoteTimer(base, t.id) }
                renderCurrentTab()
            }.apply {
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(42)).apply {
                    topMargin = dp(8)
                }
            }
            card.addView(cancelBtn)
        }

        tabContentContainer.addView(card)
        checkExpiredTimersAndRefreshLabels()
    }

    private fun startNewTimer(label: String, seconds: Int) {
        val localId = System.currentTimeMillis()
        val newTimer = TvTimerModel(
            id = localId,
            label = label,
            durationSeconds = seconds,
            targetEpochMs = System.currentTimeMillis() + seconds * 1000L,
            status = "running",
        )
        activeTimers.add(newTimer)
        TimerAndReminderManager.saveLocalTimers(this, activeTimers)
        val base = KapahTvPrefs.getServerBaseUrl(this)
        scope.launch {
            val res = KapahBackendClient.createRemoteTimer(base, label, seconds)
            res.onSuccess { synced ->
                activeTimers.removeAll { it.id == localId }
                activeTimers.add(synced)
                TimerAndReminderManager.saveLocalTimers(this@MainActivity, activeTimers)
            }
        }
        speakSpanish("Temporizador de $label iniciado.")
        renderCurrentTab()
    }

    private fun renderStudyHud() {
        val sync = cachedSync
        val card = createSectionCard("Planificador Inteligente de Estudio")
        card.addView(makeBodyLabel(sync?.studyTodaySummary ?: "Sincroniza con tu Centro Web para ver exámenes.", "#22D3EE", 15f))

        val exams = sync?.studyExams.orEmpty()
        if (exams.isNotEmpty()) {
            card.addView(makeBodyLabel("EXÁMENES ACTIVOS", "#93C5FD", 13f).apply { setPadding(0, dp(12), 0, dp(4)) })
            exams.forEach { ex ->
                card.addView(makeBodyLabel("• ${ex.subject} (${ex.examDate}) · ${ex.totalRecommendedHours}h · Dif: ${ex.difficulty}", "#F8FAFC", 14f))
                card.addView(makeMutedLabel(ex.explanation))
            }
        }

        val sessions = sync?.studySessions.orEmpty().filter { it.status == "pending" }
        card.addView(makeBodyLabel("PRÓXIMAS SESIONES (${sessions.size})", "#93C5FD", 13f).apply { setPadding(0, dp(12), 0, dp(6)) })
        if (sessions.isEmpty()) {
            card.addView(makeMutedLabel("No hay sesiones de estudio pendientes. Añade exámenes desde el panel web en tu Mac."))
        } else {
            sessions.take(5).forEach { s ->
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setBackgroundColor(Color.parseColor("#060D1E"))
                    setPadding(dp(12), dp(8), dp(12), dp(8))
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                        bottomMargin = dp(6)
                    }
                }
                val info = makeBodyLabel("${s.sessionDate} · ${s.subject}: ${s.topic} (${s.durationMinutes} min)", "#E2E8F0", 14f).apply {
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                }
                val doneBtn = createTvButton("Hecho") {
                    scope.launch {
                        KapahBackendClient.toggleStudySessionCompleted(KapahTvPrefs.getServerBaseUrl(this@MainActivity), s.id, true)
                        refreshRemoteData(silent = false)
                    }
                }.apply { layoutParams = LinearLayout.LayoutParams(dp(100), dp(38)) }
                row.addView(info)
                row.addView(doneBtn)
                card.addView(row)
            }
        }

        val todayStr = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
        val unavailBtn = createTvButton("Hoy no puedo estudiar (Reajustar plan)") {
            scope.launch {
                KapahBackendClient.markStudyDayUnavailable(KapahTvPrefs.getServerBaseUrl(this@MainActivity), todayStr)
                refreshRemoteData(silent = false)
            }
        }.apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(44)).apply { topMargin = dp(10) }
        }
        card.addView(unavailBtn)
        tabContentContainer.addView(card)
    }

    private fun renderAgendaHud() {
        val sync = cachedSync
        val card = createSectionCard("Recordatorios, Tareas y Agenda")
        card.addView(makeBodyLabel("RECORDATORIOS", "#93C5FD", 13f))
        val rems = sync?.reminders.orEmpty().filter { !it.isDone }
        if (rems.isEmpty()) {
            card.addView(makeMutedLabel("Sin recordatorios pendientes."))
        } else {
            rems.take(6).forEach { r ->
                val whenStr = r.triggerTime?.replace("T", " ")?.take(16) ?: r.triggerType
                card.addView(makeBodyLabel("• ${r.title} ($whenStr)", "#F8FAFC", 14f))
            }
        }

        card.addView(makeBodyLabel("TAREAS PENDIENTES", "#93C5FD", 13f).apply { setPadding(0, dp(12), 0, dp(4)) })
        val tasks = sync?.tasks.orEmpty()
        if (tasks.isEmpty()) card.addView(makeMutedLabel("Sin tareas pendientes."))
        else tasks.take(5).forEach { t -> card.addView(makeBodyLabel("• $t", "#E2E8F0", 14f)) }

        card.addView(makeBodyLabel("CALENDARIO", "#93C5FD", 13f).apply { setPadding(0, dp(12), 0, dp(4)) })
        val events = sync?.events.orEmpty()
        if (events.isEmpty()) card.addView(makeMutedLabel("Sin eventos hoy."))
        else events.take(4).forEach { ev -> card.addView(makeBodyLabel("• $ev", "#CBD5E1", 14f)) }

        tabContentContainer.addView(card)
    }

    private fun renderHardwareHud() {
        val prefs = KapahTvPrefs.prefs(this)
        val report = HardwareProbe.inspect(this)
        val card = createSectionCard("Diagnóstico Real de Cámara USB y Micrófono (KD-32W800)")

        card.addView(makeBodyLabel("CÁMARA: ${report.cameraSummary}", if (report.cameraIds.isNotEmpty()) "#34D399" else "#FBBF24", 14f))
        card.addView(makeBodyLabel("MICRÓFONO: ${report.micSummary}", if (report.audioInputNames.isNotEmpty()) "#34D399" else "#FBBF24", 14f).apply {
            setPadding(0, dp(6), 0, dp(10))
        })

        val camStatus = makeBodyLabel("Vista previa en espera.", "#94A3B8", 13f)
        cameraStatusText = camStatus
        val rmsLabel = makeBodyLabel("Nivel de entrada real (PCM): sin probar", "#22D3EE", 13f)
        micRmsText = rmsLabel
        card.addView(camStatus)
        card.addView(rmsLabel)

        val btnRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(10), 0, dp(10))
        }
        btnRow.addView(createTvButton("Permisos Android") {
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.RECORD_AUDIO, Manifest.permission.CAMERA), REQ_BOTH)
        }.apply { layoutParams = LinearLayout.LayoutParams(0, dp(44), 1f).apply { rightMargin = dp(8) } })

        btnRow.addView(createTvButton("Probar Micrófono Real") {
            scope.launch {
                rmsLabel.text = "Midiendo señal AudioRecord..."
                val res = voiceEngine.measureRealMicrophoneRms()
                res.onSuccess { level ->
                    val pct = (level * 100).toInt()
                    rmsLabel.text = if (pct > 3) "Micrófono recibiendo señal real ($pct%)" else "Micrófono activo pero en silencio ($pct%). Habla o verifica el mando/USB."
                }.onFailure { err ->
                    rmsLabel.text = "Error AudioRecord: ${err.message}"
                }
            }
        }.apply { layoutParams = LinearLayout.LayoutParams(0, dp(44), 1f).apply { rightMargin = dp(8) } })

        val camBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(8), 0, 0)
        }

        val textureView = TextureView(this).apply {
            layoutParams = LinearLayout.LayoutParams(dp(420), dp(236))
            surfaceTextureListener = object : TextureView.SurfaceTextureListener {
                override fun onSurfaceTextureAvailable(surface: SurfaceTexture, width: Int, height: Int) {
                    if (prefs.getBoolean(KapahTvPrefs.KEY_CAMERA_ENABLED, true) &&
                        report.hasCameraPermission &&
                        report.cameraIds.isNotEmpty()
                    ) {
                        cameraController.openPreview(this@apply)
                    }
                }
                override fun onSurfaceTextureSizeChanged(s: SurfaceTexture, w: Int, h: Int) {}
                override fun onSurfaceTextureDestroyed(s: SurfaceTexture): Boolean {
                    cameraController.closePreview()
                    return true
                }
                override fun onSurfaceTextureUpdated(s: SurfaceTexture) {}
            }
        }

        btnRow.addView(createTvButton("Abrir / Probar Cámara") {
            prefs.edit().putBoolean(KapahTvPrefs.KEY_CAMERA_ENABLED, true).apply()
            if (!report.hasCameraPermission) {
                ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.CAMERA), REQ_CAMERA)
            } else {
                cameraController.openPreview(textureView)
            }
        }.apply { layoutParams = LinearLayout.LayoutParams(0, dp(44), 1f) })

        card.addView(btnRow)
        if (report.cameraIds.isNotEmpty()) {
            camBox.addView(textureView)
            card.addView(camBox)
        } else {
            card.addView(
                makeMutedLabel("Nota técnica: La Sony Bravia KD-32W800 no trae cámara integrada. Conecta una webcam USB UVC estándar para ver la imagen real aquí (nunca se simula vídeo).")
            )
        }
        tabContentContainer.addView(card)
    }

    private fun renderSettingsHud() {
        val prefs = KapahTvPrefs.prefs(this)
        val sync = cachedSync
        val card = createSectionCard("Conexión Cloud Autónoma (Sin MacBook), IA y Horario TV")

        card.addView(makeMutedLabel("URL del backend remoto KAPAH OS (funciona con el MacBook apagado):"))
        val urlInput = EditText(this).apply {
            setText(KapahTvPrefs.getServerBaseUrl(this@MainActivity))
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
        val contVoiceBox = CheckBox(this).apply {
            text = "Escucha continua en primer plano («KAPAH»)"
            isChecked = prefs.getBoolean(KapahTvPrefs.KEY_MIC_ENABLED, true)
            setTextColor(Color.parseColor("#F1F5F9"))
        }
        val bootBox = CheckBox(this).apply {
            text = "Arrancar automáticamente al encender en frío (BootReceiver)"
            isChecked = prefs.getBoolean(KapahTvPrefs.KEY_AUTO_START_BOOT, true)
            setTextColor(Color.parseColor("#F1F5F9"))
        }
        card.addView(briefBox)
        card.addView(contVoiceBox)
        card.addView(bootBox)

        card.addView(
            makeBodyLabel(
                "Horario automático TV sincronizado: Lunes a Viernes ON ${sync?.braviaOnTime ?: "07:15"} / OFF ${sync?.braviaOffTime ?: "08:00"} (omite sábados y domingos).",
                "#22D3EE",
                14f
            ).apply { setPadding(0, dp(10), 0, dp(6)) }
        )
        card.addView(
            makeMutedLabel("Requisito KD-32W800: para encender desde reposo a las 07:15 sin estar desconectada de la corriente, activa Inicio Remoto / Wake-on-LAN en Ajustes > Red de Sony, o utiliza el temporizador interno del televisor / HDMI-CEC.")
        )

        val btnRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(12), 0, 0)
        }
        btnRow.addView(createTvButton("Guardar y Sincronizar") {
            val clean = KapahTvPrefs.normalizeServerBaseUrl(urlInput.text.toString())
            KapahTvPrefs.setServerBaseUrl(this, clean)
            prefs.edit()
                .putBoolean(KapahTvPrefs.KEY_BRIEF_TV_REPLIES, briefBox.isChecked)
                .putBoolean(KapahTvPrefs.KEY_MIC_ENABLED, contVoiceBox.isChecked)
                .putBoolean(KapahTvPrefs.KEY_AUTO_START_BOOT, bootBox.isChecked)
                .apply()
            voiceEngine.setMuted(!contVoiceBox.isChecked)
            refreshRemoteData(silent = false)
            switchTab(TvTab.ASSISTANT)
        }.apply { layoutParams = LinearLayout.LayoutParams(0, dp(46), 1f).apply { rightMargin = dp(8) } })

        btnRow.addView(createTvButton("Accesibilidad Mando RMF") {
            runCatching { startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }
        }.apply { layoutParams = LinearLayout.LayoutParams(0, dp(46), 1f) })

        card.addView(btnRow)
        tabContentContainer.addView(card)
    }

    private fun finishLocalVoiceReply(replyText: String) {
        lastAssistantReply = replyText
        conversationLog.add(ConversationTurn("assistant", replyText))
        voiceEngine.setBusyProcessing(false)
        if (currentTab == TvTab.ASSISTANT) renderCurrentTab()
        speakSpanish(replyText)
    }

    private fun submitAiPrompt(prompt: String) {
        val prefs = KapahTvPrefs.prefs(this)
        val serverUrl = KapahTvPrefs.getServerBaseUrl(this)
        val briefMode = prefs.getBoolean(KapahTvPrefs.KEY_BRIEF_TV_REPLIES, true)
        lastTranscript = prompt
        conversationLog.add(ConversationTurn("user", prompt))
        voiceEngine.setBusyProcessing(true)
        voiceState = VoiceEngineState.THINKING
        voiceStatusMsg = "Procesando orden..."
        orbView?.orbMode = VoiceEngineState.THINKING
        voiceStatusText?.text = voiceStatusMsg
        if (currentTab == TvTab.ASSISTANT) renderCurrentTab()

        when (val localIntent = LocalVoiceRouter.match(prompt)) {
            is LocalIntentResult.CreateTimer -> {
                val targetMs = System.currentTimeMillis() + localIntent.durationSeconds * 1000L
                val localTimer = TvTimerModel(
                    id = System.currentTimeMillis(),
                    label = localIntent.label,
                    durationSeconds = localIntent.durationSeconds,
                    targetEpochMs = targetMs,
                    status = "running",
                )
                activeTimers.add(localTimer)
                TimerAndReminderManager.saveLocalTimers(this, activeTimers)
                updateTopTelemetry()
                scope.launch {
                    KapahBackendClient.createRemoteTimer(serverUrl, localIntent.label, localIntent.durationSeconds)
                    refreshRemoteData(silent = true)
                    val mins = localIntent.durationSeconds / 60
                    val secs = localIntent.durationSeconds % 60
                    val spanText = if (mins > 0) "$mins minutos" else "$secs segundos"
                    finishLocalVoiceReply("Temporizador ${localIntent.label} iniciado durante $spanText.")
                }
                return
            }

            LocalIntentResult.CheckBus174 -> {
                scope.launch {
                    val res = KapahBackendClient.fetchTransit(serverUrl, "5255", "174")
                    val transitModel = res.getOrNull() ?: cachedSync?.transit
                    val reply = if (transitModel != null && transitModel.departures.isNotEmpty()) {
                        val next = transitModel.departures.first()
                        val eta = next.estimateMinutes?.let {
                            if (it <= 0) "llegando ahora mismo" else "en $it minutos"
                        } ?: "a las ${next.scheduledTime ?: "hora programada"}"
                        "El autobús ${next.line} en parada ${transitModel.stopId} pasa $eta (${next.sourceLabel})."
                    } else {
                        transitModel?.statusMessage
                            ?: "No hay datos de llegada disponibles para el bus 174 en este momento."
                    }
                    finishLocalVoiceReply(reply)
                }
                return
            }

            LocalIntentResult.CheckClock -> {
                val nowStr = SimpleDateFormat("HH:mm", Locale("es", "ES")).format(Date())
                finishLocalVoiceReply("Son las $nowStr.")
                return
            }

            LocalIntentResult.CheckStudyToday -> {
                val summary = cachedSync?.studyTodaySummary?.takeIf { it.isNotBlank() }
                    ?: "No hay sesiones de estudio registradas para hoy."
                finishLocalVoiceReply(summary)
                return
            }

            LocalIntentResult.CheckReminders -> {
                val pending = cachedSync?.reminders.orEmpty().filter { !it.isDone }
                val reply = if (pending.isEmpty()) {
                    "No tienes recordatorios pendientes."
                } else {
                    "Tienes ${pending.size} recordatorios: ${pending.take(3).joinToString(", ") { it.title }}."
                }
                finishLocalVoiceReply(reply)
                return
            }

            LocalIntentResult.Unmatched -> {
                voiceStatusMsg = "Consultando KAPAH Brain (IA gratuita)..."
                voiceStatusText?.text = voiceStatusMsg
            }
        }

        scope.launch {
            val res = KapahBackendClient.sendBrainPrompt(serverUrl, prompt, briefMode)
            res.onSuccess { replyObj ->
                lastAssistantReply = replyObj.reply
                val shownTurn = if (!replyObj.failoverNote.isNullOrBlank()) {
                    "${replyObj.reply}\n[${replyObj.failoverNote}]"
                } else {
                    replyObj.reply
                }
                conversationLog.add(ConversationTurn("assistant", shownTurn))
                refreshRemoteData(silent = true)
                if (currentTab == TvTab.ASSISTANT) renderCurrentTab()
                speakSpanish(replyObj.reply)
            }.onFailure { err ->
                val msg = "IA gratuita no disponible temporalmente: ${err.message ?: "sin conexión"}."
                lastAssistantReply = msg
                conversationLog.add(ConversationTurn("assistant", msg))
                voiceEngine.setBusyProcessing(false)
                if (currentTab == TvTab.ASSISTANT) renderCurrentTab()
            }
        }
    }

    private fun speakSpanish(text: String) {
        if (!ttsReady || text.isBlank()) {
            voiceEngine.openFollowUpConversationWindow(12_000L)
            return
        }
        voiceState = VoiceEngineState.SPEAKING
        orbView?.orbMode = VoiceEngineState.SPEAKING
        voiceStatusText?.text = "KAPAH respondiendo..."
        tts?.speak(text.take(450), TextToSpeech.QUEUE_FLUSH, null, "kapah_tv_tts")
        // Backup safety resume if TTS engine doesn't fire UtteranceProgressListener
        uiHandler.postDelayed({
            if (voiceState == VoiceEngineState.SPEAKING) {
                voiceEngine.openFollowUpConversationWindow(15_000L)
            }
        }, 7000L)
    }

    private fun refreshRemoteData(silent: Boolean) {
        val baseUrl = KapahTvPrefs.getServerBaseUrl(this)
        scope.launch {
            val res = KapahBackendClient.fetchSync(baseUrl)
            res.onSuccess { sync ->
                isOfflineMode = false
                cachedSync = sync
                activeTimers = TimerAndReminderManager.mergeRemoteTimers(this@MainActivity, sync.timers).toMutableList()
                KapahTvPrefs.prefs(this@MainActivity).edit()
                    .putString(KapahTvPrefs.KEY_CACHED_SYNC_JSON, sync.rawJson)
                    .putString(KapahTvPrefs.KEY_WAKE_WORD, sync.wakeWord)
                    .apply()
                updateTopTelemetry()
                if (!silent || currentTab == TvTab.ASSISTANT || currentTab == TvTab.BUS_174 || currentTab == TvTab.STUDY) {
                    renderCurrentTab()
                }
            }.onFailure {
                isOfflineMode = true
                val fallbackWeather = KapahBackendClient.fetchOpenMeteoFallback()
                cachedSync = cachedSync?.copy(weatherLine = fallbackWeather)
                updateTopTelemetry()
                if (!silent) renderCurrentTab()
            }
        }
    }

    private fun loadCachedSync() {
        val raw = KapahTvPrefs.prefs(this).getString(KapahTvPrefs.KEY_CACHED_SYNC_JSON, "") ?: ""
        if (raw.isNotBlank()) {
            runCatching { cachedSync = KapahBackendClient.parseSyncJson(raw) }
        }
    }

    private fun createSectionCard(titleText: String): LinearLayout =
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundResource(R.drawable.bg_tv_card)
            setPadding(dp(18), dp(14), dp(18), dp(16))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(12) }
            addView(TextView(this@MainActivity).apply {
                text = titleText
                textSize = 17f
                typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
                setTextColor(Color.parseColor("#E0F2FE"))
                setPadding(0, 0, 0, dp(10))
            })
        }

    private fun createTvButton(label: String, onClick: () -> Unit): Button =
        Button(this).apply {
            text = label
            isAllCaps = false
            textSize = 13f
            isFocusable = true
            isFocusableInTouchMode = false
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            setTextColor(Color.parseColor("#F1F5F9"))
            setBackgroundResource(R.drawable.bg_tv_focus_btn)
            setPadding(dp(12), dp(8), dp(12), dp(8))
            setOnClickListener { onClick() }
        }

    private fun makeBodyLabel(text: String, hexColor: String, sizeSp: Float): TextView =
        TextView(this).apply {
            this.text = text
            textSize = sizeSp
            setTextColor(Color.parseColor(hexColor))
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
