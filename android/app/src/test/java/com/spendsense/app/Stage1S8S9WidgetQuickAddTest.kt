package com.spendsense.app

import com.spendsense.app.logic.QuickAddLogic
import com.spendsense.app.logic.WidgetFormatLogic
import org.junit.Assert.*
import org.junit.Test

class Stage1S8S9WidgetQuickAddTest {

    @Test
    fun formatsIndianCurrencyAndResolvesWidgetDeepLinks() {
        assertEquals("₹1,25,000", WidgetFormatLogic.formatInr(125000.0))
        assertEquals("₹249.50", WidgetFormatLogic.formatInr(249.5))
        assertEquals("₹0", WidgetFormatLogic.formatInr(-50.0))
        assertEquals("$1,234,567.50", WidgetFormatLogic.formatAmount(1234567.5, "$", false))
        assertEquals("₹12,34,567", WidgetFormatLogic.formatAmount(1234567.0, null, false))
        assertEquals("¥1,200", WidgetFormatLogic.formatAmount(1200.4, "¥", false))
        assertEquals("€••••", WidgetFormatLogic.formatAmount(1200.0, "€", true))

        assertEquals(WidgetFormatLogic.URI_QUICK_ADD, WidgetFormatLogic.mapWidgetActionToUri(WidgetFormatLogic.ACTION_QUICK_ADD))
        assertEquals(WidgetFormatLogic.ACTION_VOICE, WidgetFormatLogic.parseDeepLinkAction("spendsense://widget/voice"))
        assertEquals(WidgetFormatLogic.ACTION_SCAN, WidgetFormatLogic.parseDeepLinkAction("spendsense://widget/scan"))
        assertNotEquals(
            WidgetFormatLogic.computeWidgetPendingIntentRequestCode(10, 0),
            WidgetFormatLogic.computeWidgetPendingIntentRequestCode(10, 1)
        )
        assertTrue((WidgetFormatLogic.resolveActivityPendingIntentFlags(34) and WidgetFormatLogic.FLAG_IMMUTABLE) != 0)
    }

    @Test
    fun parsesRemoteInputAndEvaluatesApi33NotificationsAndDedup() {
        val p1 = QuickAddLogic.parseInput("₹250 Blue Tokai coffee")
        assertEquals(250.0, p1.amount, 0.01)
        assertEquals("Blue Tokai coffee", p1.note)
        assertEquals("cat_coffee", p1.categoryId)

        val p2 = QuickAddLogic.parseInput("uber 320.50")
        assertEquals(320.5, p2.amount, 0.01)
        assertEquals("cat_transport", p2.categoryId)

        // API 34+ RemoteInput reply requires FLAG_MUTABLE
        assertTrue((QuickAddLogic.resolveRemoteInputReplyFlags(34) and WidgetFormatLogic.FLAG_MUTABLE) != 0)

        val firstPrompt = QuickAddLogic.evaluatePermissionState(34, false, false, false, 0, false)
        assertEquals("prompt", firstPrompt.state)
        assertFalse(firstPrompt.permanentlyDenied)

        val permDenied = QuickAddLogic.evaluatePermissionState(34, false, false, false, 2, true)
        assertEquals("denied", permDenied.state)
        assertTrue(permDenied.permanentlyDenied)

        val entries = listOf(
            QuickAddLogic.QuickQueueEntry("qa_1", 100.0, "Chai", "cat_food", 1000L),
            QuickAddLogic.QuickQueueEntry("qa_1", 100.0, "Chai", "cat_food", 1000L),
            QuickAddLogic.QuickQueueEntry("qa_2", 200.0, "Cab", "cat_transport", 2000L)
        )
        assertEquals(2, QuickAddLogic.deduplicateQueue(entries).size)
    }
}
