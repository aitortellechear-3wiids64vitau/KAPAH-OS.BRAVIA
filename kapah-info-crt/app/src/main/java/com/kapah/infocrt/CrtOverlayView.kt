package com.kapah.infocrt

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.view.View
import kotlin.random.Random

/**
 * Capa visual CRT sutil no bloqueante: líneas de barrido discretas, grano tenue opcional
 * y parpadeo suave configurable. Desactivable al instante con reducedEffects=true.
 */
class CrtOverlayView(context: Context) : View(context) {

    var reducedEffects: Boolean = false
        set(value) {
            field = value
            invalidate()
        }

    var flickerEnabled: Boolean = true
        set(value) {
            field = value
            invalidate()
        }

    var phosphorColorHex: String = "#39FF14"
        set(value) {
            field = value
            invalidate()
        }

    private val scanlinePaint = Paint().apply {
        color = Color.argb(38, 0, 0, 0)
        strokeWidth = 2f
    }

    private val noisePaint = Paint()
    private val vignettePaint = Paint()
    private var tick = 0L

    fun advanceFrame() {
        if (!reducedEffects && flickerEnabled) {
            tick += 1
            invalidate()
        }
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (reducedEffects) return

        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        // Subtle horizontal scanlines (4dp spacing)
        var y = 0f
        while (y < h) {
            canvas.drawLine(0f, y, w, y, scanlinePaint)
            y += 6f
        }

        // Very subtle optional phosphor flicker
        if (flickerEnabled && tick % 5L == 0L) {
            val baseColor = Color.parseColor(phosphorColorHex)
            vignettePaint.color = Color.argb(
                6,
                Color.red(baseColor),
                Color.green(baseColor),
                Color.blue(baseColor)
            )
            canvas.drawRect(0f, 0f, w, h, vignettePaint)
        }

        // Discrete phosphor grain (kept very low alpha so text stays crisp from a distance)
        noisePaint.color = Color.argb(14, 255, 255, 255)
        for (i in 0 until 24) {
            val nx = Random.nextFloat() * w
            val ny = Random.nextFloat() * h
            canvas.drawPoint(nx, ny, noisePaint)
        }
    }
}
