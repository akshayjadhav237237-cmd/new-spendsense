package com.spendsense.app.logic

/**
 * Pure Kotlin contact phone normalization, multi-number deduplication,
 * and WhatsApp international E.164 formatting helpers (S6 / S7).
 */
object ContactNormalizerLogic {

    fun normalizePhoneNumber(raw: String?): String {
        if (raw.isNullOrBlank()) return ""
        val trimmed = raw.trim()
        val hasPlus = trimmed.startsWith("+")
        val digits = buildString(trimmed.length) {
            for (ch in trimmed) {
                if (ch in '0'..'9') append(ch)
            }
        }
        if (digits.length < 3) return ""

        return if (hasPlus) {
            when {
                digits.startsWith("91") && digits.length == 12 -> digits.substring(2)
                digits.startsWith("910") && digits.length == 13 -> digits.substring(3)
                else -> "+$digits"
            }
        } else {
            when {
                digits.startsWith("0091") && digits.length == 14 -> digits.substring(4)
                digits.startsWith("91") && digits.length == 12 -> digits.substring(2)
                digits.startsWith("0") && digits.length == 11 -> digits.substring(1)
                else -> digits
            }
        }
    }

    fun deduplicatePhoneNumbers(rawNumbers: List<String?>): List<String> {
        val seen = LinkedHashSet<String>()
        for (raw in rawNumbers) {
            val normalized = normalizePhoneNumber(raw)
            if (normalized.isNotEmpty()) {
                seen.add(normalized)
            }
        }
        return seen.toList()
    }

    /**
     * Mirrors src/features/lend/reminders.ts `formatWhatsAppNumber` rules:
     * returns digits without '+' for wa.me links (defaulting 10-digit Indian numbers to 91 prefix),
     * or null when empty/too short.
     */
    fun formatWhatsAppDigits(raw: String?, defaultCountryCode: String = "91"): String? {
        if (raw.isNullOrBlank()) return null
        val trimmed = raw.trim()
        val hasPlus = trimmed.startsWith("+")
        val digits = trimmed.filter { it in '0'..'9' }
        if (digits.length < 7) return null

        if (hasPlus) {
            return if (digits.startsWith("910") && digits.length == 13) {
                "91${digits.substring(3)}"
            } else {
                digits
            }
        }

        if (digits.startsWith("00") && digits.length > 10) {
            return digits.substring(2)
        }
        if (digits.startsWith("0") && digits.length == 11) {
            return "$defaultCountryCode${digits.substring(1)}"
        }
        if (digits.length == 10) {
            return "$defaultCountryCode$digits"
        }
        return digits
    }
}
