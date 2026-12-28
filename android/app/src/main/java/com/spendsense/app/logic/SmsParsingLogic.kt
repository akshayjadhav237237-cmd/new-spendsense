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
        val referenceNumber: String?,
        /** ISO code, or null when the message shows no currency. */
        val currency: String? = null,
        /** True when it must not be added without asking. */
        val needsReview: Boolean = true
    ) {
        fun toSanitizedKeySet(): Set<String> {
            val keys = mutableSetOf(
                "queue_id", "hash", "sender", "amount", "direction",
                "last4", "account_last4", "timestamp", "date", "category",
                "received_at", "needs_review"
            )
            if (merchant != null) keys.add("merchant")
            if (referenceNumber != null) keys.add("referenceNumber")
            if (currency != null) keys.add("currency")
            return keys
        }
    }

    private val MONTH_MAP = mapOf(
        "jan" to 0, "feb" to 1, "mar" to 2, "apr" to 3,
        "may" to 4, "jun" to 5, "jul" to 6, "aug" to 7,
        "sep" to 8, "oct" to 9, "nov" to 10, "dec" to 11
    )

    // The patterns below are exact copies of parser/patterns.ts and parser/smsParser.ts.
    // Change both files together; smsAuditRegressions.test.ts fails if they differ.

    private val PERSONAL_SENDER_REGEX = Regex("""^\+?\d{10,13}$""", RegexOption.IGNORE_CASE)

    private val TRUSTED_SENDER_REGEX = Regex("""(?:HDFC|SBI|SBM|ICICI|AXIS|KOTAK|KKBK|PNB|BOB|BARODB|CANBNK|CANARA|CNRB|IDFC|YESBNK|YESBK|INDUS|PAYTM|PYTM|PHONEPE|PHNPE|GPAY|GOOG|AMZPAY|AMAZNP|UNIONB|IDBI|FEDBNK|INDBNK|IOBCHN|UCOBNK|CENTBK|BOIIND|MAHABK|RBLBNK|AUBANK|DBSBNK|HSBC|CITI|AMEX)""", RegexOption.IGNORE_CASE)

    private val PROMO_SENDER_REGEX = Regex("""^[a-z]{2}-[a-z0-9]+-p$""", RegexOption.IGNORE_CASE)

    private val HELP_TEXT_REGEX = Regex("""\b(?:not (?:you|u|done by you|initiated by you)\b|if (?:not|this was not|you did not|you have not)\b|(?:do not|don't|never) share\b|(?:sms|send) block|(?:pls |please )?call (?:on |us )?\+?\d|to (?:report|dispute|block)\b|for (?:help|dispute|queries)\b)""", RegexOption.IGNORE_CASE)

    private val ISO_DATE_REGEX = Regex("""\b(20\d{2})-(\d{1,2})-(\d{1,2})(?:[T\s:,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?""", RegexOption.IGNORE_CASE)

    private val DMY_DATE_REGEX = Regex("""\b(\d{1,2})(?:[-/](\d{1,2})[-/]|[-/ ]?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-/ ,]{0,2})(\d{4}|\d{2})\b(?:[\s,:]+(?:at\s+)?(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([ap])\.?m\b)?)?""", RegexOption.IGNORE_CASE)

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

    private val OTP_CODE_PATTERNS = listOf(
        Regex("""\b(?:otp|code|passcode|password|pin)\b\s*(?:is|:|-|=)?\s*\d{4,8}\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:otp|code|passcode|password|pin)\b[^.]{0,80}?\bis\s*:?\s*\d{4,8}\b""", RegexOption.IGNORE_CASE),
        Regex("""\b\d{4,8}\b\s*(?:is|as|-)\b[^.]{0,40}\b(?:otp|code|passcode|password|pin)\b""", RegexOption.IGNORE_CASE)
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
        Regex("""\b(?:is due for payment|reminder: emi of)\b""", RegexOption.IGNORE_CASE)
    )

    private val FUTURE_DEBIT_REGEX = Regex("""\b(?:will|shall|would|may|can|must|should|to|yet to)\s+(?:also\s+|now\s+)?(?:be|get)\s+(?:auto[\s-]*)?(?:debited|deducted|charged|paid|withdrawn|collected|presented)\b|\b(?:will|shall)\s+(?:auto[\s-]*)?(?:debit|deduct|charge)\b""", RegexOption.IGNORE_CASE)

    private val FUTURE_CREDIT_REGEX = Regex("""\b(?:will|shall|would|may|to)\s+(?:also\s+)?(?:be|get)\s+(?:auto[\s-]*)?(?:refunded|credited|reversed|received|returned|deposited)\b""", RegexOption.IGNORE_CASE)

    private val NOTICE_PATTERNS = listOf(
        Regex("""\b(?:will|shall|would|may|can|must|should|to|yet to)\s+(?:also\s+|now\s+)?(?:be|get)\s+(?:auto[\s-]*)?(?:debited|deducted|charged|paid|withdrawn|collected|presented)\b|\b(?:will|shall)\s+(?:auto[\s-]*)?(?:debit|deduct|charge)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:total|min|minimum|amount|amt|payment|bill|balance)\s*(?:amount|amt)?\s*(?:is\s+)?due\b""", RegexOption.IGNORE_CASE),
        Regex("""\bdue (?:date|by|on)\b""", RegexOption.IGNORE_CASE),
        Regex("""\bstatement\b.{0,60}\b(?:generated|ready|available|sent|e-?mailed)\b""", RegexOption.IGNORE_CASE),
        Regex("""\bbill\b.{0,60}\b(?:generated|is ready)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:maintain|ensure|keep)\b.{0,30}\b(?:balance|funds?|funded)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:has|have|is|are) request(?:ed|ing)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:collect|payment|money) request\b""", RegexOption.IGNORE_CASE),
        Regex("""\brequest(?:ed|ing)?\s+(?:money|payment|rs|inr|of)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:mandate|auto\s?pay|standing instruction|e-?nach)\b.{0,80}\b(?:created|registered|set\s?up|activated|approved|revoked|paused|modified|scheduled)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:set\s?up|created|registered|activated)\b.{0,40}\b(?:mandate|auto\s?pay|standing instruction|e-?nach)\b""", RegexOption.IGNORE_CASE)
    )

    private val FAILED_OR_REVERSAL_PATTERNS = listOf(
        Regex("""\b(?:declined|unsuccessful|failed|cancelled|rejected)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:transaction failed|payment failed|could not be processed)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:declined due to|insufficient funds|limit exceeded)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:reversal of|reversed|refund initiated for failed|technical issue at bank)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:mandate failed|autopay failed)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:not|un)[\s-]*(?:been\s+)?(?:successful|processed|completed|debited|charged|honou?red|authori[sz]ed)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:could not|couldn't|cannot|can't|unable to|was not able to)\s+(?:be\s+)?(?:complete|process|debit|pay)""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:timed out|bounced|returned unpaid|dishonou?red)\b""", RegexOption.IGNORE_CASE)
    )

    private val BALANCE_ONLY_PATTERNS = listOf(
        Regex("""^(?:dear customer,?\s*)?(?:avail(?:able)?|clear|current)?\s*bal(?:ance)?\s*(?:in a/c|for a/c|of your a/c)?\s*(?:ending)?\s*[\w\d*x]+\s*(?:is|:)?\s*(?:rs\.?|inr|₹)?\s*[\d,.]+(?:\s*(?:as on|on)\s*[\w\d\s:-]+)?\.?$""", RegexOption.IGNORE_CASE),
        Regex("""\byour (?:account |a/c )?balance is (?:rs\.?|inr|₹)\s*[\d,.]+\.?$""", RegexOption.IGNORE_CASE),
        Regex("""\bbalance enquiry alert\b""", RegexOption.IGNORE_CASE),
        Regex("""\bclear bal(?:ance)? in your a/c\b""", RegexOption.IGNORE_CASE)
    )

    private val TOTAL_AMOUNT_PATTERNS = listOf(
        Regex("""\b(?:total\s*(?:amount)?|grand\s*total|net\s*amount|final\s*amount)\s*(?:debited|paid|spent|charged)?\s*[:\s-]*\s*(rs\.?|inr|₹|usd|us\$|\$|eur|€|gbp|£|aed|cad|aud|sgd|jpy|¥|thb|myr|idr|chf|nzd|hkd|cny|lkr|npr|sar|qar|omr|kwd|bhd|krw|vnd|zar)\s*([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:debited|paid|spent|charged)\s+(?:by|for|with)?\s*(?:a\s+)?total\s*(?:amount)?\s*(?:of)?\s*(rs\.?|inr|₹|usd|us\$|\$|eur|€|gbp|£|aed|cad|aud|sgd|jpy|¥|thb|myr|idr|chf|nzd|hkd|cny|lkr|npr|sar|qar|omr|kwd|bhd|krw|vnd|zar)\s*([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)""", RegexOption.IGNORE_CASE)
    )

    private val CURRENCY_AMOUNT_REGEX = Regex("""(?:^|[^a-z])(rs\.?|inr|₹|usd|us\$|\$|eur|€|gbp|£|aed|cad|aud|sgd|jpy|¥|thb|myr|idr|chf|nzd|hkd|cny|lkr|npr|sar|qar|omr|kwd|bhd|krw|vnd|zar)[\s:.]*([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)""", RegexOption.IGNORE_CASE)

    private val AMOUNT_CURRENCY_REGEX = Regex("""\b([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)\s*(rs|inr|₹|usd|\$|eur|€|gbp|£|aed|cad|aud|sgd|jpy|¥|thb|myr|idr|chf|nzd|hkd|cny|lkr|npr|sar|qar|omr|kwd|bhd|krw|vnd|zar)(?![a-z])""", RegexOption.IGNORE_CASE)

    private val BARE_AMOUNT_REGEX = Regex("""\b(?:debited|credited|spent|withdrawn|deducted|paid|received|sent)\s+(?:by|for|with|of)?\s*([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)(?![0-9,/:*x-])""", RegexOption.IGNORE_CASE)

    private val BALANCE_BEFORE_REGEX = Regex("""(?:\b(?:avl|avbl|aval|avail|tot)?(?:bal|balance|limit|lmt|outstanding|due)|\b(?:avl|avbl|avlbl|avail|available)\.? am(?:oun)?t)\b[^0-9]*(?:[x*]+[0-9]{3,4}[^0-9]*)?$""", RegexOption.IGNORE_CASE)

    private val HARD_DEBIT_REGEX = Regex("""\b(?:debited|spent|withdrawn|deducted|charged|autopay executed)\b|\bdr\.? from\b|\ba debit (?:by|of)\b|\bdebit (?:of )?(?:rs\.?|inr|₹)|\btransferred (?:to (?!you)|from (?:your|a/c|ac|acct))|\b(?:paid|sent)\s+(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£)?\s*[0-9]|\b(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£)\s*[0-9][0-9,.]*\s+(?:(?:has been|have been|was|is)\s+)?(?:successfully\s+)?(?:paid|sent)\b(?! (?:to )?you| by (?!you\b|upi|card|debit|credit|net|neft|imps|cheque))|\bpaid\s+(?:successfully\s+)?to (?!you)""", RegexOption.IGNORE_CASE)

    private val WEAK_DEBIT_PATTERNS = listOf(
        Regex("""\b(?:dr\.|dr)\b""", RegexOption.IGNORE_CASE),
        Regex("""\bsent\s+to\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:payment|purchase|transaction|txn|authori[sz]ation)\s+(?:of|for|at)\b""", RegexOption.IGNORE_CASE),
        Regex("""\bcard\s+transaction\b""", RegexOption.IGNORE_CASE),
        Regex("""\bpos\s+(?:txn|transaction|debit)\b""", RegexOption.IGNORE_CASE),
        Regex("""\batm\s+w/d\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:atm|cash)\s+withdrawal\b""", RegexOption.IGNORE_CASE),
        Regex("""\bauthori[sz]ed\s+for\b""", RegexOption.IGNORE_CASE),
        Regex("""\bused (?:for|at)\b""", RegexOption.IGNORE_CASE)
    )

    private val CREDIT_REGEX = Regex("""\b(?:credited|received|deposited|added to|refunded|sent you|paid you|paid to you|transferred to you(?:r)?)\b|\b(?:cr\.|cr)\b|\ba credit (?:by|of)\b|\bhas credit\b|\bcredit (?:of )?(?:rs\.?|inr|₹)|\b(?:paid|sent) by .{1,40}? to you""", RegexOption.IGNORE_CASE)

    private val CREDIT_TO_YOU_REGEX = Regex("""\b(?:credited (?:to|in|into) (?:your|a/c|ac |acct|account|hdfc|sbi|icici|axis|kotak)|sent you|paid (?:to )?you|transferred to you|you(?:'ve| have) received|received (?:rs|inr|₹))""", RegexOption.IGNORE_CASE)

    private val REFUND_REGEX = Regex("""\brefund(?:ed)?\b.{0,120}\b(?:credited|received|processed|added)\b|\b(?:credited|received)\b.{0,80}\brefund\b|\bcredited back\b|\brefunded\b""", RegexOption.IGNORE_CASE)

    private val COMPLETED_DEBIT_PATTERNS = listOf(
        Regex("""(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£|aed|cad|aud|sgd)\s*[0-9][0-9,.]*\s+(?:(?:has been|have been|was|is)\s+)?(?:successfully\s+)?(?:debited|spent|withdrawn|deducted|charged|paid|sent)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:debited|spent|withdrawn|deducted|charged|paid|sent)\s*(?:by|for|with|of)?\s*(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£|aed|cad|aud|sgd)\s*[0-9]""", RegexOption.IGNORE_CASE),
        Regex("""\bdebited by [0-9]""", RegexOption.IGNORE_CASE),
        Regex("""(?:rs\.?|inr|₹)\s*[0-9][0-9,.]*\s+dr\.? from\b""", RegexOption.IGNORE_CASE)
    )

    private val REVIEW_PATTERNS = listOf(
        Regex("""\b(?:atm|cash)\b.{0,20}\b(?:withdrawal|w/d|wdl)\b|\bwithdrawn\b""", RegexOption.IGNORE_CASE),
        Regex("""\bcredit\s*card\s*(?:bill|payment|dues)\b|\bcard\s*bill\b|\bcred\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:own account|self transfer|to self|fixed deposit|recurring deposit|add(?:ed)? money|wallet (?:load|top))\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:pending|initiated|processing|in process|under process|on hold|blocked|pre-?auth|authori[sz]ed|authori[sz]ation)\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:every|each|per|earn(?:ed)?|points|up\s?to|offer|voucher|cashback|win|(?:if|when|once) you|did you)\b|\?""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:this|last|current|previous) (?:month|week|year|quarter|cycle)\b|\b(?:so far|monthly|weekly|summary|spends?)\b|\btotal spent\b""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:credited|transferred) to (?:a/c|ac|acct|account|beneficiary)\b""", RegexOption.IGNORE_CASE)
    )

    private val ACCOUNT_PATTERNS = listOf(
        Regex("""(?:a/c|\bac|acct|account|card|crd)\s*(?:no\.?|ending with|ending in|ending)?\s*[:\.\s-]*(?:\*+|x+)?[\s-]*[0-9]{0,14}([0-9]{4})\b""", RegexOption.IGNORE_CASE),
        Regex("""(?:\*+|x+)([0-9]{4})\b""", RegexOption.IGNORE_CASE),
        Regex("""ending\s*(?:with|in)?\s*(?:\*+|x+)?([0-9]{4})\b""", RegexOption.IGNORE_CASE)
    )

    private val HAS_ACCOUNT_REGEX = Regex("""(?:a/c|\bac|acct|account|card)\b[^0-9]{0,24}[0-9]{3,}""", RegexOption.IGNORE_CASE)

    private val VPA_REGEX = Regex("""([a-zA-Z0-9.\-_]{2,}@[a-zA-Z0-9]{2,})""", RegexOption.IGNORE_CASE)

    private val DEBIT_MERCHANT_PATTERNS = listOf(
        Regex("""\bat\s+([A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|via|avl|avbl|avail|available|bal|balance|updated|a/c|ac|acct|from|ref|refno|reference|rrn|utr|txn|tx|upi|info|thank|dear|as|(?:in|to) (?:your|you|a/c|ac|acct))\b|\s*[,;:(/|]|\s*\.?\s*$)""", RegexOption.IGNORE_CASE),
        Regex("""\b(?:to|towards)\s+([A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|via|avl|avbl|avail|available|bal|balance|updated|a/c|ac|acct|from|ref|refno|reference|rrn|utr|txn|tx|upi|info|thank|dear|as|(?:in|to) (?:your|you|a/c|ac|acct))\b|\s*[,;:(/|]|\s*\.?\s*$)""", RegexOption.IGNORE_CASE),
        Regex("""[0-9]\s+on\s+([A-Za-z][A-Za-z0-9\s&.'\-]{1,34}?)(?=\s+(?:on|dated|using|via|avl|avbl|avail|available|bal|balance|updated|a/c|ac|acct|from|ref|refno|reference|rrn|utr|txn|tx|upi|info|thank|dear|as|(?:in|to) (?:your|you|a/c|ac|acct))\b|\s*[,;:(/|]|\s*\.?\s*$)""", RegexOption.IGNORE_CASE),
        Regex("""\bfor\s+(?:order\s+at\s+)?([A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|via|avl|avbl|avail|available|bal|balance|updated|a/c|ac|acct|from|ref|refno|reference|rrn|utr|txn|tx|upi|info|thank|dear|as|(?:in|to) (?:your|you|a/c|ac|acct))\b|\s*[,;:(/|]|\s*\.?\s*$)""", RegexOption.IGNORE_CASE),
        Regex(""";\s*([A-Za-z0-9\s&.'\-]{2,30}?)\s+credited""", RegexOption.IGNORE_CASE),
        Regex("""UPI[/-](?:(?:P2M|P2P|P2A)[/-])?(?:[0-9]+[/-])?([A-Za-z][A-Za-z0-9\s&.'\-]{2,35}?)(?:/|\s+(?:on|ref|avl|bal)\b|\.|$)""", RegexOption.IGNORE_CASE),
        Regex("""\binfo[:\s]+([A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|via|avl|avbl|avail|available|bal|balance|updated|a/c|ac|acct|from|ref|refno|reference|rrn|utr|txn|tx|upi|info|thank|dear|as|(?:in|to) (?:your|you|a/c|ac|acct))\b|\s*[,;:(/|]|\s*\.?\s*$)""", RegexOption.IGNORE_CASE)
    )

    private val CREDIT_MERCHANT_PATTERNS = listOf(
        Regex("""\bfrom\s+(?!(?:a/c|acct|account|card|hdfc|sbi|icici|axis|kotak|pnb|bob|canara|idfc|yes|indusind|paytm|phonepe)\b)([A-Za-z0-9\s&.'\-]{2,35}?)(?:(?=\s+by\b)|(?=\s+(?:on|dated|using|via|avl|avbl|avail|available|bal|balance|updated|a/c|ac|acct|from|ref|refno|reference|rrn|utr|txn|tx|upi|info|thank|dear|as|(?:in|to) (?:your|you|a/c|ac|acct))\b|\s*[,;:(/|]|\s*\.?\s*$))""", RegexOption.IGNORE_CASE),
        Regex("""^([A-Za-z0-9\s&.'\-]{2,30}?)\s+(?:sent|paid)\s+you\b""", RegexOption.IGNORE_CASE),
        Regex("""UPI/[0-9]+/([A-Za-z][A-Za-z0-9\s&.'\-]{2,35}?)/""", RegexOption.IGNORE_CASE),
        Regex("""\bby\s+(?:UPI\s*(?:transfer\s*)?)?(?:ref\s*[\w\d]+\s*)?(?:from\s+)?([A-Za-z][A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|via|avl|avbl|avail|available|bal|balance|updated|a/c|ac|acct|from|ref|refno|reference|rrn|utr|txn|tx|upi|info|thank|dear|as|(?:in|to) (?:your|you|a/c|ac|acct))\b|\s*[,;:(/|]|\s*\.?\s*$)""", RegexOption.IGNORE_CASE)
    )

    private val REF_PATTERNS = listOf(
        Regex("""\b(?:ref(?:erence)?|rrn|utr|txn|transaction)(?:\s*(?:number|num|no|id))?\b[\s.:#-]*((?=[A-Za-z]*[0-9])[A-Za-z0-9]{6,22})\b""", RegexOption.IGNORE_CASE),
        Regex("""\bUPI[/:\s-]+(?:(?:P2M|P2P|P2A)[/-])?([0-9]{12})\b""", RegexOption.IGNORE_CASE)
    )

    private val BANK_NAMES_REGEX = Regex("""^(?:your\s+)?(?:hdfc(?:\s*bank)?|state\s*bank(?:\s*of\s*india)?|sbi|icici(?:\s*bank)?|axis(?:\s*bank)?|kotak(?:\s*mahindra)?(?:\s*bank)?|pnb|punjab\s*national\s*bank|bank\s*of\s*baroda|bob|canara(?:\s*bank)?|idfc(?:\s*first)?(?:\s*bank)?|yes(?:\s*bank)?|indusind(?:\s*bank)?|paytm(?:\s*payments)?(?:\s*bank)?|phonepe|google(?:\s*pay)?|gpay|amazon(?:\s*pay)?)(?:\s*a/c|\s*account|\s*(?:(?:credit|debit)\s*)?card.*)?$""", RegexOption.IGNORE_CASE)

    private val GENERIC_MERCHANT_REGEX = Regex("""^(?:(?:your|the|a|an|any|our)\b.*|rs|inr|clearing|transfer\b.*|a/c.*|acct.*|account.*|card.*|bank|upi|vpa|via|ref|no|you|me|merchant|order|payment|purchase|(?:upi\s+)?(?:txn|transaction).*|.*\b(?:credit|debit) card)$""", RegexOption.IGNORE_CASE)

    private val BANK_WORD_REGEX = Regex("""\bbank\b""", RegexOption.IGNORE_CASE)
    private val HAS_LETTER_REGEX = Regex("""[a-z]""", RegexOption.IGNORE_CASE)
    private val SENDER_PUNCT_REGEX = Regex("""[\s()-]""")
    private val WHITESPACE_REGEX = Regex("""\s+""")
    private const val DAY_MS = 24L * 60L * 60L * 1000L

    private val LEADING_NOISE_REGEX = Regex("""^(?:to|at|towards|from|info:?|paid to|sent to)\s+""", RegexOption.IGNORE_CASE)
    private val TRAILING_NOISE_REGEX = Regex("""\s+(?:on|dated|ref|using|via|avl|bal|a/c|acct|txn|upi|vpa|no|id|ending)\b.*$""", RegexOption.IGNORE_CASE)
    private val TRAILING_PUNCT_REGEX = Regex("""[/\\,.\-:]+$""")
    private val ENCLOSING_QUOTES_REGEX = Regex("""^["'(\[{]+|[)"'\]}]+$""")
    private val DIGITS_ONLY_REGEX = Regex("""^\d+$""")
    private val AMOUNT_ONLY_REGEX = Regex("""^(?:rs\.?|inr|₹)?\s*[\d,.]+(?:\s*(?:inr|rs\.?|₹))?$""", RegexOption.IGNORE_CASE)
    private val NEXT_SENTENCE_REGEX = Regex("""^(?!mrs\.)(.*?[A-Za-z0-9]{3,})\.\s.*$""", RegexOption.IGNORE_CASE)

    private val CATEGORY_RULES: List<Pair<String, List<String>>> = listOf(
        "cat_food" to listOf(
            "swiggy", "zomato", "mcdonalds", "kfc", "burger king",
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

    /**
     * When the payment happened. A full date and time in the text wins. With a date but
     * no time, the time the SMS was sent is used if it was sent that day, else noon.
     * Dates that can't be the payment date (a due date, an offer's end date) are ignored.
     */
    fun extractDateFromSms(body: String, fallbackTimestamp: Long): Long {
        val found = findDateInSms(body) ?: return fallbackTimestamp
        val (ts, hasTime) = found
        if (ts > fallbackTimestamp + DAY_MS || ts < fallbackTimestamp - 90L * DAY_MS) {
            return fallbackTimestamp
        }
        return if (!hasTime && isSameDay(ts, fallbackTimestamp)) fallbackTimestamp else ts
    }

    private fun isSameDay(a: Long, b: Long): Boolean {
        val ca = Calendar.getInstance().apply { timeInMillis = a }
        val cb = Calendar.getInstance().apply { timeInMillis = b }
        return ca.get(Calendar.YEAR) == cb.get(Calendar.YEAR) &&
            ca.get(Calendar.DAY_OF_YEAR) == cb.get(Calendar.DAY_OF_YEAR)
    }

    /** The first date written in the text (noon when it has no time) and whether it had a time. */
    private fun findDateInSms(body: String): Pair<Long, Boolean>? {
        val year: Int
        val month: Int
        val day: Int
        var hourText: String
        val minuteText: String
        val secondText: String

        val iso = ISO_DATE_REGEX.find(body)?.groupValues
        val dmy = if (iso == null) DMY_DATE_REGEX.find(body)?.groupValues else null
        if (iso != null) {
            year = iso[1].toInt()
            month = iso[2].toInt() - 1
            day = iso[3].toInt()
            hourText = iso[4]
            minuteText = iso[5]
            secondText = iso[6]
        } else if (dmy != null) {
            day = dmy[1].toInt()
            month = if (dmy[3].isNotEmpty()) {
                MONTH_MAP[dmy[3].lowercase(Locale.US)] ?: return null
            } else {
                dmy[2].toInt() - 1
            }
            val y = dmy[4].toInt()
            year = if (y < 100) y + 2000 else y
            hourText = dmy[5]
            minuteText = dmy[6]
            secondText = dmy[7]
            if (hourText.isNotEmpty() && dmy[8].isNotEmpty()) {
                val pm = dmy[8].equals("p", ignoreCase = true)
                hourText = ((hourText.toInt() % 12) + (if (pm) 12 else 0)).toString()
            }
        } else {
            return null
        }
        if (month !in 0..11 || day !in 1..31) return null

        val hasTime = hourText.isNotEmpty()
        val hours = if (hasTime) hourText.toInt() else 12
        val minutes = if (hasTime) minuteText.toInt() else 0
        val seconds = if (secondText.isNotEmpty()) secondText.toInt() else 0
        if (hours > 23 || minutes > 59 || seconds > 59) return null

        val cal = Calendar.getInstance()
        cal.clear()
        cal.set(year, month, day, hours, minutes, seconds)
        return Pair(cal.timeInMillis, hasTime)
    }

    fun cleanMerchant(merchant: String?): String? {
        if (merchant.isNullOrBlank()) return null

        var cleaned = merchant.trim()
        cleaned = LEADING_NOISE_REGEX.replace(cleaned, "")
        cleaned = NEXT_SENTENCE_REGEX.replace(cleaned, "$1")
        cleaned = TRAILING_NOISE_REGEX.replace(cleaned, "")
        cleaned = TRAILING_PUNCT_REGEX.replace(cleaned, "").trim()
        cleaned = ENCLOSING_QUOTES_REGEX.replace(cleaned, "").trim()

        if (
            cleaned.length < 2 ||
            DIGITS_ONLY_REGEX.matches(cleaned) ||
            AMOUNT_ONLY_REGEX.matches(cleaned) ||
            GENERIC_MERCHANT_REGEX.containsMatchIn(cleaned) ||
            BANK_NAMES_REGEX.containsMatchIn(cleaned)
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

    /** "Rs.", "₹" and "INR" all mean INR. */
    private fun normalizeCurrency(token: String): String {
        return when (val t = token.uppercase(Locale.US).replace(".", "")) {
            "RS", "₹" -> "INR"
            "$", "US$" -> "USD"
            "€" -> "EUR"
            "£" -> "GBP"
            "¥" -> "JPY"
            else -> t
        }
    }

    /** Every payment-like figure in reading order, a stated total first. Balances and limits are left out. */
    private fun extractAmounts(text: String): List<Pair<Double, String?>> {
        val hits = mutableListOf<Pair<Double, String?>>()
        fun add(num: String, currency: String?, at: Int) {
            val value = num.replace(",", "").toDoubleOrNull() ?: return
            if (value <= 0.0) return
            if (BALANCE_BEFORE_REGEX.containsMatchIn(text.substring(maxOf(0, at - 45), at))) return
            hits.add(Pair(value, currency))
        }
        for (pattern in TOTAL_AMOUNT_PATTERNS) {
            val m = pattern.find(text) ?: continue
            add(m.groupValues[2], normalizeCurrency(m.groupValues[1]), m.range.first)
        }
        for (m in CURRENCY_AMOUNT_REGEX.findAll(text)) {
            val at = m.range.first + m.value.indexOf(m.groupValues[1])
            add(m.groupValues[2], normalizeCurrency(m.groupValues[1]), at)
        }
        if (hits.isEmpty()) {
            for (m in AMOUNT_CURRENCY_REGEX.findAll(text)) {
                add(m.groupValues[1], normalizeCurrency(m.groupValues[2]), m.range.first)
            }
        }
        if (hits.isEmpty()) {
            val m = BARE_AMOUNT_REGEX.find(text)
            if (m != null) add(m.groupValues[1], null, m.range.first)
        }
        return hits
    }

    private fun firstMerchant(text: String, patterns: List<Regex>): String? {
        for (pattern in patterns) {
            for (m in pattern.findAll(text)) {
                val candidate = cleanMerchant(m.groupValues[1])
                if (candidate != null) return candidate
            }
        }
        return null
    }

    private fun List<Regex>.anyIn(text: String): Boolean = any { it.containsMatchIn(text) }

    /**
     * Parses one SMS, or returns null when it isn't a transaction. Must make the same
     * decisions in the same order as parseSms() in parser/smsParser.ts.
     *
     * [fallbackTimestamp] is when the bank sent the message.
     */
    fun parseTransactionalSms(
        rawSender: String,
        rawBody: String,
        fallbackTimestamp: Long,
        queueId: String = UUID.randomUUID().toString()
    ): ParsedSmsMetadata? {
        val sender = rawSender.trim().ifEmpty { "UNKNOWN" }
        val body = rawBody.trim()
        if (body.isEmpty()) return null
        val full = body.replace(WHITESPACE_REGEX, " ")

        // 1. Messages from people
        if (PERSONAL_SENDER_REGEX.containsMatchIn(sender.replace(SENDER_PUNCT_REGEX, ""))) return null

        // 2. Drop the help text at the end, and anything that has not happened yet
        val helpAt = HELP_TEXT_REGEX.find(full)?.range?.first ?: -1
        val core = if (helpAt >= 25) full.substring(0, helpAt).trim() else full
        val happened = core.replace(FUTURE_DEBIT_REGEX, " ").replace(FUTURE_CREDIT_REGEX, " ")
        val completed = HAS_ACCOUNT_REGEX.containsMatchIn(happened) && COMPLETED_DEBIT_PATTERNS.anyIn(happened)

        // 3. OTPs. A finished payment with a "never share your OTP" footer is still a payment.
        if (OTP_PATTERNS.anyIn(full) && (!completed || OTP_CODE_PATTERNS.anyIn(full))) return null

        // 4. Offers, notices and failed payments
        val isPromo = PROMO_PATTERNS.anyIn(core)
        val isNotice = EMI_ANNOUNCEMENT_PATTERNS.anyIn(core) || NOTICE_PATTERNS.anyIn(core)
        if ((isPromo || isNotice) && !completed) return null
        if (FAILED_OR_REVERSAL_PATTERNS.anyIn(core)) return null

        // 5. Direction. Credits are checked before loosely worded payments ("Payment of Rs 500
        // received"), so money coming in is not mistaken for spending.
        val hardDebitAt = HARD_DEBIT_REGEX.find(happened)?.range?.first ?: -1
        val creditToYouAt = CREDIT_TO_YOU_REGEX.find(happened)?.range?.first ?: -1

        var direction: String? = null
        var isClear = false
        if (REFUND_REGEX.containsMatchIn(happened)) {
            direction = "credit"
            isClear = hardDebitAt < 0
        } else if (hardDebitAt >= 0 && creditToYouAt >= 0 && creditToYouAt < hardDebitAt) {
            direction = "credit"
        } else if (hardDebitAt >= 0) {
            direction = "debit"
            isClear = true
        } else if (CREDIT_REGEX.containsMatchIn(happened)) {
            direction = "credit"
            isClear = true
        } else if (WEAK_DEBIT_PATTERNS.anyIn(happened)) {
            direction = "debit"
        }

        // 6. Balance alerts and anything else that isn't a transaction
        if (BALANCE_ONLY_PATTERNS.anyIn(full)) return null
        if (direction == null) return null

        // 7. Amount
        val amounts = extractAmounts(happened)
        if (amounts.isEmpty()) return null
        val (amount, currency) = amounts[0]
        val hasOtherAmounts = amounts.any { it.first != amount || it.second != currency }

        // 8. Account
        val accountLast4 = ACCOUNT_PATTERNS.firstNotNullOfOrNull { it.find(core)?.groupValues?.get(1) } ?: ""

        // 9. Payee. A name in the text reads better than a UPI address.
        val patternsToTry = if (direction == "credit") {
            CREDIT_MERCHANT_PATTERNS + DEBIT_MERCHANT_PATTERNS
        } else {
            DEBIT_MERCHANT_PATTERNS + CREDIT_MERCHANT_PATTERNS
        }
        val merchant = firstMerchant(core, patternsToTry)
            ?: cleanMerchant(VPA_REGEX.find(core)?.groupValues?.get(1))

        // 10. Reference
        val referenceNumber = REF_PATTERNS.firstNotNullOfOrNull { it.find(core)?.groupValues?.get(1) }

        // 11. Is this certain enough to add without asking?
        val hasAnchor = HAS_ACCOUNT_REGEX.containsMatchIn(core) || referenceNumber != null
        val isTrustedSender = !PROMO_SENDER_REGEX.containsMatchIn(sender) &&
            (TRUSTED_SENDER_REGEX.containsMatchIn(sender) ||
                (HAS_LETTER_REGEX.containsMatchIn(sender) && BANK_WORD_REGEX.containsMatchIn(core)))
        // A payment dated tomorrow or later hasn't happened yet.
        val dated = findDateInSms(core)
        val isFutureDated = dated != null && dated.first > fallbackTimestamp &&
            !isSameDay(dated.first, fallbackTimestamp)
        val needsReview = !isClear || isFutureDated || isPromo || isNotice || hasOtherAmounts ||
            !hasAnchor || !isTrustedSender ||
            (direction == "debit" && REVIEW_PATTERNS.anyIn(core))

        val parsedDate = extractDateFromSms(full, fallbackTimestamp)

        return ParsedSmsMetadata(
            queueId = queueId,
            hash = hashSms(sender, body, parsedDate),
            sender = sender,
            amount = amount,
            direction = direction,
            merchant = merchant,
            accountLast4 = accountLast4,
            timestamp = parsedDate,
            category = inferCategory(merchant, body),
            referenceNumber = referenceNumber,
            currency = currency,
            needsReview = needsReview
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
