package com.spendsense.app.logic

import java.util.Locale
import kotlin.math.abs
import kotlin.math.round

/**
 * Pure Kotlin Android Home Screen Widget formatting & deep-link routing helpers (S8).
 */
object WidgetFormatLogic {

    const val ACTION_OPEN_APP = "open_app"
    const val ACTION_QUICK_ADD = "action_quick_add"
    const val ACTION_VOICE = "action_voice"
    const val ACTION_SCAN = "action_scan"

    const val URI_OPEN_APP = "spendsense://widget/home"
    const val URI_QUICK_ADD = "spendsense://widget/quick-add"
    const val URI_VOICE = "spendsense://widget/voice"
    const val URI_SCAN = "spendsense://widget/scan"

    const val REQUEST_CODE_STRIDE = 16
    const val FLAG_IMMUTABLE = 0x04000000 // android.app.PendingIntent.FLAG_IMMUTABLE
    const val FLAG_MUTABLE = 0x02000000   // android.app.PendingIntent.FLAG_MUTABLE
    const val FLAG_UPDATE_CURRENT = 0x08000000

    fun formatInr(amount: Double): String {
        val safeAmount = if (amount.isFinite() && amount > 0.0) amount else 0.0
        val roundedWhole = round(safeAmount)
        val isWhole = abs(safeAmount - roundedWhole) < 0.005

        val formattedNumber = if (isWhole) {
            formatIndianGrouping(roundedWhole.toLong())
        } else {
            val totalPaise = round(safeAmount * 100.0).toLong()
            val intPart = totalPaise / 100L
            val fracPart = (totalPaise % 100L).toString().padStart(2, '0')
            "${formatIndianGrouping(intPart)}.$fracPart"
        }
        return "₹$formattedNumber"
    }

    private fun formatIndianGrouping(value: Long): String {
        val digits = value.toString()
        if (digits.length <= 3) return digits
        val lastThree = digits.substring(digits.length - 3)
        val rest = digits.substring(0, digits.length - 3)
        val sb = StringBuilder()
        var i = rest.length
        while (i > 0) {
            val start = maxOf(0, i - 2)
            if (sb.isNotEmpty()) sb.insert(0, ',')
            sb.insert(0, rest.substring(start, i))
            i = start
        }
        sb.append(',').append(lastThree)
        return sb.toString()
    }

    fun computeWidgetPendingIntentRequestCode(appWidgetId: Int, slot: Int): Int {
        return (appWidgetId * REQUEST_CODE_STRIDE) + slot
    }

    fun mapWidgetActionToUri(action: String): String {
        return when (action) {
            ACTION_QUICK_ADD -> URI_QUICK_ADD
            ACTION_VOICE -> URI_VOICE
            ACTION_SCAN -> URI_SCAN
            else -> URI_OPEN_APP
        }
    }

    fun parseDeepLinkAction(uriString: String?): String? {
        if (uriString.isNullOrBlank()) return null
        val clean = uriString.trim().lowercase(Locale.US)
        return when {
            clean == URI_QUICK_ADD -> ACTION_QUICK_ADD
            clean == URI_VOICE -> ACTION_VOICE
            clean == URI_SCAN -> ACTION_SCAN
            clean == URI_OPEN_APP -> ACTION_OPEN_APP
            else -> null
        }
    }

    /**
     * Activity deep-link PendingIntents must always be IMMUTABLE on Android M+ (API 23+).
     */
    fun resolveActivityPendingIntentFlags(sdkInt: Int): Int {
        return if (sdkInt >= 23) {
            FLAG_UPDATE_CURRENT or FLAG_IMMUTABLE
        } else {
            FLAG_UPDATE_CURRENT
        }
    }
}
