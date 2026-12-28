package com.spendsense.app.plugins.sms

import android.Manifest
import android.content.Context
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.UserManager
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

@CapacitorPlugin(
    name = "SmsReader",
    permissions = [
        Permission(
            alias = "sms",
            strings = [Manifest.permission.READ_SMS, Manifest.permission.RECEIVE_SMS]
        )
    ]
)
class SmsReaderPlugin : Plugin() {

    @PluginMethod
    fun checkSmsPermission(call: PluginCall) {
        val readGranted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.READ_SMS
        ) == PackageManager.PERMISSION_GRANTED
        val receiveGranted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.RECEIVE_SMS
        ) == PackageManager.PERMISSION_GRANTED

        val ret = JSObject()
        ret.put("granted", readGranted)
        ret.put("readGranted", readGranted)
        ret.put("receiveGranted", receiveGranted)
        call.resolve(ret)
    }

    @PluginMethod
    fun getMessages(call: PluginCall) {
        val hasPermission = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.READ_SMS
        ) == PackageManager.PERMISSION_GRANTED

        if (!hasPermission) {
            call.reject("READ_SMS permission not granted")
            return
        }

        val since = call.getDouble("since")?.toLong() ?: call.getLong("since") ?: 0L
        // Optional upper bound, so the caller can page back through a long inbox.
        val before = call.getDouble("before")?.toLong() ?: call.getLong("before") ?: 0L
        val limit = (call.getInt("limit") ?: 100).coerceIn(1, 500)

        val messages = JSArray()
        val uri = Uri.parse("content://sms/inbox")
        val projection = arrayOf("_id", "address", "body", "date", "date_sent")
        val clauses = mutableListOf<String>()
        val args = mutableListOf<String>()
        if (since > 0L) {
            clauses.add("date >= ?")
            args.add(since.toString())
        }
        if (before > 0L) {
            clauses.add("date <= ?")
            args.add(before.toString())
        }
        val selection = if (clauses.isEmpty()) null else clauses.joinToString(" AND ")
        val selectionArgs = if (args.isEmpty()) null else args.toTypedArray()
        // Avoid inline LIMIT inside sortOrder because some OEM TelephonyProviders reject it
        val sortOrder = "date DESC"

        try {
            val cursor = context.contentResolver.query(
                uri,
                projection,
                selection,
                selectionArgs,
                sortOrder
            )

            cursor?.use {
                val idIdx = it.getColumnIndex("_id")
                val addressIdx = it.getColumnIndex("address")
                val bodyIdx = it.getColumnIndex("body")
                val dateIdx = it.getColumnIndex("date")
                val dateSentIdx = it.getColumnIndex("date_sent")

                var count = 0
                while (it.moveToNext() && count < limit) {
                    val item = JSObject()
                    if (idIdx >= 0) item.put("id", it.getString(idIdx) ?: "")
                    item.put("sender", if (addressIdx >= 0) it.getString(addressIdx) ?: "" else "")
                    item.put("body", if (bodyIdx >= 0) it.getString(bodyIdx) ?: "" else "")
                    item.put("date", if (dateIdx >= 0) it.getLong(dateIdx) else 0L)
                    // When the bank sent it. SmsReceiver uses the same time, so both sides agree.
                    item.put("dateSent", if (dateSentIdx >= 0) it.getLong(dateSentIdx) else 0L)
                    messages.put(item)
                    count++
                }
            }

            val result = JSObject()
            result.put("messages", messages)
            call.resolve(result)
        } catch (e: Exception) {
            call.reject("Failed to query SMS inbox: ${e.message}", e)
        }
    }

    /**
     * Reads all queued PII-free SMS transaction metadata stored by SmsReceiver
     * across Credential Encrypted (CE) and Device Encrypted (DE) SharedPreferences.
     * Does NOT clear the queue — caller must call ackPendingQueue AFTER SQLite commit.
     */
    @PluginMethod
    fun getPendingQueue(call: PluginCall) {
        try {
            val items = JSArray()
            val seenQueueIds = HashSet<String>()

            synchronized(SmsReceiver.PREFS_LOCK) {
                for (prefs in getReadableQueueStores()) {
                    val currentStr = prefs.getString(SmsReceiver.KEY_INCOMING_METADATA, "[]") ?: "[]"
                    val arr = try {
                        JSONArray(currentStr)
                    } catch (_: Exception) {
                        JSONArray()
                    }

                    var upgraded = false
                    for (i in 0 until arr.length()) {
                        val rawObj = arr.optJSONObject(i) ?: continue
                        var queueId = rawObj.optString("queue_id", "")
                        if (queueId.isEmpty()) {
                            queueId = UUID.randomUUID().toString()
                            rawObj.put("queue_id", queueId)
                            upgraded = true
                        }
                        if (!seenQueueIds.add(queueId)) continue

                        items.put(sanitizeMetadataItem(rawObj, queueId))
                    }

                    if (upgraded) {
                        prefs.edit()
                            .putString(SmsReceiver.KEY_INCOMING_METADATA, arr.toString())
                            .commit()
                    }
                }
            }

            val ret = JSObject()
            ret.put("items", items)
            ret.put("count", items.length())
            call.resolve(ret)
        } catch (e: Exception) {
            call.reject("Failed to read pending SMS queue: ${e.message}", e)
        }
    }

    /**
     * Atomically removes acknowledged items (by queue_id and/or hash) from
     * SharedPreferences AFTER the caller has committed them to SQLite.
     * Preserves any newly arrived items added concurrently while SQLite committed.
     */
    @PluginMethod
    fun ackPendingQueue(call: PluginCall) {
        try {
            val idsArr = call.getArray("ids")
            val hashesArr = call.getArray("hashes")

            val idsToRemove = HashSet<String>()
            if (idsArr != null) {
                for (i in 0 until idsArr.length()) {
                    val v = idsArr.optString(i, "")
                    if (v.isNotEmpty()) idsToRemove.add(v)
                }
            }

            val hashesToRemove = HashSet<String>()
            if (hashesArr != null) {
                for (i in 0 until hashesArr.length()) {
                    val v = hashesArr.optString(i, "")
                    if (v.isNotEmpty()) hashesToRemove.add(v)
                }
            }

            var removed = 0
            var remaining = 0

            synchronized(SmsReceiver.PREFS_LOCK) {
                for (prefs in getReadableQueueStores()) {
                    val currentStr = prefs.getString(SmsReceiver.KEY_INCOMING_METADATA, "[]") ?: "[]"
                    val arr = try {
                        JSONArray(currentStr)
                    } catch (_: Exception) {
                        JSONArray()
                    }

                    if (idsToRemove.isEmpty() && hashesToRemove.isEmpty()) {
                        remaining += arr.length()
                        continue
                    }

                    val kept = JSONArray()
                    var storeChanged = false

                    for (i in 0 until arr.length()) {
                        val obj = arr.optJSONObject(i) ?: continue
                        val qId = obj.optString("queue_id", "")
                        val hash = obj.optString("hash", "")
                        val shouldRemove = (qId.isNotEmpty() && idsToRemove.contains(qId)) ||
                            (hash.isNotEmpty() && hashesToRemove.contains(hash))

                        if (shouldRemove) {
                            removed++
                            storeChanged = true
                        } else {
                            kept.put(obj)
                        }
                    }

                    if (storeChanged) {
                        val committed = prefs.edit()
                            .putString(SmsReceiver.KEY_INCOMING_METADATA, kept.toString())
                            .commit()
                        if (!committed) {
                            call.reject("Failed to commit SharedPreferences queue acknowledgment")
                            return
                        }
                    }

                    remaining += kept.length()
                }
            }

            val ret = JSObject()
            ret.put("removed", removed)
            ret.put("remaining", remaining)
            call.resolve(ret)
        } catch (e: Exception) {
            call.reject("Failed to acknowledge SMS queue: ${e.message}", e)
        }
    }

    private fun getReadableQueueStores(): List<SharedPreferences> {
        val stores = mutableListOf<SharedPreferences>()

        val userUnlocked = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            val um = context.getSystemService(UserManager::class.java)
            um == null || um.isUserUnlocked
        } else {
            true
        }

        if (userUnlocked) {
            try {
                stores.add(context.getSharedPreferences(SmsReceiver.PREFS_NAME, Context.MODE_PRIVATE))
            } catch (_: IllegalStateException) {
                // Credential encrypted storage not yet unlocked
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            try {
                val deCtx = context.createDeviceProtectedStorageContext()
                stores.add(deCtx.getSharedPreferences(SmsReceiver.PREFS_NAME_DE, Context.MODE_PRIVATE))
            } catch (_: Throwable) {
                // Ignore if unavailable
            }
        }

        return stores
    }

    /**
     * Strictly whitelist parsed metadata keys — never expose raw SMS text.
     */
    private fun sanitizeMetadataItem(rawObj: JSONObject, queueId: String): JSObject {
        val out = JSObject()
        out.put("queue_id", queueId)
        val hash = rawObj.optString("hash", "")
        if (hash.isNotEmpty()) out.put("hash", hash)
        out.put("sender", rawObj.optString("sender", ""))
        out.put("amount", rawObj.optDouble("amount", 0.0))
        out.put("direction", rawObj.optString("direction", "debit"))

        if (!rawObj.isNull("merchant")) {
            val merchant = rawObj.optString("merchant", "")
            if (merchant.isNotEmpty()) out.put("merchant", merchant)
        }

        val last4 = rawObj.optString("last4", "").ifEmpty {
            rawObj.optString("account_last4", "")
        }
        out.put("last4", last4)
        out.put("account_last4", last4)

        val ts = if (rawObj.has("timestamp")) {
            rawObj.optLong("timestamp", 0L)
        } else {
            rawObj.optLong("date", 0L)
        }
        out.put("timestamp", ts)
        out.put("date", ts)
        if (rawObj.has("received_at")) out.put("received_at", rawObj.optLong("received_at", 0L))
        // Items queued by an older version have no verdict, so the user decides.
        out.put("needs_review", rawObj.optBoolean("needs_review", true))
        val currency = rawObj.optString("currency", "")
        if (currency.isNotEmpty()) out.put("currency", currency)

        val category = rawObj.optString("category", "cat_other")
        out.put("category", category)

        if (!rawObj.isNull("referenceNumber")) {
            val ref = rawObj.optString("referenceNumber", "")
            if (ref.isNotEmpty()) out.put("referenceNumber", ref)
        }

        return out
    }
}
