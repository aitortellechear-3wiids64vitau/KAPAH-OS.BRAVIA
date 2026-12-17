package com.kapah.infocrt

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.KeyEvent
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

data class CrtPalette(
    val name: String,
    val primaryHex: String,
    val dimHex: String,
    val bgHex: String,
)

object CrtThemeHelper {
    val GREEN = CrtPalette("VERDE FÓSFORO", "#39FF14", "#1F8A0D", "#030804")
    val AMBER = CrtPalette("ÁMBAR CLÁSICO", "#FFB000", "#996500", "#090601")

    fun byKey(key: String?): CrtPalette = if (key == "amber") AMBER else GREEN
}

class CrtMainActivity : AppCompatActivity() {

    private enum class ScreenMode { MONITOR, EDITOR, SETTINGS }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val uiHandler = Handler(Looper.getMainLooper())
    private lateinit var db: CrtLocalDb

    private var mode = ScreenMode.MONITOR
    private var weatherLine = "Consultando meteorología..."
    private var connectionStatusLine = "MODO LOCAL SIN CONEXIÓN"

    private lateinit var rootFrame: FrameLayout
    private lateinit var mainLayout: LinearLayout
    private lateinit var crtOverlay: CrtOverlayView
    private lateinit var clockView: TextView
    private lateinit var dateView: TextView
    private lateinit var connView: TextView
    private lateinit var weatherView: TextView
    private lateinit var bodyContainer: LinearLayout

    private val secondTicker = object : Runnable {
        override fun run() {
            updateHeaderTelemetry()
            crtOverlay.advanceFrame()
            uiHandler.postDelayed(this, 1000L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        db = CrtLocalDb(this)

        buildCrtShell()
        renderScreen()
        refreshWeatherAndSync()

        uiHandler.post(secondTicker)
    }

    private fun prefs() = getSharedPreferences("kapah_crt_prefs", Context.MODE_PRIVATE)

    private fun activePalette(): CrtPalette =
        CrtThemeHelper.byKey(prefs().getString("crt_color", "green"))

    private fun buildCrtShell() {
        val pal = activePalette()
        rootFrame = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor(pal.bgHex))
        }

        mainLayout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(24), dp(18), dp(24), dp(18))
        }

        // Top CRT Telemetry Strip: Brand, Connection State, Live Clock & Date
        val topRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, 0, 0, dp(10))
        }

        val leftCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        val title = TextView(this).apply {
            text = "KAPAH INFO CRT // TERMINAL AMBIENTAL"
            textSize = 20f
            typeface = Typeface.MONOSPACE
            setTextColor(Color.parseColor(pal.primaryHex))
        }
        dateView = TextView(this).apply {
            textSize = 15f
            typeface = Typeface.MONOSPACE
            setTextColor(Color.parseColor(pal.primaryHex))
        }
        weatherView = TextView(this).apply {
            textSize = 15f
            typeface = Typeface.MONOSPACE
            setTextColor(Color.parseColor(pal.primaryHex))
        }
        leftCol.addView(title)
        leftCol.addView(dateView)
        leftCol.addView(weatherView)

        val rightCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.END
        }
        clockView = TextView(this).apply {
            textSize = 36f
            typeface = Typeface.MONOSPACE
            setTextColor(Color.parseColor(pal.primaryHex))
            gravity = Gravity.END
        }
        connView = TextView(this).apply {
            textSize = 13f
            typeface = Typeface.MONOSPACE
            setTextColor(Color.parseColor(pal.dimHex))
            gravity = Gravity.END
        }
        rightCol.addView(clockView)
        rightCol.addView(connView)

        topRow.addView(leftCol)
        topRow.addView(rightCol)
        mainLayout.addView(topRow)

        // D-pad Navigation Controls
        val navRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, 0, 0, dp(12))
        }
        listOf(
            ScreenMode.MONITOR to "[1] MONITOR CRT",
            ScreenMode.EDITOR to "[2] EDITAR TAREAS Y OBJETIVOS",
            ScreenMode.SETTINGS to "[3] AJUSTES CRT Y SYNC",
        ).forEachIndexed { idx, (targetMode, label) ->
            val b = createCrtButton(label) {
                mode = targetMode
                renderScreen()
            }.apply {
                layoutParams = LinearLayout.LayoutParams(0, dp(44), 1f).apply {
                    if (idx < 2) rightMargin = dp(8)
                }
            }
            navRow.addView(b)
        }
        mainLayout.addView(navRow)

        bodyContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        val scroll = ScrollView(this).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
            addView(bodyContainer)
        }
        mainLayout.addView(scroll)

        crtOverlay = CrtOverlayView(this).apply {
            isClickable = false
            isFocusable = false
            reducedEffects = prefs().getBoolean("reduced_effects", false)
            flickerEnabled = prefs().getBoolean("flicker_enabled", true)
            phosphorColorHex = pal.primaryHex
        }

        rootFrame.addView(mainLayout)
        rootFrame.addView(
            crtOverlay,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        setContentView(rootFrame)
        updateHeaderTelemetry()
    }

    private fun updateHeaderTelemetry() {
        val now = Date()
        clockView.text = SimpleDateFormat("HH:mm:ss", Locale("es", "ES")).format(now)
        dateView.text = SimpleDateFormat("EEEE dd/MM/yyyy", Locale("es", "ES"))
            .format(now)
            .uppercase(Locale("es", "ES"))
        weatherView.text = "METEO: $weatherLine"
        connView.text = connectionStatusLine
    }

    private fun hasNetwork(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
        val net = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(net) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private fun refreshWeatherAndSync() {
        scope.launch {
            if (!hasNetwork()) {
                connectionStatusLine = "ESTADO: SIN CONEXIÓN (MODO OFFLINE ACTIVO)"
                weatherLine = "Sin red · Mostrando datos locales"
                updateHeaderTelemetry()
                return@launch
            }

            val syncUrl = prefs().getString("kapah_server_url", "")?.trim()?.trimEnd('/') ?: ""
            if (syncUrl.isNotEmpty()) {
                val synced = withContext(Dispatchers.IO) { fetchKapahSync(syncUrl) }
                if (synced) {
                    connectionStatusLine = "ESTADO: CONECTADO A KAPAH + RED"
                    if (mode == ScreenMode.MONITOR) renderScreen()
                    updateHeaderTelemetry()
                    return@launch
                }
            }

            val directWeather = withContext(Dispatchers.IO) { fetchOpenMeteoWeather() }
            weatherLine = directWeather
            connectionStatusLine = "ESTADO: ONLINE (OPEN-METEO · SIN SERVIDOR MAC)"
            updateHeaderTelemetry()
        }
    }

    private fun fetchKapahSync(baseUrl: String): Boolean {
        return try {
            val raw = httpGet("$baseUrl/api/crt/sync", 4500)
            val json = JSONObject(raw)
            val w = json.optJSONObject("weather")
            weatherLine = if (w != null && w.optBoolean("online", false)) {
                "${w.optString("city")}: ${w.optDouble("temperatureC")}°C · ${w.optString("conditionLabel")}"
            } else {
                w?.optString("conditionLabel", "Sin datos meteo") ?: "Sin datos meteo"
            }

            fun extractList(arrName: String, timeField: String? = null): List<Pair<String, String>> {
                val arr = json.optJSONArray(arrName) ?: return emptyList()
                val list = mutableListOf<Pair<String, String>>()
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    if (o.optString("status") == "completed" || o.optInt("is_done") == 1) continue
                    val title = o.optString("title", o.optString("action", ""))
                    val meta = if (timeField != null) o.optString(timeField).takeLast(8).take(5) else o.optString("priority", "")
                    if (title.isNotBlank()) list.add(title to meta)
                }
                return list
            }

            db.replaceSyncedItems("task", extractList("tasks"))
            db.replaceSyncedItems("goal", extractList("goals"))
            db.replaceSyncedItems("event", extractList("calendarEvents", "start_time"))
            db.replaceSyncedItems("reminder", extractList("reminders"))
            db.replaceSyncedItems("activity", extractList("activities"))
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun fetchOpenMeteoWeather(): String {
        return try {
            val raw = httpGet(
                "https://api.open-meteo.com/v1/forecast?latitude=40.4168&longitude=-3.7038&current=temperature_2m,wind_speed_10m&timezone=auto",
                4500
            )
            val cur = JSONObject(raw).getJSONObject("current")
            "Madrid ${cur.getDouble("temperature_2m")}°C · Viento ${cur.getDouble("wind_speed_10m")} km/h"
        } catch (_: Exception) {
            "Clima no disponible sin conexión"
        }
    }

    private fun httpGet(urlStr: String, timeoutMs: Int): String {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            connectTimeout = timeoutMs
            readTimeout = timeoutMs
        }
        return try {
            BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
        } finally {
            conn.disconnect()
        }
    }

    private fun renderScreen() {
        bodyContainer.removeAllViews()
        when (mode) {
            ScreenMode.MONITOR -> renderMonitorScreen()
            ScreenMode.EDITOR -> renderEditorScreen()
            ScreenMode.SETTINGS -> renderSettingsScreen()
        }
    }

    private fun renderMonitorScreen() {
        val row1 = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        row1.addView(buildBlock("TAREAS PENDIENTES", db.listByKind("task"), 1f, dp(10)))
        row1.addView(buildBlock("OBJETIVOS DEL DÍA", db.listByKind("goal"), 1f, 0))
        bodyContainer.addView(row1)

        val row2 = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(12), 0, 0)
        }
        row2.addView(buildBlock("PRÓXIMOS EVENTOS", db.listByKind("event"), 1f, dp(10)))
        row2.addView(buildBlock("RECORDATORIOS", db.listByKind("reminder"), 1f, 0))
        bodyContainer.addView(row2)

        val row3 = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(12), 0, 0)
        }
        row3.addView(buildBlock("PRÓXIMAS ACTIVIDADES", db.listByKind("activity"), 1f, dp(10)))
        row3.addView(buildBlock("MENSAJES INFORMATIVOS", db.listByKind("info"), 1f, 0))
        bodyContainer.addView(row3)
    }

    private fun buildBlock(title: String, items: List<CrtItem>, weight: Float, rightMarginPx: Int): LinearLayout {
        val pal = activePalette()
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#061008"))
            setPadding(dp(14), dp(12), dp(14), dp(12))
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, weight).apply {
                rightMargin = rightMarginPx
            }
        }
        box.addView(
            TextView(this).apply {
                text = "=== $title ==="
                textSize = 15f
                typeface = Typeface.MONOSPACE
                setTextColor(Color.parseColor(pal.primaryHex))
                setPadding(0, 0, 0, dp(6))
            }
        )
        if (items.isEmpty()) {
            box.addView(makeCrtLine("[ VACÍO ]", pal.dimHex))
        } else {
            items.take(4).forEach { item ->
                val mark = if (item.done) "[X]" else "[ ]"
                val metaText = if (item.meta.isNotBlank()) " (${item.meta})" else ""
                box.addView(makeCrtLine("$mark ${item.title}$metaText", pal.primaryHex))
            }
        }
        return box
    }

    private fun renderEditorScreen() {
        val pal = activePalette()
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(12), dp(12), dp(12))
        }
        box.addView(makeCrtLine("EDITOR LOCAL OFFLINE (PERSISTENTE EN SQLITE)", pal.primaryHex))

        val input = EditText(this).apply {
            hint = "Escribe nueva tarea u objetivo..."
            setHintTextColor(Color.parseColor(pal.dimHex))
            setTextColor(Color.parseColor(pal.primaryHex))
            typeface = Typeface.MONOSPACE
            setBackgroundColor(Color.parseColor(pal.bgHex))
            setPadding(dp(10), dp(10), dp(10), dp(10))
        }
        box.addView(input)

        val addRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(8), 0, dp(14))
        }
        addRow.addView(
            createCrtButton("+ AÑADIR TAREA") {
                val txt = input.text.toString().trim()
                if (txt.isNotEmpty()) {
                    db.addItem("task", txt, "Local")
                    input.setText("")
                    renderScreen()
                }
            }.apply { layoutParams = LinearLayout.LayoutParams(0, dp(44), 1f).apply { rightMargin = dp(8) } }
        )
        addRow.addView(
            createCrtButton("+ AÑADIR OBJETIVO") {
                val txt = input.text.toString().trim()
                if (txt.isNotEmpty()) {
                    db.addItem("goal", txt, "Objetivo hoy")
                    input.setText("")
                    renderScreen()
                }
            }.apply { layoutParams = LinearLayout.LayoutParams(0, dp(44), 1f).apply { rightMargin = dp(8) } }
        )
        addRow.addView(
            createCrtButton("+ AÑADIR MENSAJE INFO") {
                val txt = input.text.toString().trim()
                if (txt.isNotEmpty()) {
                    db.addItem("info", txt, "Aviso")
                    input.setText("")
                    renderScreen()
                }
            }.apply { layoutParams = LinearLayout.LayoutParams(0, dp(44), 1f) }
        )
        box.addView(addRow)

        val allEditable = db.listByKind("task") + db.listByKind("goal") + db.listByKind("info")
        allEditable.forEach { item ->
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(0, dp(4), 0, dp(4))
            }
            val label = makeCrtLine("[${item.kind.uppercase()}] ${if (item.done) "(HECHO) " else ""}${item.title}", pal.primaryHex).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            }
            val toggleBtn = createCrtButton(if (item.done) "REABRIR" else "OK") {
                db.toggleDone(item.id, item.done)
                renderScreen()
            }.apply { layoutParams = LinearLayout.LayoutParams(dp(96), dp(40)).apply { rightMargin = dp(6) } }
            val delBtn = createCrtButton("BORRAR") {
                db.deleteItem(item.id)
                renderScreen()
            }.apply { layoutParams = LinearLayout.LayoutParams(dp(96), dp(40)) }
            row.addView(label)
            row.addView(toggleBtn)
            row.addView(delBtn)
            box.addView(row)
        }

        bodyContainer.addView(box)
    }

    private fun renderSettingsScreen() {
        val pal = activePalette()
        val p = prefs()
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(12), dp(12), dp(12))
        }
        box.addView(makeCrtLine("CONFIGURACIÓN VISUAL CRT Y SINCRONIZACIÓN OPCIONAL", pal.primaryHex))

        val colorRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(10), 0, dp(10))
        }
        colorRow.addView(
            createCrtButton("FÓSFORO VERDE (#39FF14)") {
                p.edit().putString("crt_color", "green").apply()
                buildCrtShell()
                mode = ScreenMode.SETTINGS
                renderScreen()
            }.apply { layoutParams = LinearLayout.LayoutParams(0, dp(44), 1f).apply { rightMargin = dp(8) } }
        )
        colorRow.addView(
            createCrtButton("FÓSFORO ÁMBAR (#FFB000)") {
                p.edit().putString("crt_color", "amber").apply()
                buildCrtShell()
                mode = ScreenMode.SETTINGS
                renderScreen()
            }.apply { layoutParams = LinearLayout.LayoutParams(0, dp(44), 1f) }
        )
        box.addView(colorRow)

        val flickerCheck = CheckBox(this).apply {
            text = "Activar parpadeo CRT ligero"
            isChecked = p.getBoolean("flicker_enabled", true)
            setTextColor(Color.parseColor(pal.primaryHex))
            typeface = Typeface.MONOSPACE
            setOnCheckedChangeListener { _, checked ->
                p.edit().putBoolean("flicker_enabled", checked).apply()
                crtOverlay.flickerEnabled = checked
            }
        }
        val reducedCheck = CheckBox(this).apply {
            text = "Reducir efectos visuales (sin scanlines ni ruido)"
            isChecked = p.getBoolean("reduced_effects", false)
            setTextColor(Color.parseColor(pal.primaryHex))
            typeface = Typeface.MONOSPACE
            setOnCheckedChangeListener { _, checked ->
                p.edit().putBoolean("reduced_effects", checked).apply()
                crtOverlay.reducedEffects = checked
            }
        }
        box.addView(flickerCheck)
        box.addView(reducedCheck)

        box.addView(makeCrtLine("URL opcional de KAPAH principal (dejar vacío para uso 100% autónomo):", pal.dimHex).apply {
            setPadding(0, dp(12), 0, dp(4))
        })
        val serverInput = EditText(this).apply {
            setText(p.getString("kapah_server_url", ""))
            hint = "http://192.168.1.50:3000"
            setHintTextColor(Color.parseColor(pal.dimHex))
            setTextColor(Color.parseColor(pal.primaryHex))
            typeface = Typeface.MONOSPACE
            setBackgroundColor(Color.parseColor(pal.bgHex))
        }
        box.addView(serverInput)

        box.addView(
            createCrtButton("GUARDAR Y PROBAR SINCRONIZACIÓN") {
                p.edit().putString("kapah_server_url", serverInput.text.toString().trim()).apply()
                refreshWeatherAndSync()
                mode = ScreenMode.MONITOR
                renderScreen()
            }.apply { layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(46)).apply { topMargin = dp(10) } }
        )

        bodyContainer.addView(box)
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_BACK && mode != ScreenMode.MONITOR) {
            mode = ScreenMode.MONITOR
            renderScreen()
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onDestroy() {
        uiHandler.removeCallbacks(secondTicker)
        scope.cancel()
        super.onDestroy()
    }

    private fun createCrtButton(label: String, onClick: () -> Unit): Button {
        val pal = activePalette()
        return Button(this).apply {
            text = label
            typeface = Typeface.MONOSPACE
            textSize = 13f
            setTextColor(Color.parseColor(pal.primaryHex))
            setBackgroundResource(R.drawable.crt_focus_bg)
            isFocusable = true
            isFocusableInTouchMode = true
            setOnClickListener { onClick() }
        }
    }

    private fun makeCrtLine(text: String, hex: String): TextView =
        TextView(this).apply {
            this.text = text
            textSize = 15f
            typeface = Typeface.MONOSPACE
            setTextColor(Color.parseColor(hex))
            setPadding(0, dp(2), 0, dp(2))
        }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}
