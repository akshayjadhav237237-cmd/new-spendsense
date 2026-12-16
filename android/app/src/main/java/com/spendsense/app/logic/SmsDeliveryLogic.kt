package com.spendsense.app.logic

/**
 * Pure Kotlin SMS encoding, multipart segmentation, masking, and delivery aggregation logic (S3).
 */
object SmsDeliveryLogic {

    // Android Activity.RESULT_OK == -1, SmsManager error constants 1..4
    const val RESULT_OK = -1
    const val ERROR_GENERIC_FAILURE = 1
    const val ERROR_RADIO_OFF = 2
    const val ERROR_NULL_PDU = 3
    const val ERROR_NO_SERVICE = 4

    // Basic GSM-7 7-bit alphabet + extended table (excludes ₹ which forces UCS-2!)
    private val GSM_EXTENDED_CHARS = setOf('^', '{', '}', '\\', '[', '~', ']', '|', '€')
    private const val GSM_BASIC_CHARS =
        "@£\$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà"

    fun isGsm7Char(ch: Char): Boolean {
        return GSM_BASIC_CHARS.indexOf(ch) >= 0 || ch in GSM_EXTENDED_CHARS
    }

    fun detectSmsEncoding(message: String): String {
        return if (message.all { isGsm7Char(it) }) "GSM-7" else "UCS-2"
    }

    fun computeSegmentCount(message: String): Int {
        if (message.isEmpty()) return 0
        val encoding = detectSmsEncoding(message)
        if (encoding == "GSM-7") {
            var septets = 0
            for (ch in message) {
                septets += if (ch in GSM_EXTENDED_CHARS) 2 else 1
            }
            return if (septets <= 160) 1 else (septets + 152) / 153
        }
        val len = message.length
        return if (len <= 70) 1 else (len + 66) / 67
    }

    fun computeAggregateStatus(
        totalParts: Int,
        sentOk: Int,
        sentFailed: Int,
        deliveredOk: Int,
        deliveredFailed: Int
    ): String {
        if (sentFailed > 0) {
            return if (sentOk > 0) "partially_sent" else "send_failed"
        }
        if (deliveredFailed > 0) {
            return "delivery_failed"
        }
        if (deliveredOk >= totalParts && totalParts > 0) {
            return "delivered"
        }
        if (deliveredOk > 0) {
            return "partially_delivered"
        }
        if (sentOk >= totalParts && totalParts > 0) {
            return "sent"
        }
        if (sentOk > 0) {
            return "sending"
        }
        return "dispatched"
    }

    fun mapSendErrorReason(resultCode: Int): String {
        return when (resultCode) {
            RESULT_OK -> "ok"
            ERROR_GENERIC_FAILURE -> "generic_failure"
            ERROR_RADIO_OFF -> "radio_off"
            ERROR_NULL_PDU -> "null_pdu"
            ERROR_NO_SERVICE -> "no_service"
            5 -> "limit_exceeded"
            6 -> "fdn_check_failure"
            7 -> "short_code_not_allowed"
            8 -> "short_code_never_allowed"
            9 -> "radio_not_available"
            10 -> "network_reject"
            else -> "error_$resultCode"
        }
    }

    fun maskPhoneNumber(phone: String): String {
        val trimmed = phone.trim()
        if (trimmed.length <= 4) return "****"
        return "*".repeat(trimmed.length - 4) + trimmed.takeLast(4)
    }
}
