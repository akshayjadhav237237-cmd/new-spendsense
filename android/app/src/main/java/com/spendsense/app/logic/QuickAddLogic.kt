package com.spendsense.app.logic

import java.util.Locale

/**
 * Pure Kotlin RemoteInput Quick-Add parser, API 31+ PendingIntent flag helper,
 * POST_NOTIFICATIONS permission evaluator, and monotonic queueId deduplicator (S9).
 */
object QuickAddLogic {

    data class ParsedQuickAdd(
        val amount: Double,
        val note: String,
        val categoryHint: String,
        val categoryId: String
    )

    data class NotificationPermissionEvaluation(
        val state: String,
        val permanentlyDenied: Boolean,
        val areNotificationsEnabled: Boolean
    )

    data class QuickQueueEntry(
        val queueId: String,
        val amount: Double,
        val note: String,
        val category: String,
        val timestamp: Long
    )

    private val CURRENCY_PREFIX_REGEX = Regex("^(?:₹|rs\\.?|inr)+", RegexOption.IGNORE_CASE)
    private val CURRENCY_SUFFIX_REGEX = Regex("(?:/-|₹|rs\\.?|inr)+$", RegexOption.IGNORE_CASE)
    private val STANDALONE_CURRENCY_REGEX = Regex("^(?:₹|rs\\.?|inr)$", RegexOption.IGNORE_CASE)

    fun parseInput(rawText: String): ParsedQuickAdd {
        val trimmed = rawText.trim()
        if (trimmed.isEmpty()) {
            return ParsedQuickAdd(0.0, "", "General", "cat_other")
        }

        val tokens = trimmed.split(Regex("\\s+"))
        var amount = 0.0
        var matchedIndex = -1

        for ((idx, token) in tokens.withIndex()) {
            val cleaned = token
                .replace(CURRENCY_PREFIX_REGEX, "")
                .replace(CURRENCY_SUFFIX_REGEX, "")
                .replace(",", "")
            val parsed = cleaned.toDoubleOrNull()
            if (parsed != null && parsed.isFinite() && parsed > 0.0) {
                amount = parsed
                matchedIndex = idx
                break
            }
        }

        val noteTokens = ArrayList<String>(tokens.size)
        for ((idx, token) in tokens.withIndex()) {
            if (idx == matchedIndex) continue
            if (matchedIndex > 0 && idx == matchedIndex - 1 && STANDALONE_CURRENCY_REGEX.matches(token)) {
                continue
            }
            noteTokens.add(token)
        }
        val cleanedNote = noteTokens.joinToString(" ").trim()
        val note = when {
            cleanedNote.isNotEmpty() -> cleanedNote
            amount > 0.0 -> "Quick Add"
            else -> trimmed
        }

        val lower = trimmed.lowercase(Locale.US)
        val (categoryHint, categoryId) = when {
            lower.contains("coffee") || lower.contains("latte") || lower.contains("espresso") ||
                lower.contains("cappuccino") || lower.contains("starbucks") ->
                "Coffee" to "cat_coffee"
            lower.contains("chai") || lower.contains("tea") || lower.contains("lunch") ||
                lower.contains("dinner") || lower.contains("breakfast") || lower.contains("food") ||
                lower.contains("snack") || lower.contains("biryani") || lower.contains("samosa") ->
                "Food" to "cat_food"
            lower.contains("uber") || lower.contains("ola") || lower.contains("auto") ||
                lower.contains("metro") || lower.contains("cab") || lower.contains("bus") ||
                lower.contains("petrol") || lower.contains("fuel") ->
                "Transport" to "cat_transport"
            lower.contains("groceries") || lower.contains("grocery") || lower.contains("milk") ||
                lower.contains("veg") || lower.contains("dmart") ->
                "Shopping" to "cat_shopping"
            lower.contains("pharmacy") || lower.contains("medicine") || lower.contains("doctor") ||
                lower.contains("apollo") ->
                "Health" to "cat_health"
            lower.contains("electricity") || lower.contains("water") || lower.contains("wifi") ||
                lower.contains("bill") ->
                "Utilities" to "cat_utilities"
            lower.contains("recharge") || lower.contains("jio") || lower.contains("airtel") ->
                "Recharge" to "cat_recharge"
            lower.contains("movie") || lower.contains("pvr") || lower.contains("cinema") ->
                "Entertainment" to "cat_entertainment"
            else -> "General" to "cat_other"
        }

        return ParsedQuickAdd(
            amount = amount,
            note = note,
            categoryHint = categoryHint,
            categoryId = categoryId
        )
    }

    /**
     * Evaluates POST_NOTIFICATIONS runtime permission state cleanly across API levels (<33 vs 33+).
     */
    fun evaluatePermissionState(
        sdkInt: Int,
        areNotificationsEnabled: Boolean,
        runtimeGranted: Boolean,
        shouldShowRationale: Boolean,
        requestCount: Int,
        sawRationale: Boolean
    ): NotificationPermissionEvaluation {
        if (sdkInt < 33 || runtimeGranted) {
            return if (areNotificationsEnabled) {
                NotificationPermissionEvaluation("granted", false, true)
            } else {
                NotificationPermissionEvaluation("denied", true, false)
            }
        }

        return when {
            shouldShowRationale -> NotificationPermissionEvaluation("prompt-with-rationale", false, areNotificationsEnabled)
            requestCount == 0 -> NotificationPermissionEvaluation("prompt", false, areNotificationsEnabled)
            sawRationale || requestCount >= 2 -> NotificationPermissionEvaluation("denied", true, areNotificationsEnabled)
            else -> NotificationPermissionEvaluation("prompt", false, areNotificationsEnabled)
        }
    }

    /**
     * RemoteInput reply broadcasts MUST use FLAG_MUTABLE on Android 12+ (API 31+) with an explicit Intent component/package.
     */
    fun resolveRemoteInputReplyFlags(sdkInt: Int): Int {
        return if (sdkInt >= 31) {
            WidgetFormatLogic.FLAG_UPDATE_CURRENT or WidgetFormatLogic.FLAG_MUTABLE
        } else {
            WidgetFormatLogic.FLAG_UPDATE_CURRENT
        }
    }

    /**
     * Deduplicates QuickAdd queue entries by monotonic queueId so repeated notification taps or drains never double-insert.
     */
    fun deduplicateQueue(entries: List<QuickQueueEntry>): List<QuickQueueEntry> {
        val seenIds = LinkedHashSet<String>(entries.size)
        val result = ArrayList<QuickQueueEntry>(entries.size)
        for (entry in entries) {
            if (entry.queueId.isNotBlank() && seenIds.add(entry.queueId)) {
                result.add(entry)
            }
        }
        return result
    }
}
