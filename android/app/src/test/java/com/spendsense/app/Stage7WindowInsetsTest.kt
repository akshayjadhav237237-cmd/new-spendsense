package com.spendsense.app

import com.spendsense.app.logic.WindowInsetsLogic
import org.junit.Assert.assertEquals
import org.junit.Test

class Stage7WindowInsetsTest {

    @Test
    fun computesEffectiveMarginsForPunchHoleLandscapeCutoutAndIme() {
        // Portrait punch-hole + gesture bar, IME closed
        val portrait = WindowInsetsLogic.computeEffectiveMarginsPx(0, 108, 0, 72, 0)
        assertEquals(0, portrait.left)
        assertEquals(108, portrait.top)
        assertEquals(0, portrait.right)
        assertEquals(72, portrait.bottom)

        // Landscape left notch + 3-button nav on right + keyboard open
        val landscapeIme = WindowInsetsLogic.computeEffectiveMarginsPx(108, 0, 144, 0, 780)
        assertEquals(108, landscapeIme.left)
        assertEquals(0, landscapeIme.top)
        assertEquals(144, landscapeIme.right)
        assertEquals(780, landscapeIme.bottom)
        assertEquals(780, landscapeIme.imeBottom)

        // Negative OS glitch clamped to 0
        val clamped = WindowInsetsLogic.computeEffectiveMarginsPx(-5, -1, 0, 48, 24)
        assertEquals(0, clamped.left)
        assertEquals(0, clamped.top)
        assertEquals(48, clamped.bottom)
    }

    @Test
    fun convertsPxToCssDpSafely() {
        assertEquals(36.0, WindowInsetsLogic.pxToCssDp(108, 3.0f), 0.01)
        assertEquals(24.0, WindowInsetsLogic.pxToCssDp(72, 3.0f), 0.01)
        assertEquals(0.0, WindowInsetsLogic.pxToCssDp(-10, 3.0f), 0.01)
        assertEquals(48.0, WindowInsetsLogic.pxToCssDp(48, 0.0f), 0.01)
    }
}
