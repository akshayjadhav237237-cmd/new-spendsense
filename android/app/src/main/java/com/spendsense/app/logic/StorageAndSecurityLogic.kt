package com.spendsense.app.logic

/**
 * Pure Kotlin scoped storage, FileProvider path safety, backup pool rotation,
 * and native PII redaction policies (S10 / S11 / C1 / C8).
 */
object StorageAndSecurityLogic {

    const val LOW_STORAGE_THRESHOLD_BYTES: Long = 200L * 1024L * 1024L
    const val MAX_AUTO_BACKUPS: Int = 5

    private val ALLOWED_FILEPROVIDER_PREFIXES = setOf(
        "receipts/",
        "backups/",
        "exports/",
        "statements/",
        "reports/"
    )

    private val BACKUP_FILENAME_REGEX = Regex(
        """^spendsense_(?:auto_backup|backup|manual_backup|daily)_[a-zA-Z0-9_-]+\.(?:json|db)$"""
    )

    fun isLowStorage(availableBytes: Long): Boolean {
        return availableBytes in 0 until LOW_STORAGE_THRESHOLD_BYTES
    }

    fun isValidBackupFilename(name: String?): Boolean {
        if (name.isNullOrBlank()) return false
        return BACKUP_FILENAME_REGEX.matches(name.trim())
    }

    fun selectBackupNamesToPrune(newestFirstNames: List<String>, keepCount: Int = MAX_AUTO_BACKUPS): List<String> {
        if (keepCount <= 0) return newestFirstNames
        if (newestFirstNames.size <= keepCount) return emptyList()
        return newestFirstNames.subList(keepCount, newestFirstNames.size)
    }

    /**
     * Validates a relative file path intended for FileProvider sharing against res/xml/file_paths.xml,
     * rejecting path traversal (`..`), URL schemes, and unexposed root paths.
     */
    fun isAllowedFileProviderRelativePath(relativePath: String?): Boolean {
        if (relativePath.isNullOrBlank()) return false
        val clean = relativePath.trim().replace('\\', '/')
        if (clean.startsWith("/") || clean.contains("..") || clean.contains("://")) {
            return false
        }
        return ALLOWED_FILEPROVIDER_PREFIXES.any { prefix ->
            clean.startsWith(prefix) && clean.length > prefix.length
        }
    }

    /**
     * Mirrors MainActivity.redactPii regex pipeline so C1/C8 scrubbing is unit-tested on JVM.
     */
    fun redactPii(input: String?): String {
        if (input.isNullOrEmpty()) return ""
        var s = input
        s = s.replace(Regex("""(?i)(?:\+?91[-.\s]?)?[6-9]\d{4}[-.\s]?\d{5}\b"""), "[PHONE REDACTED]")
        s = s.replace(Regex("""(?i)(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b"""), "[PHONE REDACTED]")
        s = s.replace(Regex("""(?i)\+?\b\d{10,12}\b"""), "[PHONE REDACTED]")
        s = s.replace(Regex("""(?i)\b(a/c|acct|account|card)\s*(?:no\.?|number|ending|#)?\s*[:=]?\s*(?:[X*]*\d{4,}|\d{4,})\b"""), "$1: [ACCT REDACTED]")
        s = s.replace(Regex("""(?i)\b(?:[X*]{2,}\d{2,}|XX\d{4,})\b"""), "[ACCT REDACTED]")
        s = s.replace(Regex("""\b\d{4}[-\s]\d{4}[-\s]\d{4}[-\s]\d{4}\b"""), "[ACCT REDACTED]")
        s = s.replace(Regex("""(?i)(?:₹|Rs\.?|INR|USD|\$|EUR|€|GBP|£|AED|CAD|AUD)\s*[\d,]+(?:\.\d+)?"""), "[AMOUNT REDACTED]")
        s = s.replace(Regex("""(?i)\b(amount|amt|spent|spend|paid|pay|debited|debit|credited|credit|balance|bal|total|cost|price|limit|fee)\s*[:=]?\s*(?:₹|Rs\.?|\$|€|£|INR)?\s*[\d,]+(?:\.\d+)?\b"""), "$1: [AMOUNT REDACTED]")
        s = s.replace(Regex("""(?i)\b(smsBody|smsText|messageBody|rawSms|sms_body|sms)\s*[:=]\s*(['"][^'"]*['"]|[^\n,;]{2,})"""), "$1: [SMS TEXT REDACTED]")
        s = s.replace(Regex("""(?i)\b(borrowerName|borrower_name|borrower|contactName|contact_name|contact|userName|user_name|fullName|full_name|payee|merchant|shop|shopName|shop_name|vendor|recipient|note|notes|memo|description)\s*[:=]\s*(['"][^'"]*['"]|[^\n,;]{2,})"""), "$1: [NAME REDACTED]")
        s = s.replace(Regex("""(?i)\b[A-Za-z0-9._-]{2,}@(?:okaxis|okhdfcbank|okicici|oksbi|ybl|ibl|axl|paytm|upi|apl|fbl|icici|hdfcbank|sbi|kotak|axisbank|indus|airtel|jio|waicici|waaxis|wahdfcbank|wasbi|barodampay|pnb|boi|canara|federal|idbi|idfcfirst|indianbank|kvb|rbl|sib|unionbank|yesbank|hsbc|citi|scb|slice|jupiteraxis|fi|naviaxis|postbank|fam|freecharge|mobikwik|gpay)\b"""), "[UPI REDACTED]")
        s = s.replace(Regex("""\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"""), "[EMAIL REDACTED]")
        return s
    }
}
