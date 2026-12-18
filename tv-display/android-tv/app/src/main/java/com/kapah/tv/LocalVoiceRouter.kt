package com.kapah.tv

import java.text.Normalizer
import java.util.Locale

sealed class LocalIntentResult {
    data class CreateTimer(val durationSeconds: Int, val label: String) : LocalIntentResult()
    object CheckBus174 : LocalIntentResult()
    object CheckClock : LocalIntentResult()
    object CheckStudyToday : LocalIntentResult()
    object CheckReminders : LocalIntentResult()
    object Unmatched : LocalIntentResult()
}

/**
 * Pure Kotlin zero-LLM voice command router for Sony Bravia.
 * Handles frequent local queries (timers, Bus 174, clock, study today, reminders)
 * directly on device/backend endpoints without consuming any AI request or token quota.
 */
object LocalVoiceRouter {

    private val timerRegex = Regex(
        """(?:pon|inicia|crea|anade|activa)?\s*(?:un\s+)?(?:temporizador|timer|cuenta\s+atras)\s+(?:de\s+)?(\d+(?:[.,]\d+)?)\s*(segundos?|seg|s\b|minutos?|min|m\b|horas?|h\b)(?:\s+(?:para|de)\s+([a-z0-9\s]+))?"""
    )

    fun match(rawPrompt: String): LocalIntentResult {
        val clean = rawPrompt.trim()
        if (clean.isEmpty()) return LocalIntentResult.Unmatched

        val lower = Normalizer.normalize(clean.lowercase(Locale.ROOT), Normalizer.Form.NFD)
            .replace(Regex("""\p{Mn}+"""), "")
            .replace(Regex("""^[¿¡\s]+|[?!.\s]+$"""), "")

        val timerMatch = timerRegex.find(lower)
        if (timerMatch != null) {
            val qty = timerMatch.groupValues[1].replace(',', '.').toDoubleOrNull()
            val unit = timerMatch.groupValues[2]
            if (qty != null && qty > 0.0) {
                val totalSeconds = when {
                    unit.startsWith("s") -> qty.toInt()
                    unit.startsWith("h") -> (qty * 3600).toInt()
                    else -> (qty * 60).toInt()
                }.coerceAtLeast(5)
                val suffix = timerMatch.groupValues.getOrNull(3)?.trim().orEmpty()
                val label = if (suffix.isNotEmpty()) {
                    suffix.replaceFirstChar { it.uppercaseChar() }
                } else {
                    "Temporizador ${timerMatch.groupValues[1]} ${if (unit.startsWith("s")) "s" else if (unit.startsWith("h")) "h" else "min"}"
                }
                return LocalIntentResult.CreateTimer(totalSeconds, label)
            }
        }

        val mentionsBus = Regex("""\b174\b""").containsMatchIn(lower) ||
            Regex("""\b5255\b""").containsMatchIn(lower) ||
            ((lower.contains("autobus") || lower.contains("bus")) &&
                (lower.contains("cuando") || lower.contains("cuanto") || lower.contains("falta") ||
                    lower.contains("llega") || lower.contains("pasa") || lower.contains("proximo") ||
                    lower.contains("siguiente")))

        if (mentionsBus && !lower.contains("explica") && !lower.contains("por que")) {
            return LocalIntentResult.CheckBus174
        }

        if (Regex("""^(?:que hora es|dime la hora|hora actual)[?.!\s]*$""").matches(lower)) {
            return LocalIntentResult.CheckClock
        }

        if (lower.contains("que tengo que estudiar hoy") || lower.contains("que estudio hoy")) {
            return LocalIntentResult.CheckStudyToday
        }

        if (lower.contains("tengo recordatorios") || lower.contains("mis recordatorios")) {
            return LocalIntentResult.CheckReminders
        }

        return LocalIntentResult.Unmatched
    }
}
