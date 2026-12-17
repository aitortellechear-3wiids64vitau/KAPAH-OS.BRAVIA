package com.kapah.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class KapahTvUnitTest {

    @Test
    fun normalizeServerBaseUrl_stripsQueryAndAddsHttp() {
        assertEquals(
            "http://192.168.1.50:3000",
            KapahTvPrefs.normalizeServerBaseUrl("192.168.1.50:3000/?mode=tv")
        )
        assertEquals(
            "https://kapah.local",
            KapahTvPrefs.normalizeServerBaseUrl("https://kapah.local/")
        )
        assertEquals("", KapahTvPrefs.normalizeServerBaseUrl("   "))
    }

    @Test
    fun parseSyncJson_handlesOfflineWeatherAndTasks() {
        val sample = """
            {
              "operatorName": "Aitor",
              "weather": { "online": false, "conditionLabel": "Sin conexión" },
              "tasks": [
                { "title": "Probar APK en Bravia", "status": "pending" },
                { "title": "Ya hecha", "status": "completed" }
              ],
              "calendarEvents": [
                { "title": "Estudio", "start_time": "2026-12-17T10:00:00" }
              ],
              "transit": { "statusMessage": "Configura tu parada", "departures": [] }
            }
        """.trimIndent()

        val parsed = KapahBackendClient.parseSyncJson(sample)
        assertEquals("Aitor", parsed.operatorName)
        assertEquals("Sin conexión", parsed.weatherLine)
        assertEquals(listOf("Probar APK en Bravia"), parsed.tasks)
        assertEquals(1, parsed.events.size)
        assertEquals("Configura tu parada", parsed.transitLine)
    }

    @Test
    fun keyMapping_requiresPositiveTargetCode() {
        assertFalse(KeyMapperAccessibilityService.matchesKeyMapping(23, 0, -1, -1))
        assertTrue(KeyMapperAccessibilityService.matchesKeyMapping(188, 0, 188, -1))
        assertTrue(KeyMapperAccessibilityService.matchesKeyMapping(0, 740, -1, 740))
    }
}
