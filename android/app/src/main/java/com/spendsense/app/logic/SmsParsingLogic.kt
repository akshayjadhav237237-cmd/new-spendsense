package com.spendsense.app.logic

import java.util.Calendar
import java.util.Locale
import java.util.UUID

/**
 * Pure Kotlin SMS parsing, multi-part PDU concatenation, hashing, and PII-free queue helpers.
 * Zero android.*, androidx.*, or org.json.* dependencies so full verification runs cleanly on JVM.
 */
object SmsParsingLogic {

    const val MAX_QUEUE_SIZE = 500

    val FORBIDDEN_QUEUE_KEYS = setOf(
        "body", "raw_body", "rawBody", "displayMessageBody", "messageBody", "rawText", "text", "message"
    )

    data class ParsedSmsMetadata(
        val queueId: String,
        val hash: String,
        val sender: String,
        val amount: Double,
        val direction: String,
        val merchant: String?,
        val accountLast4: String,
        val timestamp: Long,
        val category: String,
        val referenceNumber: String?
    ) {
        fun toSanitizedKeySet(): Set<String> {
            val keys = mutableSetOf(
                "queue_id", "hash", "sender", "amount", "direction",
                "last4", "account_last4", "timestamp", "date", "category"
            )
            if (merchant != null) keys.add("merchant")
            if (referenceNumber != null) keys.add("referenceNumber")
            return keys
        }
    }

    private val MONTH_MAP = mapOf(
        "jan" to 0, "feb" to 1, "mar" to 2, "apr" to 3,
        "may" to 4, "jun" to 5, "jul" to 6, "aug" to 7,
        "sep" to 8, "oct" to 9, "nov" to 10, "dec" to 11
    )

    private val DATE_REGEX = Regex(
        """\b(\d{1,2})[-/]([A-Za-z]{3}|\d{1,2})[-/](\d{2,4})(?:\s+(?:at\s+)?(\d{1,2}):(\d{2})(?::(\d{2}))?)?\b""",
        RegexOption.IGNORE_CASE
    )

    private val OTP_PATTERNS = listOf(
        Regex("""\b(?:otp|one time password|verification code|secret code|security code|auth code|passcode)\b""", RegexOption.IGNORE_CASE),
        Regex("""\bis your (?:secret |one-time |login |verification |security )?(?:otp|code|password|passcode)\b""", RegexOption.IGNORE_CASE),
        Regex("""\bdo not share (?:your )?(?:otp|password|code|credentials|passcode)\b""", RegexOption.IGNORE_CASE),
        Regex("""\bvalid for \d+\s*(?:mins?|minutes?|seconds?|hrs?|hours?)\b""", RegexOption.IGNORE_CASE),
        Regex("""\buse code \d{4,8}\b""", RegexOption.IGNORE_CASE),
        Regex("""\blogin with otp\b""", RegexOption.IGNORE_CASE),
        Regex("""\benter this code\b""", RegexOption.IGNORE_CASE),
        Regex("""\bnever share your (?:otp|code|password|passcode)\b""", RegexOption.IGNORE_CASE),
        Regex("""\bdo not disclose\b""", RegexOption.IGNORE_CASE)
    )

    private val PROMO_PATTERNS = listOf(
        Regex("""\b(?:congratulations|pre-approved|apply now|avail instant|special offer|flat \d+% off)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:limited period offer|win up to|upgrade your credit card|click here to apply)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:exclusive loan offer|get loan up to|check your cibil score|zero processing fee)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:free vouchers?|scratch card|claim your reward|use coupon code)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:earn cash\s*back|unlock credit limit|pre-qualified)\b""", RegexOption.IGNORE_CASE),
        Regex("""\bwin\s+(?:up\s+to\s+)?(?:rs\.?|inr|₹|\$|usd|eur|€|gbp|£)?\s*[\d,.]+(?:\s*(?:cashback|voucher|reward|prize))?\b""", RegexOption.IGNORE_CASE),
        Regex("""\bstand a chance to win\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:flat|get)\s+(?:rs\.?|inr|₹|\$|usd)?\s*\d+\s*(?:off|cashback|discount)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:enjoy|avail|earn|eligible for)\s+(?:up to\s+)?(?:rs\.?|inr|₹|\$|usd)?\s*\d*\s*cashback\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:voucher|gift card|reward)\s+worth\s+(?:rs\.?|inr|₹)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:invest|sip)\s+(?:rs\.?|inr|₹)?\s*\d+""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:personal loan|credit card offer|instant approval|rate of interest|apply today)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:use code|coupon code|promocode)\s+[a-z0-9]+\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:recharge and win|special recharge offer)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:hurry|offer ends|limited time offer)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:get|avail|claim)\s+(?:up to\s+)?(?:rs\.?|inr|₹)?\s*[\d,.]+\s*(?:off|discount|cashback)\b""", RegexOption.IGNORE_CASE)
    )

    private val EMI_ANNOUNCEMENT_PATTERNS = listOf(
        Regex("""\b(?:your emi of|emi for loan|upcoming emi)\b.*?\b(?:is due|is scheduled|payable on|due on)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:is due on|scheduled for debit on|keep balance ready|please maintain balance)\b""", RegexOption.IGNORE_CASE),
        Regex("""\bwill be debited\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:is due for payment|reminder: emi of)\b""", RegexOption.IGNORE_CASE)
    )

    private val FAILED_OR_REVERSAL_PATTERNS = listOf(
        Regex("""\b(?:declined|unsuccessful|failed|cancelled|rejected)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:transaction failed|payment failed|could not be processed)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:declined due to|insufficient funds|limit exceeded)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:reversal of|reversed|refund initiated for failed|technical issue at bank)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:mandate failed|autopay failed)\b""", RegexOption.IGNORE_CASE)
    )

    private val BALANCE_ONLY_PATTERNS = listOf(
        Regex("""^(?:dear customer,?\s*)?(?:avail(?:able)?|clear|current)?\s*bal(?:ance)?\s*(?:in a/c|for a/c|of your a/c)?\s*(?:ending)?\s*[\w\d*x]+\s*(?:is|:)?\s*(?:rs\.?|inr|₹)?\s*[\d,.]+(?:\s*(?:as on|on)\s*[\w\d\s:-]+)?\.?$""", RegexOption.IGNORE_CASE),
        Regex("""\byour (?:account |a/c )?balance is (?:rs\.?|inr|₹)\s*[\d,.]+\.?$""", RegexOption.IGNORE_CASE),
        Regex("""\bbalance enquiry alert\b""", RegexOption.IGNORE_CASE),
        Regex("""\bclear bal(?:ance)? in your a/c\b""", RegexOption.IGNORE_CASE)
    )

    private val BALANCE_WORD_REGEX = Regex("""\b(?:bal|balance|limit)\b""", RegexOption.IGNORE_CASE)

    private val AMOUNT_PATTERNS = listOf(
        Regex("""(?:total\s*(?:amount)?|grand\s*total|net\s*amount|final\s*amount)\s*(?:debited|paid|spent|charged)?\s*[:\s-]*\s*(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£|aed|cad|aud|sgd)?\s*([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)""", RegexOption.IGNORE_CASE),
        Regex("""(?:debited|paid|spent|charged)\s+(?:by|for|with)?\s*(?:a\s+)?total\s*(?:amount)?\s*(?:of)?\s*(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£|aed|cad|aud|sgd)?\s*([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)""", RegexOption.IGNORE_CASE),
        Regex("""(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£|aed|cad|aud|sgd)\s*([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)""", RegexOption.IGNORE_CASE),
        Regex("""([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)\s*(?:inr|rs\.?|₹|usd|eur|gbp|aed|cad|aud|sgd)""", RegexOption.IGNORE_CASE),
        Regex("""(?:debited|credited|spent|withdrawn|paid|received|authorized|auth)\s+(?:by|for|with)?\s*(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£|aed|cad|aud|sgd)?\s*([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)""", RegexOption.IGNORE_CASE)
    )

    private val DEBIT_PATTERNS = listOf(
        Regex("""\b(?:debited|debited by|debited with|spent|withdrawn|deducted)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:transferred to|purchase of|purchase at|autopay executed|mandate debited)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:dr\.|dr)\b""", RegexOption.IGNORE_CASE),
        Regex("""\bpaid\s+(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£)?\s*[\d,.]+""", RegexOption.IGNORE_CASE),
        Regex("""\bsent\s+(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£)?\s*[\d,.]+""", RegexOption.IGNORE_CASE),
        Regex("""\bpaid\s+to\b""", RegexOption.IGNORE_CASE),
        Regex("""\bsent\s+to\b""", RegexOption.IGNORE_CASE),
        Regex("""\bcharged\b""", RegexOption.IGNORE_CASE),
        Regex("""\bcard\s+transaction\b""", RegexOption.IGNORE_CASE),
        Regex("""\bpos\s+(?:txn|transaction|debit)\b""", RegexOption.IGNORE_CASE),
        Regex("""\batm\s+w/d\b""", RegexOption.IGNORE_CASE),
        Regex("""\batm\s+withdrawal\b""", RegexOption.IGNORE_CASE),
        Regex("""\bcash\s+withdrawal\b""", RegexOption.IGNORE_CASE),
        Regex("""\bpayment\s+of\b""", RegexOption.IGNORE_CASE),
        Regex("""\bauthorized\s+for\b""", RegexOption.IGNORE_CASE),
        Regex("""\bauthorization\s+of\b""", RegexOption.IGNORE_CASE)
    )

    private val CREDIT_PATTERNS = listOf(
        Regex("""\b(?:credited|credited to|credited with|received|deposited|added to|refunded)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:cr\.|cr)\b""", RegexOption.IGNORE_CASE),
        Regex("""\breceived from\b""", RegexOption.IGNORE_CASE),
        Regex("""\bcashback credited\b""", RegexOption.IGNORE_CASE),
        Regex("""\bsent you\b""", RegexOption.IGNORE_CASE),
        Regex("""\bmoney deposited\b""", RegexOption.IGNORE_CASE),
        Regex("""\breceived\s+(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£)?\s*[\d,.]+""", RegexOption.IGNORE_CASE)
    )

    private val ACCOUNT_PATTERNS = listOf(
        Regex("""(?:a/c|acct|account|card|crd)\s*(?:no\.?|ending with|ending in|ending|\*+|x+|xx)?\s*[:.\s-]*([0-9]{4})\b""", RegexOption.IGNORE_CASE),
        Regex("""(?:\*+|x+|xx)([0-9]{4})\b""", RegexOption.IGNORE_CASE),
        Regex("""ending\s*(?:with|in)?\s*([0-9]{4})\b""", RegexOption.IGNORE_CASE),
        Regex("""card\s+([0-9]{4})\b""", RegexOption.IGNORE_CASE)
    )

    private val VPA_REGEX = Regex("""([a-zA-Z0-9.\-_]{2,}@[a-zA-Z0-9]{2,})""", RegexOption.IGNORE_CASE)

    private val DEBIT_MERCHANT_PATTERNS = listOf(
        Regex("""\bat\s+([A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|via|avl|bal|a/c|ref|tx|utr|\.|\,|$)|(?:\s*[.,]\s*$)|$)""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:to|towards)\s+([A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|via|avl|bal|a/c|ref|tx|utr|\.|\,|$)|(?:\s*[.,]\s*$)|$)""", RegexOption.IGNORE_CASE),
        Regex("""paid\s+to\s+([A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|ref|via|\.|\,|$)|(?:\s*[.,]\s*$)|$)""", RegexOption.IGNORE_CASE),
        Regex("""for\s+(?:order\s+at\s+)?([A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:using|on|dated|ref|via|\.|\,|$)|(?:\s*[.,]\s*$)|$)""", RegexOption.IGNORE_CASE),
        Regex(""";\s*([A-Za-z0-9\s&.'\-]{2,30}?)\s+credited""", RegexOption.IGNORE_CASE),
        Regex("""UPI/(?:(?:P2M|P2P)/)?(?:[0-9]+/)?([A-Za-z][A-Za-z0-9\s&.'\-]{2,35}?)(?:/|\s+(?:on|ref|avl|bal)|\.|$)""", RegexOption.IGNORE_CASE),
        Regex("""info[:\s]+([A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|ref|\.|\,|$)|(?:\s*[.,]\s*$)|$)""", RegexOption.IGNORE_CASE)
    )

    private val CREDIT_MERCHANT_PATTERNS = listOf(
        Regex("""\bfrom\s+(?!(?:a/c|acct|account|card|hdfc|sbi|icici|axis|kotak|pnb|bob|canara|idfc|yes|indusind|paytm|phonepe))\s*([A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|via|avl|bal|a/c|ref|by|\.|\,|$))""", RegexOption.IGNORE_CASE),
        Regex("""^([A-Za-z0-9\s&.'\-]{2,30}?)\s+sent\s+you\b""", RegexOption.IGNORE_CASE),
        Regex("""UPI/[0-9]+/([A-Za-z][A-Za-z0-9\s&.'\-]{2,35}?)/""", RegexOption.IGNORE_CASE),
        Regex("""by\s+(?:UPI\s*(?:transfer\s*)?)?(?:ref\s*[\w\d]+\s*)?(?:from\s+)?([A-Za-z][A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|via|avl|bal|a/c|ref|\.|\,|$))""", RegexOption.IGNORE_CASE),
        Regex("""\bby\s+(?!(?:rs\.?|inr|₹|\d|upi))\s*([A-Za-z][A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|via|avl|bal|a/c|ref|\.|\,|$))""", RegexOption.IGNORE_CASE)
    )

    private val REF_PATTERNS = listOf(
        Regex("""(?:ref\s*(?:no\.?)?|rrn|utr|txn\s*(?:id)?)\s*[:\s#]*([A-Za-z0-9]{6,22})""", RegexOption.IGNORE_CASE),
        Regex("""UPI/(?:[A-Za-z0-9]+/)?([0-9]{12})/""", RegexOption.IGNORE_CASE)
    )

    private val BANK_NAMES_REGEX = Regex(
        """^(?:your\s+)?(?:hdfc(?:\s*bank)?|state\s*bank(?:\s*of\s*india)?|sbi|icici(?:\s*bank)?|axis(?:\s*bank)?|kotak(?:\s*mahindra)?(?:\s*bank)?|pnb|punjab\s*national\s*bank|bank\s*of\s*baroda|bob|canara(?:\s*bank)?|idfc(?:\s*first)?(?:\s*bank)?|yes(?:\s*bank)?|indusind(?:\s*bank)?|paytm(?:\s*payments)?(?:\s*bank)?|phonepe|google(?:\s*pay)?|gpay|amazon(?:\s*pay)?)(?:\s*a/c|\s*account)?$""",
        RegexOption.IGNORE_CASE
    )

    private val LEADING_NOISE_REGEX = Regex("""^(?:to|at|towards|from|info:?|paid to|sent to)\s+""", RegexOption.IGNORE_CASE)
    private val TRAILING_NOISE_REGEX = Regex("""\s+(?:on|dated|ref|using|via|avl|bal|a/c|acct|txn|upi|vpa|no|id|ending)\b.*$""", RegexOption.IGNORE_CASE)
    private val TRAILING_PUNCT_REGEX = Regex("""[/\\,.\-:]+$""")
    private val ENCLOSING_QUOTES_REGEX = Regex("""^["'(\[{]+|[)"'\]}]+$""")
    private val DIGITS_ONLY_REGEX = Regex("""^\d+$""")
    private val AMOUNT_ONLY_REGEX = Regex("""^(?:rs\.?|inr|₹)?\s*[\d,.]+(?:\s*(?:inr|rs\.?|₹))?$""", RegexOption.IGNORE_CASE)
    private val GENERIC_NOISE_REGEX = Regex("""^(?:your|a/c|account|card|bank|upi|via|ref|no)$""", RegexOption.IGNORE_CASE)

    private val CATEGORY_RULES: List<Pair<String, List<String>>> = listOf(
        "cat_food" to listOf(
            "swiggy", "zomato", "mcdonalds", "kfc", "starbucks", "burger king",
            "dominos", "pizza", "restaurant", "cafe", "dining", "chai", "tea",
            "baker", "eats", "biryani", "sweet", "food", "barbeque", "haldiram"
        ),
        "cat_transport" to listOf(
            "uber", "ola", "rapido", "metro", "irctc", "railway", "redbus",
            "makemytrip", "flight", "indigo", "petrol", "hpcl", "bpcl", "shell",
            "fuel", "indian oil", "fastag", "toll", "auto", "cab"
        ),
        "cat_shopping" to listOf(
            "amazon", "flipkart", "myntra", "ajio", "meesho", "zara", "h&m",
            "reliancedigital", "croma", "supermarket", "mart", "store", "retail",
            "blinkit", "zepto", "instamart", "bigbasket", "dmart", "reliance fresh"
        ),
        "cat_utilities" to listOf(
            "electricity", "bescom", "water", "bill", "tatapower", "gas",
            "indane", "piped", "broadband", "airtel broadband", "act fibernet"
        ),
        "cat_recharge" to listOf(
            "recharge", "prepaid", "dth", "tata play", "dishtv", "airtel prepaid",
            "jio prepaid", "vi recharge", "mobile recharge"
        ),
        "cat_health" to listOf(
            "apollo", "pharmeasy", "medplus", "1mg", "practo", "hospital",
            "clinic", "diagnostic", "pharmacy", "chemist", "doctor", "dental"
        ),
        "cat_entertainment" to listOf(
            "netflix", "spotify", "hotstar", "bookmyshow", "pvr", "inox",
            "prime video", "youtube", "disney", "movie", "cinema", "game"
        ),
        "cat_study" to listOf(
            "coursera", "udemy", "books", "kindle", "college", "fees",
            "tuition", "class", "school", "exam", "coaching"
        ),
        "cat_rent" to listOf("rent", "nobroker", "housing", "landlord", "society maintenance"),
        "cat_gym" to listOf("gym", "cult.fit", "fitness", "gold gym", "workout"),
        "cat_coffee" to listOf("starbucks", "third wave", "blue tokai", "ccd", "cafe coffee day", "costa coffee")
    )

    fun concatenatePduBodies(parts: List<String?>): String {
        return parts.joinToString(separator = "") { it ?: "" }.trim()
    }

    fun hashSms(sender: String, body: String, dateMs: Long): String {
        val normSender = sender.trim().lowercase(Locale.US)
        val normBody = body.trim().replace(Regex("""\s+"""), " ")
        val normDate = (dateMs / 1000L) * 1000L
        val input = "$normSender|$normBody|$normDate"

        var h1 = 0x811c9dc5.toInt()
        var h2 = 0x84222325.toInt()

        for (i in input.indices) {
            val code = input[i].code
            h1 = (h1 xor code) * 0x01000193
            h2 = (h2 xor code) * 0x5bd1e995
        }

        return String.format(Locale.US, "%08x%08x", h1, h2)
    }

    fun extractDateFromSms(body: String, fallbackTimestamp: Long): Long {
        try {
            val match = DATE_REGEX.find(body) ?: return fallbackTimestamp
            val day = match.groupValues[1].toIntOrNull() ?: return fallbackTimestamp
            val rawMonth = match.groupValues[2].lowercase(Locale.US)
            var year = match.groupValues[3].toIntOrNull() ?: return fallbackTimestamp
            if (year < 100) year += 2000

            val month = MONTH_MAP[rawMonth] ?: ((rawMonth.toIntOrNull() ?: 0) - 1)
            val hours = match.groupValues[4].toIntOrNull() ?: 12
            val minutes = match.groupValues[5].toIntOrNull() ?: 0
            val seconds = match.groupValues[6].toIntOrNull() ?: 0

            if (month in 0..11 && day in 1..31) {
                val cal = Calendar.getInstance()
                cal.clear()
                cal.set(year, month, day, hours, minutes, seconds)
                cal.set(Calendar.MILLISECOND, 0)
                return cal.timeInMillis
            }
        } catch (_: Throwable) {
            // Fallback to SMS timestamp
        }
        return fallbackTimestamp
    }

    fun cleanMerchant(merchant: String?): String? {
        if (merchant.isNullOrBlank()) return null

        var cleaned = merchant.trim()
        cleaned = LEADING_NOISE_REGEX.replace(cleaned, "")
        cleaned = TRAILING_NOISE_REGEX.replace(cleaned, "")
        cleaned = TRAILING_PUNCT_REGEX.replace(cleaned, "").trim()
        cleaned = ENCLOSING_QUOTES_REGEX.replace(cleaned, "").trim()

        if (
            cleaned.length < 2 ||
            DIGITS_ONLY_REGEX.matches(cleaned) ||
            AMOUNT_ONLY_REGEX.matches(cleaned) ||
            GENERIC_NOISE_REGEX.matches(cleaned) ||
            BANK_NAMES_REGEX.matches(cleaned)
        ) {
            return null
        }

        return cleaned
    }

    fun inferCategory(merchant: String?, rawBody: String): String {
        val text = "${merchant ?: ""} $rawBody".lowercase(Locale.US)
        if (text.contains("swiggy instamart")) {
            return "cat_shopping"
        }
        for ((categoryId, keywords) in CATEGORY_RULES) {
            if (keywords.any { text.contains(it) }) {
                return categoryId
            }
        }
        return "cat_other"
    }

    fun parseTransactionalSms(
        rawSender: String,
        rawBody: String,
        fallbackTimestamp: Long,
        queueId: String = UUID.randomUUID().toString()
    ): ParsedSmsMetadata? {
        val sender = rawSender.trim().ifEmpty { "UNKNOWN" }
        val body = rawBody.trim()
        if (body.isEmpty()) return null

        if (OTP_PATTERNS.any { it.containsMatchIn(body) }) return null
        if (PROMO_PATTERNS.any { it.containsMatchIn(body) }) return null
        if (EMI_ANNOUNCEMENT_PATTERNS.any { it.containsMatchIn(body) }) return null
        if (FAILED_OR_REVERSAL_PATTERNS.any { it.containsMatchIn(body) }) return null

        val isDebit = DEBIT_PATTERNS.any { it.containsMatchIn(body) }
        val isCredit = CREDIT_PATTERNS.any { it.containsMatchIn(body) }

        val isBalanceOnly = BALANCE_ONLY_PATTERNS.any { it.containsMatchIn(body) } ||
            (!isDebit && !isCredit && BALANCE_WORD_REGEX.containsMatchIn(body))
        if (isBalanceOnly) return null
        if (!isDebit && !isCredit) return null

        var amount = 0.0
        for (pattern in AMOUNT_PATTERNS) {
            val match = pattern.find(body)
            val numStr = match?.groupValues?.getOrNull(1)?.replace(",", "")
            val parsed = numStr?.toDoubleOrNull()
            if (parsed != null && parsed > 0.0) {
                amount = parsed
                break
            }
        }
        if (amount <= 0.0) return null

        val direction = if (isCredit && !isDebit) "credit" else if (isDebit) "debit" else "credit"

        var accountLast4: String? = null
        for (pattern in ACCOUNT_PATTERNS) {
            val match = pattern.find(body)
            val last4 = match?.groupValues?.getOrNull(1)
            if (!last4.isNullOrEmpty()) {
                accountLast4 = last4
                break
            }
        }

        var merchant: String? = VPA_REGEX.find(body)?.groupValues?.getOrNull(1)
        val patternsToTry = if (direction == "credit") {
            CREDIT_MERCHANT_PATTERNS + DEBIT_MERCHANT_PATTERNS
        } else {
            DEBIT_MERCHANT_PATTERNS + CREDIT_MERCHANT_PATTERNS
        }

        if (merchant == null) {
            for (pattern in patternsToTry) {
                val rawCandidate = pattern.find(body)?.groupValues?.getOrNull(1)
                val candidate = cleanMerchant(rawCandidate)
                if (candidate != null) {
                    merchant = candidate
                    break
                }
            }
        }

        if (merchant != null && merchant.contains("@")) {
            for (pattern in patternsToTry) {
                val rawCandidate = pattern.find(body)?.groupValues?.getOrNull(1)
                val candidate = cleanMerchant(rawCandidate)
                if (candidate != null && !candidate.contains("@")) {
                    merchant = candidate
                    break
                }
            }
        }

        merchant = cleanMerchant(merchant)

        var referenceNumber: String? = null
        for (pattern in REF_PATTERNS) {
            val ref = pattern.find(body)?.groupValues?.getOrNull(1)
            if (!ref.isNullOrEmpty()) {
                referenceNumber = ref
                break
            }
        }

        val parsedDate = extractDateFromSms(body, fallbackTimestamp)
        val hash = hashSms(sender, body, parsedDate)
        val categoryHint = inferCategory(merchant, body)

        return ParsedSmsMetadata(
            queueId = queueId,
            hash = hash,
            sender = sender,
            amount = amount,
            direction = direction,
            merchant = merchant,
            accountLast4 = accountLast4 ?: "",
            timestamp = parsedDate,
            category = categoryHint,
            referenceNumber = referenceNumber
        )
    }

    fun deduplicateAndBoundQueue(
        existing: List<ParsedSmsMetadata>,
        incoming: List<ParsedSmsMetadata>,
        maxSize: Int = MAX_QUEUE_SIZE
    ): List<ParsedSmsMetadata> {
        val merged = ArrayList<ParsedSmsMetadata>(existing.size + incoming.size)
        val seenHashes = HashSet<String>(existing.size + incoming.size)
        for (item in existing) {
            if (item.hash.isEmpty() || seenHashes.add(item.hash)) {
                merged.add(item)
            }
        }
        for (item in incoming) {
            if (item.hash.isEmpty() || seenHashes.add(item.hash)) {
                merged.add(item)
            }
        }
        return if (merged.size > maxSize) {
            merged.subList(merged.size - maxSize, merged.size)
        } else {
            merged
        }
    }

    fun hasNoRawTextKeys(keys: Set<String>): Boolean {
        return keys.none { it in FORBIDDEN_QUEUE_KEYS }
    }
}
