package com.spendsense.app

import com.spendsense.app.logic.ReminderPolicyLogic
import org.junit.Assert.*
import org.junit.Test

class Stage1S2ReminderTest {

    @Test
    fun enforcesWrapAroundQuietHoursCorrectly() {
        assertTrue(ReminderPolicyLogic.isQuietHours("21:00"))
        assertTrue(ReminderPolicyLogic.isQuietHours("23:45"))
        assertTrue(ReminderPolicyLogic.isQuietHours("02:15"))
        assertTrue(ReminderPolicyLogic.isQuietHours("08:59"))
        assertFalse(ReminderPolicyLogic.isQuietHours("09:00"))
        assertFalse(ReminderPolicyLogic.isQuietHours("14:30"))
        assertFalse(ReminderPolicyLogic.isQuietHours("20:59"))
    }

    @Test
    fun enforcesSevenDayCooldownOnBothRuleAndBorrower() {
        val now = 1_760_000_000_000L
        val sixDaysAgo = now - (6L * ReminderPolicyLogic.DAY_MS)
        val exactlySevenDaysAgo = now - ReminderPolicyLogic.SEVEN_DAYS_MS

        assertTrue(ReminderPolicyLogic.isCooldownActive(sixDaysAgo, now))
        assertEquals(1, ReminderPolicyLogic.getCooldownRemainingDays(sixDaysAgo, now))
        assertFalse(ReminderPolicyLogic.isCooldownActive(exactlySevenDaysAgo, now))
        assertEquals(0, ReminderPolicyLogic.getCooldownRemainingDays(exactlySevenDaysAgo, now))

        // Midday timestamp to avoid quiet hours
        val middayCal = java.util.Calendar.getInstance().apply {
            set(2026, java.util.Calendar.NOVEMBER, 15, 14, 0, 0)
        }.timeInMillis

        assertFalse(
            "Borrower cooldown must block even when ruleLastSentAt is null",
            ReminderPolicyLogic.canSendReminder(1, 1, null, middayCal - 2 * ReminderPolicyLogic.DAY_MS, middayCal)
        )
        assertFalse(
            "Unconfirmed consent must block reminder",
            ReminderPolicyLogic.canSendReminder(0, 1, null, null, middayCal)
        )
        assertTrue(
            ReminderPolicyLogic.canSendReminder(1, 1, null, middayCal - 8 * ReminderPolicyLogic.DAY_MS, middayCal)
        )
    }

    @Test
    fun enforcesBatterySafeWorkManagerPeriodicBounds() {
        assertTrue(ReminderPolicyLogic.isWorkIntervalBatterySafe(ReminderPolicyLogic.SCHEDULED_BACKUP_INTERVAL_HOURS * 60))
        assertTrue(ReminderPolicyLogic.isWorkIntervalBatterySafe(15L))
        assertFalse(ReminderPolicyLogic.isWorkIntervalBatterySafe(10L))
    }
}
