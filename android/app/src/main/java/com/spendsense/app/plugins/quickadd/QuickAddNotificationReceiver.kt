package com.spendsense.app.plugins.quickadd

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.RemoteInput
import com.spendsense.app.R
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import java.util.UUID

class QuickAddNotificationReceiver : BroadcastReceiver() {

    internal data class ParsedQuickAdd(
        val amount: Double,
        val note: String,
        val categoryHint: String,
        val categoryId: String
    )

    companion object {
        internal fun parseInput(rawText: String): ParsedQuickAdd {
            val mapped = com.spendsense.app.logic.QuickAddLogic.parseInput(rawText)
            return ParsedQuickAdd(
                amount = mapped.amount,
                note = mapped.note,
                categoryHint = mapped.categoryHint,
                categoryId = mapped.categoryId
            )
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        val expectedAction = QuickAddPlugin.actionQuickAddReply(context)
        if (
            intent.action != null &&
            intent.action != expectedAction &&
            intent.action != QuickAddPlugin.ACTION_QUICK_ADD_REPLY
        ) {
            return
        }

        val remoteInput = RemoteInput.getResultsFromIntent(intent) ?: return
        val text = remoteInput.getCharSequence(QuickAddPlugin.KEY_TEXT_REPLY)?.toString() ?: ""

        if (text.isBlank()) {
            // Re-post notification so inline RemoteInput progress spinner stops immediately.
            QuickAddPlugin.showQuickAddNotification(
                context,
                context.getString(R.string.quickadd_empty_input)
            )
            return
        }

        val parsed = parseInput(text)
        val prefs = context.getSharedPreferences(QuickAddPlugin.PREFS_NAME, Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        val uuidSuffix = UUID.randomUUID().toString().replace("-", "").take(12)

        synchronized(QuickAddPlugin::class.java) {
            val seq = prefs.getLong(QuickAddPlugin.QUEUE_SEQ_KEY, 0L) + 1L
            val queueId = "qa_${now}_${seq}_${uuidSuffix}"
            val itemObj = JSONObject().apply {
                put("queueId", queueId)
                put("id", queueId)
                put("amount", parsed.amount)
                put("category", parsed.categoryHint)
                put("category_id", parsed.categoryId)
                put("payment_mode", "cash")
                put("date", now)
                put("note", parsed.note)
                put("timestamp", now)
                put("source", "notification")
            }

            val currentStr = prefs.getString(QuickAddPlugin.QUEUE_KEY, "[]") ?: "[]"
            val arr = try {
                JSONArray(currentStr)
            } catch (_: Exception) {
                JSONArray()
            }
            arr.put(itemObj)
            prefs.edit()
                .putString(QuickAddPlugin.QUEUE_KEY, arr.toString())
                .putLong(QuickAddPlugin.QUEUE_SEQ_KEY, seq)
                .commit()
        }

        val confirmationText = if (parsed.amount > 0.0) {
            val formattedAmount = if (parsed.amount % 1.0 == 0.0) {
                parsed.amount.toLong().toString()
            } else {
                String.format(Locale.US, "%.2f", parsed.amount)
            }
            context.getString(R.string.quickadd_logged_amount, formattedAmount, parsed.note)
        } else {
            context.getString(R.string.quickadd_logged_note_only, parsed.note)
        }

        // Update notification immediately to clear RemoteInput's spinning progress bar.
        QuickAddPlugin.showQuickAddNotification(context, confirmationText)
    }
}
