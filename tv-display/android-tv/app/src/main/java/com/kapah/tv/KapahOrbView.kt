package com.kapah.tv

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.util.AttributeSet
import android.view.View
import kotlin.math.cos
import kotlin.math.sin

class KapahOrbView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
) : View(context, attrs) {

    var orbMode: VoiceEngineState = VoiceEngineState.STANDBY_WAKEWORD
        set(value) {
            field = value
            invalidate()
        }

    var audioAmplitude: Float = 0.08f
        set(value) {
            field = value.coerceIn(0f, 1f)
            invalidate()
        }

    private var phase = 0f

    private val corePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }
    private val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val wavePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }

    private val arcRect = RectF()

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        val cx = w / 2f
        val cy = h / 2f
        val baseRadius = (minOf(w, h) * 0.28f)

        val primaryColor = when (orbMode) {
            VoiceEngineState.ACTIVE_CONVERSATION,
            VoiceEngineState.TRANSCRIBING_FALLBACK -> Color.parseColor("#22D3EE")
            VoiceEngineState.THINKING -> Color.parseColor("#3B82F6")
            VoiceEngineState.SPEAKING -> Color.parseColor("#34D399")
            VoiceEngineState.ERROR_NO_MIC -> Color.parseColor("#F43F5E")
            VoiceEngineState.MUTED -> Color.parseColor("#64748B")
            VoiceEngineState.STANDBY_WAKEWORD -> Color.parseColor("#38BDF8")
        }

        val ampBoost = if (orbMode == VoiceEngineState.ACTIVE_CONVERSATION || orbMode == VoiceEngineState.STANDBY_WAKEWORD) {
            audioAmplitude * baseRadius * 0.28f
        } else if (orbMode == VoiceEngineState.SPEAKING) {
            (0.35f + 0.35f * sin(phase * 3f)) * baseRadius * 0.25f
        } else {
            0f
        }

        // Subtle outer ambient halo
        corePaint.color = primaryColor
        corePaint.alpha = if (orbMode == VoiceEngineState.MUTED) 18 else 36
        canvas.drawCircle(cx, cy, baseRadius * 1.48f + ampBoost, corePaint)

        // Core circle
        corePaint.alpha = if (orbMode == VoiceEngineState.MUTED) 85 else 190
        canvas.drawCircle(cx, cy, baseRadius * 0.72f + ampBoost * 0.45f, corePaint)

        // Inner bright highlight
        corePaint.color = Color.parseColor("#E0F2FE")
        corePaint.alpha = if (orbMode == VoiceEngineState.MUTED) 60 else 170
        canvas.drawCircle(cx, cy, baseRadius * 0.32f, corePaint)

        // Outer rotating segmented HUD ring
        val ringR = baseRadius * 1.18f + ampBoost * 0.3f
        arcRect.set(cx - ringR, cy - ringR, cx + ringR, cy + ringR)
        ringPaint.color = primaryColor
        ringPaint.strokeWidth = 4f
        ringPaint.alpha = if (orbMode == VoiceEngineState.MUTED) 90 else 220

        val deg = phase * 55f
        canvas.drawArc(arcRect, deg, 110f, false, ringPaint)
        canvas.drawArc(arcRect, deg + 180f, 110f, false, ringPaint)

        // Secondary counter-rotating ring
        val innerR = baseRadius * 0.94f
        arcRect.set(cx - innerR, cy - innerR, cx + innerR, cy + innerR)
        ringPaint.strokeWidth = 2.5f
        ringPaint.alpha = 140
        canvas.drawArc(arcRect, -deg * 1.4f, 145f, false, ringPaint)

        // Radial audio bars around orb
        val barCount = 24
        wavePaint.color = primaryColor
        wavePaint.strokeWidth = 3f
        wavePaint.alpha = if (orbMode == VoiceEngineState.MUTED) 45 else 185
        for (i in 0 until barCount) {
            val angle = Math.toRadians((i * (360.0 / barCount)) + (phase * 12f))
            val harmonic = 0.5f + 0.5f * sin(phase * 4f + i * 0.65f)
            val barLen = when (orbMode) {
                VoiceEngineState.MUTED -> 4f
                VoiceEngineState.THINKING -> 8f + harmonic * 12f
                VoiceEngineState.SPEAKING -> 10f + harmonic * 18f
                else -> 6f + (audioAmplitude * 24f * harmonic)
            }
            val startR = baseRadius * 1.32f
            val endR = startR + barLen
            val x1 = cx + (cos(angle) * startR).toFloat()
            val y1 = cy + (sin(angle) * startR).toFloat()
            val x2 = cx + (cos(angle) * endR).toFloat()
            val y2 = cy + (sin(angle) * endR).toFloat()
            canvas.drawLine(x1, y1, x2, y2, wavePaint)
        }

        phase += 0.045f
        if (orbMode != VoiceEngineState.MUTED) {
            postInvalidateOnAnimation()
        }
    }
}
