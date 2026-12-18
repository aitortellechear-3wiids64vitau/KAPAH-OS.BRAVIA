package com.kapah.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class KapahTvUnitTest {

    @Test
    fun normalizeServerBaseUrl_stripsQueryAndDefaultsHttps() {
        assertEquals(
            "http://192.168.1.50:3000",
            KapahTvPrefs.normalizeServerBaseUrl("http://192.168.1.50:3000/?mode=tv")
        )
        assertEquals(
            "https://kapah.local",
            KapahTvPrefs.normalizeServerBaseUrl("kapah.local/")
        )
        assertEquals("", KapahTvPrefs.normalizeServerBaseUrl("   "))
    }

    @Test
    fun parseWakeCommand_extractsBus174AndFollowUpCommands() {
        val busCmd = VoiceAssistantEngine.parseWakeCommand(
            "Kapah, ¿cuánto le falta al bus 174?",
            "kapah",
            inFollowUpWindow = false
        )
        assertTrue(busCmd.accepted)
        assertFalse(busCmd.wakeOnly)
        assertEquals("¿cuánto le falta al bus 174?", busCmd.commandText)

        val wakeOnly = VoiceAssistantEngine.parseWakeCommand(
            "Kapah",
            "kapah",
            inFollowUpWindow = false
        )
        assertTrue(wakeOnly.accepted)
        assertTrue(wakeOnly.wakeOnly)

        val ignoredAmbient = VoiceAssistantEngine.parseWakeCommand(
            "hola qué tal estás",
            "kapah",
            inFollowUpWindow = false
        )
        assertFalse(ignoredAmbient.accepted)

        val followUp = VoiceAssistantEngine.parseWakeCommand(
            "pon un temporizador de 15 minutos",
            "kapah",
            inFollowUpWindow = true
        )
        assertTrue(followUp.accepted)
        assertEquals("pon un temporizador de 15 minutos", followUp.commandText)
    }

    @Test
    fun formatCountdown_formatsMinutesAndHoursCleanly() {
        assertEquals("15:00", TimerAndReminderManager.formatCountdown(900))
        assertEquals("00:42", TimerAndReminderManager.formatCountdown(42))
        assertEquals("01:05:09", TimerAndReminderManager.formatCountdown(3909))
        assertEquals("00:00", TimerAndReminderManager.formatCountdown(-5))
    }

    @Test
    fun parseSyncJson_parsesBus174TimersAndStudyPlan() {
        val sample = """
            {
              "operatorName": "Aitor",
              "focusMode": "Estudio",
              "systemFlags": { "wakeWord": "Kapah" },
              "weather": { "online": true, "city": "Madrid", "temperatureC": 18.2, "conditionLabel": "Despejado" },
              "tasks": [
                { "title": "Repasar ecuaciones", "status": "pending" },
                { "title": "Ya hecha", "status": "completed" }
              ],
              "calendarEvents": [
                { "title": "Estudio", "start_time": "2026-12-18T07:20:00" }
              ],
              "timers": [
                { "id": 7, "label": "Pomodoro", "duration_seconds": 900, "target_epoch_ms": 1999999999999, "status": "running" }
              ],
              "studyExams": [
                { "id": 1, "subject": "Matemáticas", "exam_date": "2026-12-22", "difficulty": "alta", "total_recommended_hours": 6.5, "explanation": "Reparto sin atracones" }
              ],
              "studySessions": [
                { "id": 11, "exam_id": 1, "subject": "Matemáticas", "session_date": "2026-12-18", "topic": "Ecuaciones", "duration_minutes": 45, "is_review": 0, "status": "pending" }
              ],
              "transit": {
                "config": { "stop_id": "5255", "stop_name": "Parada 5255", "favorite_lines": "174" },
                "dataMode": "realtime_official",
                "statusMessage": "EMT Madrid tiempo real",
                "lastCheckedAt": "2026-12-18T07:30:00Z",
                "departures": [
                  { "line": "174", "destination": "Plaza de Castilla", "estimateMinutes": 4, "isRealtime": true, "sourceLabel": "EMT Madrid" }
                ],
                "incidents": []
              },
              "braviaSchedule": { "power_on_time": "07:15", "power_off_time": "08:00", "weekdays_only": 1 }
            }
        """.trimIndent()

        val parsed = KapahBackendClient.parseSyncJson(sample)
        assertEquals("Aitor", parsed.operatorName)
        assertEquals("5255", parsed.transit.stopId)
        assertEquals("174", parsed.transit.departures.first().line)
        assertEquals(4, parsed.transit.departures.first().estimateMinutes)
        assertEquals(1, parsed.timers.size)
        assertEquals("Pomodoro", parsed.timers.first().label)
        assertEquals(1, parsed.studySessions.size)
        assertEquals("Ecuaciones", parsed.studySessions.first().topic)
        assertEquals("07:15", parsed.braviaOnTime)
    }

    @Test
    fun keyMapping_requiresPositiveTargetCode() {
        assertFalse(KeyMapperAccessibilityService.matchesKeyMapping(23, 0, -1, -1))
        assertTrue(KeyMapperAccessibilityService.matchesKeyMapping(188, 0, 188, -1))
        assertTrue(KeyMapperAccessibilityService.matchesKeyMapping(0, 740, -1, 740))
    }

    @Test
    fun localVoiceRouter_handlesTimersBus174AndClockWithoutLlm() {
        val timer = LocalVoiceRouter.match("pon un temporizador de 10 minutos para pasta")
        assertTrue(timer is LocalIntentResult.CreateTimer)
        val timerCast = timer as LocalIntentResult.CreateTimer
        assertEquals(600, timerCast.durationSeconds)
        assertEquals("Pasta", timerCast.label)

        val bus = LocalVoiceRouter.match("¿cuánto le falta al bus 174?")
        assertTrue(bus is LocalIntentResult.CheckBus174)

        val clock = LocalVoiceRouter.match("¿qué hora es?")
        assertTrue(clock is LocalIntentResult.CheckClock)

        val study = LocalVoiceRouter.match("¿qué tengo que estudiar hoy?")
        assertTrue(study is LocalIntentResult.CheckStudyToday)

        val general = LocalVoiceRouter.match("explícame la segunda ley de Newton")
        assertTrue(general is LocalIntentResult.Unmatched)
    }
}
