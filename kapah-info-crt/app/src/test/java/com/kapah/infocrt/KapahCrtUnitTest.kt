package com.kapah.infocrt

import org.junit.Assert.assertEquals
import org.junit.Test

class KapahCrtUnitTest {

    @Test
    fun paletteSelection_switchesBetweenGreenAndAmber() {
        assertEquals("#39FF14", CrtThemeHelper.byKey("green").primaryHex)
        assertEquals("#FFB000", CrtThemeHelper.byKey("amber").primaryHex)
        assertEquals("#39FF14", CrtThemeHelper.byKey(null).primaryHex)
    }
}
