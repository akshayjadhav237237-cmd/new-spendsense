package com.spendsense.app.logic

import java.util.Calendar

/**
 * Pure Kotlin reminder policy gate & schedule bounds logic (S2 / C5 battery safety).
 */
object ReminderPolicyLogic {
    const val DAY_MS: Long = 24L * 60L * 60L * 1000L
    const val SEVEN_DAYS_MS: Long = 7L * DAY_MS
    const val MIN_WORKMANAGER_INTERVAL_MINUTES: Long = 15L
    const val SCHEDULED_BACKUP_INTERVAL_HOURS: Long = 24L

    const val DEFAULT_QUIET_HOURS_START_HOUR = 21
    const val DEFAULT_QUIET_HOURS_START_MINUTE = 0
    const val DEFAULT_QUIET_HOURS_END_HOUR = 9
    const val DEFAULT_QUIET_HOURS_END_MINUTE = 0

    private val TIME_REGEX = Regex("^\\s*(\\d{1,2})(?::(\\d{1,2}))?(?::\\d{1,2})?\\s*$")

    fun isWorkIntervalBatterySafe(intervalMinutes: Long): Boolean {
        return intervalMinutes >= MIN_WORKMANAGER_INTERVAL_MINUTES
    }

    fun parseTimeToHourMinute(timeStr: String?): Pair<Int, Int>? {
        if (timeStr.isNullOrBlank()) return null
        val match = TIME_REGEX.matchEntire(timeStr) ?: return null
        val hour = match.groupValues[1].toIntOrNull() ?: return null
        val minute = if (match.groupValues[2].isEmpty()) 0 else (match.groupValues[2].toIntOrNull() ?: return null)
        if (hour !in 0..23 || minute !in 0..59) return null
        return hour to minute
    }

    fun isQuietHours(
        hour: Int,
        minute: Int = 0,
        startHour: Int = DEFAULT_QUIET_HOURS_START_HOUR,
        endHour: Int = DEFAULT_QUIET_HOURS_END_HOUR,
        startMinute: Int = DEFAULT_QUIET_HOURS_START_MINUTE,
        endMinute: Int = DEFAULT_QUIET_HOURS_END_MINUTE
    ): Boolean {
        if (hour !in 0..23 || minute !in 0..59) return false
        if (startHour !in 0..23 || endHour !in 0..23) return false
        if (startMinute !in 0..59 || endMinute !in 0..59) return false

        val currentMinutes = hour * 60 + minute
        val startMinutes = startHour * 60 + startMinute
        val endMinutes = endHour * 60 + endMinute

        if (startMinutes == endMinutes) return false
        return if (startMinutes > endMinutes) {
            currentMinutes >= startMinutes || currentMinutes < endMinutes
        } else {
            currentMinutes >= startMinutes && currentMinutes < endMinutes
        }
    }

    fun isQuietHours(
        timestampMs: Long,
        startHour: Int = DEFAULT_QUIET_HOURS_START_HOUR,
        endHour: Int = DEFAULT_QUIET_HOURS_END_HOUR,
        startMinute: Int = DEFAULT_QUIET_HOURS_START_MINUTE,
        endMinute: Int = DEFAULT_QUIET_HOURS_END_MINUTE
    ): Boolean {
        val cal = Calendar.getInstance().apply { timeInMillis = timestampMs }
        return isQuietHours(
            cal.get(Calendar.HOUR_OF_DAY),
            cal.get(Calendar.MINUTE),
            startHour,
            endHour,
            startMinute,
            endMinute
        )
    }

    fun isQuietHours(
        timeHhmm: String,
        startHour: Int = DEFAULT_QUIET_HOURS_START_HOUR,
        endHour: Int = DEFAULT_QUIET_HOURS_END_HOUR,
        startMinute: Int = DEFAULT_QUIET_HOURS_START_MINUTE,
        endMinute: Int = DEFAULT_QUIET_HOURS_END_MINUTE
    ): Boolean {
        val parsed = parseTimeToHourMinute(timeHhmm) ?: return false
        return isQuietHours(parsed.first, parsed.second, startHour, endHour, startMinute, endMinute)
    }

    fun isCooldownActive(
        lastSentAtMs: Long?,
        nowMs: Long = System.currentTimeMillis()
    ): Boolean {
        if (lastSentAtMs == null || lastSentAtMs <= 0L) return false
        return (nowMs - lastSentAtMs) < SEVEN_DAYS_MS
    }

    fun getCooldownRemainingDays(
        lastSentAtMs: Long?,
        nowMs: Long = System.currentTimeMillis()
    ): Int {
        if (lastSentAtMs == null || lastSentAtMs <= 0L) return 0
        val elapsed = nowMs - lastSentAtMs
        if (elapsed >= SEVEN_DAYS_MS) return 0
        val remainingMs = SEVEN_DAYS_MS - elapsed
        val ceilDays = ((remainingMs + DAY_MS - 1L) / DAY_MS).toInt()
        return minOf(7, maxOf(1, ceilDays))
    }

    fun canSendReminder(
        consentConfirmed: Int,
        enabled: Int,
        ruleLastSentAtMs: Long?,
        borrowerLastSentAtMs: Long?,
        nowMs: Long = System.currentTimeMillis(),
        startHour: Int = DEFAULT_QUIET_HOURS_START_HOUR,
        endHour: Int = DEFAULT_QUIET_HOURS_END_HOUR,
        startMinute: Int = DEFAULT_QUIET_HOURS_START_MINUTE,
        endMinute: Int = DEFAULT_QUIET_HOURS_END_MINUTE
    ): Boolean {
        if (consentConfirmed != 1 || enabled != 1) return false
        if (isQuietHours(nowMs, startHour, endHour, startMinute, endMinute)) return false
        if (isCooldownActive(ruleLastSentAtMs, nowMs)) return false
        if (isCooldownActive(borrowerLastSentAtMs, nowMs)) return false
        return true
    }
}
