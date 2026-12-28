package com.spendsense.app.plugins.sms

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.os.Build
import android.os.UserManager
import android.provider.Telephony
import android.telephony.SmsMessage
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * Receives incoming SMS broadcasts even when the app is swiped away, in background,
 * under Doze/Battery Saver, or during Direct Boot (when configured in Manifest).
 *
 * Security & Privacy guarantee:
 * - Multi-part PDU SMS parts are concatenated in memory before parsing.
 * - ONLY parsed transaction metadata (queue_id, hash, sender, amount, direction,
 *   merchant, last4, timestamp, received_at, category, referenceNumber, currency,
 *   needs_review) is persisted.
 * - Raw SMS body text is NEVER written to SharedPreferences or logs.
 * - Uses goAsync() + synchronous SharedPreferences.commit() so writes survive
 *   immediate process kill.
 */
class SmsReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return

        val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent)
        if (messages.isNullOrEmpty()) return

        val pendingResult = try {
            goAsync()
        } catch (_: Throwable) {
            null
        }

        val appContext = context.applicationContext ?: context
        val task = Runnable {
            try {
                processIncomingParts(appContext, messages)
            } catch (t: Throwable) {
                // The error type only: a parse error can quote the text it failed on.
                Log.e(TAG, "Error processing incoming SMS broadcast: ${t.javaClass.simpleName}")
            } finally {
                try {
                    pendingResult?.finish()
                } catch (_: Throwable) {
                    // Ignore already-finished PendingResult
                }
            }
        }

        if (pendingResult != null) {
            try {
                executor.execute(task)
            } catch (_: Throwable) {
                task.run()
            }
        } else {
            task.run()
        }
    }

    private fun processIncomingParts(context: Context, messages: Array<SmsMessage>) {
        // Group PDUs by originating address while preserving exact PDU order.
        // Concatenate parts with "" (zero separator) because GSM/UCS-2 PDUs can
        // split mid-word, mid-number, or mid-"A/c".
        val grouped = LinkedHashMap<String, MutableList<SmsMessage>>()
        var fallbackSender: String? = null

        for (msg in messages) {
            val addr = msg.displayOriginatingAddress ?: msg.originatingAddress
            if (fallbackSender == null && !addr.isNullOrBlank()) {
                fallbackSender = addr
            }
            val key = if (!addr.isNullOrBlank()) addr else (fallbackSender ?: "UNKNOWN")
            grouped.getOrPut(key) { mutableListOf() }.add(msg)
        }

        val receivedAt = System.currentTimeMillis()
        val parsedPayloads = mutableListOf<JSONObject>()
        for ((sender, parts) in grouped) {
            val fullBody = com.spendsense.app.logic.SmsParsingLogic.concatenatePduBodies(
                parts.map { it.displayMessageBody ?: it.messageBody }
            )
            if (fullBody.isEmpty()) continue

            val fallbackTimestamp = parts
                .map { it.timestampMillis }
                .firstOrNull { it > 0L }
                ?: receivedAt

            val metadata = parseTransactionalSmsToMetadata(sender, fullBody, fallbackTimestamp, receivedAt)
            if (metadata != null) {
                parsedPayloads.add(metadata)
            }
        }

        if (parsedPayloads.isEmpty()) return

        val prefs = getWritablePrefs(context)
        synchronized(PREFS_LOCK) {
            val currentStr = prefs.getString(KEY_INCOMING_METADATA, "[]") ?: "[]"
            val arr = try {
                JSONArray(currentStr)
            } catch (_: Exception) {
                JSONArray()
            }

            val existingHashes = HashSet<String>(arr.length())
            for (i in 0 until arr.length()) {
                val item = arr.optJSONObject(i) ?: continue
                val existingHash = item.optString("hash", "")
                if (existingHash.isNotEmpty()) {
                    existingHashes.add(existingHash)
                }
            }

            var added = false
            for (payload in parsedPayloads) {
                val hash = payload.optString("hash", "")
                if (hash.isNotEmpty() && existingHashes.contains(hash)) {
                    continue
                }
                if (hash.isNotEmpty()) {
                    existingHashes.add(hash)
                }
                arr.put(payload)
                added = true
            }

            if (!added) return

            // Bound queue size to avoid unbounded SharedPreferences XML growth
            val bounded = if (arr.length() > MAX_QUEUE_SIZE) {
                val trimmed = JSONArray()
                val startIdx = arr.length() - MAX_QUEUE_SIZE
                for (i in startIdx until arr.length()) {
                    arr.optJSONObject(i)?.let { trimmed.put(it) }
                }
                trimmed
            } else {
                arr
            }

            val committed = prefs.edit()
                .putString(KEY_INCOMING_METADATA, bounded.toString())
                .commit()

            if (!committed) {
                Log.e(TAG, "SharedPreferences.commit() returned false while queueing SMS metadata")
            }
        }
    }

    private fun getWritablePrefs(context: Context): SharedPreferences {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            val um = context.getSystemService(UserManager::class.java)
            if (um != null && !um.isUserUnlocked) {
                return context.createDeviceProtectedStorageContext()
                    .getSharedPreferences(PREFS_NAME_DE, Context.MODE_PRIVATE)
            }
        }
        return try {
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        } catch (e: IllegalStateException) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                context.createDeviceProtectedStorageContext()
                    .getSharedPreferences(PREFS_NAME_DE, Context.MODE_PRIVATE)
            } else {
                throw e
            }
        }
    }

    companion object {
        private const val TAG = "SpendSenseSmsReceiver"
        const val PREFS_NAME = "SpendSensePrefs"
        const val PREFS_NAME_DE = "SpendSensePrefs_de"
        const val KEY_INCOMING_METADATA = "ss_incoming_metadata"
        const val MAX_QUEUE_SIZE = 500
        val PREFS_LOCK = Any()

        private val executor = Executors.newSingleThreadExecutor()

        fun hashSms(sender: String, body: String, dateMs: Long): String =
            com.spendsense.app.logic.SmsParsingLogic.hashSms(sender, body, dateMs)

        internal fun parseTransactionalSmsToMetadata(
            rawSender: String,
            rawBody: String,
            fallbackTimestamp: Long,
            receivedAt: Long
        ): JSONObject? {
            val meta = com.spendsense.app.logic.SmsParsingLogic.parseTransactionalSms(
                rawSender = rawSender,
                rawBody = rawBody,
                fallbackTimestamp = fallbackTimestamp
            ) ?: return null

            // Security & Privacy guarantee: SharedPreferences queue contains NO raw SMS message text.
            // Strictly stores parsed metadata fields + one-way hash.
            val obj = JSONObject()
            obj.put("queue_id", meta.queueId)
            obj.put("hash", meta.hash)
            obj.put("sender", meta.sender)
            obj.put("amount", meta.amount)
            obj.put("direction", meta.direction)
            if (meta.merchant != null) {
                obj.put("merchant", meta.merchant)
            }
            obj.put("last4", meta.accountLast4)
            obj.put("account_last4", meta.accountLast4)
            obj.put("timestamp", meta.timestamp)
            obj.put("date", meta.timestamp)
            // Auto-add compares this with the moment it was switched on.
            obj.put("received_at", receivedAt)
            obj.put("needs_review", meta.needsReview)
            obj.put("category", meta.category)
            if (meta.currency != null) {
                obj.put("currency", meta.currency)
            }
            if (meta.referenceNumber != null) {
                obj.put("referenceNumber", meta.referenceNumber)
            }
            return obj
        }
    }
}
