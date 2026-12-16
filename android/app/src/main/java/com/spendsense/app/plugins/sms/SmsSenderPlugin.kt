package com.spendsense.app.plugins.sms

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.telephony.SmsManager
import android.telephony.SmsMessage
import android.telephony.SubscriptionInfo
import android.telephony.SubscriptionManager
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.util.ArrayDeque
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger

@CapacitorPlugin(
    name = "SmsSender",
    permissions = [
        Permission(
            alias = "sms",
            strings = [Manifest.permission.SEND_SMS]
        )
    ]
)
class SmsSenderPlugin : Plugin() {

    companion object {
        private const val SMS_PERMISSION_ALIAS = "sms"
        private const val FALLBACK_WHATSAPP_OR_CLIPBOARD = "whatsapp_or_clipboard"
        private const val EVENT_SMS_STATUS_CHANGED = "smsStatusChanged"
        private const val DELIVERY_TIMEOUT_MS = 120_000L
        private const val MAX_DELIVERY_LOG_ENTRIES = 100

        private const val EXTRA_MESSAGE_ID = "spendsense_sms_message_id"
        private const val EXTRA_PART_INDEX = "spendsense_sms_part_index"
        private const val EXTRA_TOTAL_PARTS = "spendsense_sms_total_parts"
    }

    private data class DeliveryLogEntry(
        val messageId: String,
        val phoneNumberMasked: String,
        val totalParts: Int,
        val encoding: String,
        val subscriptionId: Int?,
        val simSlotIndex: Int?,
        val simFallbackUsed: Boolean,
        val expectDelivery: Boolean,
        val createdAtMs: Long,
        var updatedAtMs: Long,
        var sentPartsOk: Int = 0,
        var sentPartsFailed: Int = 0,
        var deliveredPartsOk: Int = 0,
        var deliveredPartsFailed: Int = 0,
        var status: String = "dispatched",
        var lastResultCode: Int? = null,
        var lastErrorCode: Int? = null,
        var errorReason: String? = null,
        val seenSentParts: HashSet<Int> = HashSet(),
        val seenDeliveredParts: HashSet<Int> = HashSet()
    ) {
        fun toJSObject(): JSObject {
            return JSObject().apply {
                put("messageId", messageId)
                put("phoneNumberMasked", phoneNumberMasked)
                put("totalParts", totalParts)
                put("encoding", encoding)
                put("subscriptionId", subscriptionId ?: JSObject.NULL)
                put("simSlotIndex", simSlotIndex ?: JSObject.NULL)
                put("simFallbackUsed", simFallbackUsed)
                put("expectDelivery", expectDelivery)
                put("createdAtMs", createdAtMs)
                put("updatedAtMs", updatedAtMs)
                put("sentPartsOk", sentPartsOk)
                put("sentPartsFailed", sentPartsFailed)
                put("deliveredPartsOk", deliveredPartsOk)
                put("deliveredPartsFailed", deliveredPartsFailed)
                put("status", status)
                put("lastResultCode", lastResultCode ?: JSObject.NULL)
                put("lastErrorCode", lastErrorCode ?: JSObject.NULL)
                put("errorReason", errorReason ?: JSObject.NULL)
            }
        }
    }

    private data class ResolvedSimTarget(
        val smsManager: SmsManager,
        val subscriptionId: Int?,
        val simSlotIndex: Int?,
        val simFallbackUsed: Boolean
    )

    private val requestCodeSeq = AtomicInteger(1000)
    private val stateLock = Any()
    private val deliveryLog = ArrayDeque<DeliveryLogEntry>()
    private val deliveryIndexById = HashMap<String, DeliveryLogEntry>()
    private val timeoutRunnables = HashMap<String, Runnable>()
    private val mainHandler = Handler(Looper.getMainLooper())

    private var isReceiverRegistered = false
    private var smsStatusReceiver: BroadcastReceiver? = null

    private val actionSmsSent: String
        get() = "${context.packageName}.SMS_SENT"

    private val actionSmsDelivered: String
        get() = "${context.packageName}.SMS_DELIVERED"

    @PluginMethod
    fun checkPermission(call: PluginCall) {
        val granted = hasSmsPermission()
        val permanentlyDenied = !granted && isSmsPermissionPermanentlyDenied()
        val ret = JSObject().apply {
            put("granted", granted)
            put("permissionDenied", !granted)
            put("permanentlyDenied", permanentlyDenied)
            put("permissionState", getPermissionState(SMS_PERMISSION_ALIAS).toString().lowercase())
            if (!granted) {
                put("fallback", FALLBACK_WHATSAPP_OR_CLIPBOARD)
            }
        }
        call.resolve(ret)
    }

    @PluginMethod
    fun requestSmsPermission(call: PluginCall) {
        if (hasSmsPermission()) {
            call.resolve(
                JSObject().apply {
                    put("granted", true)
                    put("permissionDenied", false)
                    put("permanentlyDenied", false)
                    put("permissionState", "granted")
                }
            )
            return
        }

        if (activity == null || isSmsPermissionPermanentlyDenied()) {
            call.resolve(
                JSObject().apply {
                    put("granted", false)
                    put("permissionDenied", true)
                    put("permanentlyDenied", true)
                    put("fallback", FALLBACK_WHATSAPP_OR_CLIPBOARD)
                    put("permissionState", "denied")
                }
            )
            return
        }

        requestPermissionForAlias(SMS_PERMISSION_ALIAS, call, "smsPermissionCallback")
    }

    @PermissionCallback
    private fun smsPermissionCallback(call: PluginCall) {
        val granted = hasSmsPermission()
        val permanentlyDenied = !granted && isSmsPermissionPermanentlyDenied()
        val ret = JSObject().apply {
            put("granted", granted)
            put("permissionDenied", !granted)
            put("permanentlyDenied", permanentlyDenied)
            put("permissionState", getPermissionState(SMS_PERMISSION_ALIAS).toString().lowercase())
            if (!granted) {
                put("fallback", FALLBACK_WHATSAPP_OR_CLIPBOARD)
            }
        }
        call.resolve(ret)
    }

    @PluginMethod
    fun getSimCards(call: PluginCall) {
        val defaultSubId = getDefaultSmsSubscriptionIdSafely()
        val (subscriptions, canReadSimInfo) = readActiveSubscriptionsSafely()
        val simsArray = JSArray()

        for (info in subscriptions) {
            val item = JSObject().apply {
                put("subscriptionId", info.subscriptionId)
                put("simSlotIndex", info.simSlotIndex)
                put(
                    "displayName",
                    info.displayName?.toString()?.takeIf { it.isNotBlank() }
                        ?: "SIM ${info.simSlotIndex + 1}"
                )
                put("carrierName", info.carrierName?.toString() ?: "")
                put("isDefaultSms", defaultSubId >= 0 && info.subscriptionId == defaultSubId)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    put("isEmbedded", info.isEmbedded)
                } else {
                    put("isEmbedded", false)
                }
            }
            simsArray.put(item)
        }

        val ret = JSObject().apply {
            put("sims", simsArray)
            put("count", subscriptions.size)
            put("defaultSubscriptionId", if (defaultSubId >= 0) defaultSubId else JSObject.NULL)
            put("canReadSimInfo", canReadSimInfo)
            put("permissionFallback", !canReadSimInfo)
            if (!canReadSimInfo) {
                put(
                    "reason",
                    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP_MR1) {
                        "UNSUPPORTED_SDK"
                    } else {
                        "READ_PHONE_STATE_UNAVAILABLE"
                    }
                )
            }
        }
        call.resolve(ret)
    }

    @PluginMethod
    fun sendSms(call: PluginCall) {
        val phoneNumber = call.getString("phoneNumber") ?: call.getString("to")
        val message = call.getString("message") ?: call.getString("body")

        if (phoneNumber.isNullOrBlank() || message.isNullOrBlank()) {
            call.reject("Phone number and message are required")
            return
        }

        if (!hasSmsPermission()) {
            val requestIfNeeded = call.getBoolean("requestPermission") ?: false
            if (requestIfNeeded && activity != null && !isSmsPermissionPermanentlyDenied()) {
                requestPermissionForAlias(SMS_PERMISSION_ALIAS, call, "sendSmsPermissionCallback")
                return
            }
            call.resolve(buildPermissionDeniedResult())
            return
        }

        dispatchSms(call, phoneNumber, message)
    }

    @PermissionCallback
    private fun sendSmsPermissionCallback(call: PluginCall) {
        if (!hasSmsPermission()) {
            call.resolve(buildPermissionDeniedResult())
            return
        }
        val phoneNumber = call.getString("phoneNumber") ?: call.getString("to")
        val message = call.getString("message") ?: call.getString("body")
        if (phoneNumber.isNullOrBlank() || message.isNullOrBlank()) {
            call.reject("Phone number and message are required")
            return
        }
        dispatchSms(call, phoneNumber, message)
    }

    @PluginMethod
    fun getDeliveryLog(call: PluginCall) {
        val messageId = call.getString("messageId")
        val limit = (call.getInt("limit") ?: MAX_DELIVERY_LOG_ENTRIES).coerceIn(1, MAX_DELIVERY_LOG_ENTRIES)

        synchronized(stateLock) {
            if (!messageId.isNullOrBlank()) {
                val entry = deliveryIndexById[messageId]
                val ret = JSObject().apply {
                    put("entry", entry?.toJSObject() ?: JSObject.NULL)
                }
                call.resolve(ret)
                return
            }

            val items = JSArray()
            val snapshot = deliveryLog.toList().asReversed().take(limit)
            for (entry in snapshot) {
                items.put(entry.toJSObject())
            }
            val ret = JSObject().apply {
                put("entries", items)
                put("count", snapshot.size)
            }
            call.resolve(ret)
        }
    }

    @PluginMethod
    fun clearDeliveryLog(call: PluginCall) {
        synchronized(stateLock) {
            deliveryLog.clear()
            deliveryIndexById.clear()
            for (runnable in timeoutRunnables.values) {
                mainHandler.removeCallbacks(runnable)
            }
            timeoutRunnables.clear()
            unregisterSmsReceiverLocked()
        }
        call.resolve(JSObject().apply { put("cleared", true) })
    }

    override fun handleOnDestroy() {
        synchronized(stateLock) {
            for (runnable in timeoutRunnables.values) {
                mainHandler.removeCallbacks(runnable)
            }
            timeoutRunnables.clear()
            unregisterSmsReceiverLocked()
        }
        super.handleOnDestroy()
    }

    private fun dispatchSms(call: PluginCall, phoneNumber: String, message: String) {
        val requestedSubId = call.getInt("subscriptionId")
        val requestedSimIndex = call.getInt("simIndex")
        val requestDeliveryReport = call.getBoolean("requestDeliveryReport") ?: true

        val resolvedTarget = resolveSmsTarget(requestedSubId, requestedSimIndex)
        if (resolvedTarget == null) {
            call.reject("SMS service is unavailable on this device")
            return
        }

        val messageId = UUID.randomUUID().toString()
        val smsManager = resolvedTarget.smsManager
        val encoding = detectSmsEncoding(message)

        val parts: ArrayList<String> = try {
            val divided = smsManager.divideMessage(message)
            if (divided == null || divided.isEmpty()) arrayListOf(message) else divided
        } catch (_: Exception) {
            arrayListOf(message)
        }

        val totalParts = parts.size
        val nowMs = System.currentTimeMillis()
        val entry = DeliveryLogEntry(
            messageId = messageId,
            phoneNumberMasked = maskPhoneNumber(phoneNumber),
            totalParts = totalParts,
            encoding = encoding,
            subscriptionId = resolvedTarget.subscriptionId,
            simSlotIndex = resolvedTarget.simSlotIndex,
            simFallbackUsed = resolvedTarget.simFallbackUsed,
            expectDelivery = requestDeliveryReport,
            createdAtMs = nowMs,
            updatedAtMs = nowMs
        )

        val sentIntents = ArrayList<PendingIntent>(totalParts)
        val deliveryIntents = if (requestDeliveryReport) ArrayList<PendingIntent>(totalParts) else null
        val pendingIntentFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }

        for (partIndex in 0 until totalParts) {
            val sentIntent = Intent(actionSmsSent)
            sentIntent.setPackage(context.packageName)
            sentIntent.putExtra(EXTRA_MESSAGE_ID, messageId)
            sentIntent.putExtra(EXTRA_PART_INDEX, partIndex)
            sentIntent.putExtra(EXTRA_TOTAL_PARTS, totalParts)

            val sentReqCode = requestCodeSeq.incrementAndGet()
            sentIntents.add(
                PendingIntent.getBroadcast(context, sentReqCode, sentIntent, pendingIntentFlags)
            )

            if (deliveryIntents != null) {
                val deliveredIntent = Intent(actionSmsDelivered)
                deliveredIntent.setPackage(context.packageName)
                deliveredIntent.putExtra(EXTRA_MESSAGE_ID, messageId)
                deliveredIntent.putExtra(EXTRA_PART_INDEX, partIndex)
                deliveredIntent.putExtra(EXTRA_TOTAL_PARTS, totalParts)

                val deliveredReqCode = requestCodeSeq.incrementAndGet()
                deliveryIntents.add(
                    PendingIntent.getBroadcast(context, deliveredReqCode, deliveredIntent, pendingIntentFlags)
                )
            }
        }

        synchronized(stateLock) {
            ensureSmsReceiverRegisteredLocked()
            recordDeliveryLogLocked(entry)
            scheduleTimeoutLocked(messageId)
        }

        try {
            if (totalParts > 1) {
                smsManager.sendMultipartTextMessage(
                    phoneNumber,
                    null,
                    parts,
                    sentIntents,
                    deliveryIntents
                )
            } else {
                smsManager.sendTextMessage(
                    phoneNumber,
                    null,
                    parts[0],
                    sentIntents[0],
                    deliveryIntents?.getOrNull(0)
                )
            }

            val ret = JSObject().apply {
                put("sent", true)
                put("success", true)
                put("permissionDenied", false)
                put("messageId", messageId)
                put("partsSent", totalParts)
                put("partCount", totalParts)
                put("encoding", encoding)
                put("subscriptionId", resolvedTarget.subscriptionId ?: JSObject.NULL)
                put("simSlotIndex", resolvedTarget.simSlotIndex ?: JSObject.NULL)
                put("simFallbackUsed", resolvedTarget.simFallbackUsed)
                put("deliveryStatus", entry.status)
            }
            call.resolve(ret)
        } catch (secEx: SecurityException) {
            cleanupFailedDispatch(messageId, "SEND_SMS blocked: ${secEx.message}")
            call.resolve(
                buildPermissionDeniedResult(
                    permanentlyDenied = isSmsPermissionPermanentlyDenied(),
                    errorMessage = secEx.message ?: "SEND_SMS permission denied by system"
                )
            )
        } catch (e: Exception) {
            cleanupFailedDispatch(messageId, e.message ?: "Failed to dispatch SMS")
            call.reject("Failed to send SMS: ${e.message}", e)
        }
    }

    private fun cleanupFailedDispatch(messageId: String, reason: String) {
        synchronized(stateLock) {
            val timeoutRunnable = timeoutRunnables.remove(messageId)
            if (timeoutRunnable != null) {
                mainHandler.removeCallbacks(timeoutRunnable)
            }
            val entry = deliveryIndexById[messageId]
            if (entry != null) {
                entry.status = "send_failed"
                entry.errorReason = reason
                entry.updatedAtMs = System.currentTimeMillis()
            }
            if (timeoutRunnables.isEmpty()) {
                unregisterSmsReceiverLocked()
            }
        }
    }

    private fun resolveSmsTarget(requestedSubId: Int?, requestedSimIndex: Int?): ResolvedSimTarget? {
        val defaultSubId = getDefaultSmsSubscriptionIdSafely()
        val (subscriptions, canReadSimInfo) = readActiveSubscriptionsSafely()

        var targetSubId: Int? = null
        var targetSlotIndex: Int? = null
        var fallbackUsed = false

        if (requestedSubId != null && requestedSubId >= 0) {
            if (canReadSimInfo && subscriptions.isNotEmpty()) {
                val match = subscriptions.firstOrNull { it.subscriptionId == requestedSubId }
                if (match != null) {
                    targetSubId = match.subscriptionId
                    targetSlotIndex = match.simSlotIndex
                } else {
                    targetSubId = if (defaultSubId >= 0) defaultSubId else null
                    targetSlotIndex = subscriptions.firstOrNull { it.subscriptionId == targetSubId }?.simSlotIndex
                    fallbackUsed = true
                }
            } else {
                targetSubId = requestedSubId
            }
        } else if (requestedSimIndex != null && requestedSimIndex >= 0) {
            if (canReadSimInfo && subscriptions.isNotEmpty()) {
                val match = subscriptions.firstOrNull { it.simSlotIndex == requestedSimIndex }
                if (match != null) {
                    targetSubId = match.subscriptionId
                    targetSlotIndex = match.simSlotIndex
                } else {
                    targetSubId = if (defaultSubId >= 0) defaultSubId else null
                    targetSlotIndex = subscriptions.firstOrNull { it.subscriptionId == targetSubId }?.simSlotIndex
                    fallbackUsed = true
                }
            } else {
                targetSubId = if (defaultSubId >= 0) defaultSubId else null
                fallbackUsed = true
            }
        } else {
            targetSubId = if (defaultSubId >= 0) defaultSubId else null
            if (canReadSimInfo && targetSubId != null) {
                targetSlotIndex = subscriptions.firstOrNull { it.subscriptionId == targetSubId }?.simSlotIndex
            }
        }

        val manager = try {
            obtainSmsManager(targetSubId)
        } catch (_: Exception) {
            fallbackUsed = true
            targetSubId = null
            targetSlotIndex = null
            try {
                obtainSmsManager(null)
            } catch (_: Exception) {
                null
            }
        } ?: return null

        return ResolvedSimTarget(
            smsManager = manager,
            subscriptionId = targetSubId,
            simSlotIndex = targetSlotIndex,
            simFallbackUsed = fallbackUsed
        )
    }

    private fun obtainSmsManager(subId: Int?): SmsManager? {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val defaultManager = context.getSystemService(SmsManager::class.java) ?: return null
            if (subId != null && subId >= 0) {
                defaultManager.createForSubscriptionId(subId)
            } else {
                defaultManager
            }
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
            @Suppress("DEPRECATION")
            if (subId != null && subId >= 0) {
                SmsManager.getSmsManagerForSubscriptionId(subId)
            } else {
                SmsManager.getDefault()
            }
        } else {
            @Suppress("DEPRECATION")
            SmsManager.getDefault()
        }
    }

    @SuppressLint("MissingPermission")
    private fun readActiveSubscriptionsSafely(): Pair<List<SubscriptionInfo>, Boolean> {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP_MR1) {
            return Pair(emptyList(), false)
        }
        val subManager = try {
            context.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as? SubscriptionManager
        } catch (_: Exception) {
            null
        } ?: return Pair(emptyList(), false)

        if (!hasReadPhoneStatePermission()) {
            return Pair(emptyList(), false)
        }

        return try {
            val list = subManager.activeSubscriptionInfoList ?: emptyList()
            Pair(list, true)
        } catch (_: SecurityException) {
            Pair(emptyList(), false)
        } catch (_: Exception) {
            Pair(emptyList(), false)
        }
    }

    private fun getDefaultSmsSubscriptionIdSafely(): Int {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
            return -1
        }
        return try {
            SubscriptionManager.getDefaultSmsSubscriptionId()
        } catch (_: SecurityException) {
            -1
        } catch (_: Exception) {
            -1
        }
    }

    private fun hasSmsPermission(): Boolean {
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.SEND_SMS
        ) == PackageManager.PERMISSION_GRANTED
    }

    private fun hasReadPhoneStatePermission(): Boolean {
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.READ_PHONE_STATE
        ) == PackageManager.PERMISSION_GRANTED
    }

    private fun isSmsPermissionPermanentlyDenied(): Boolean {
        if (hasSmsPermission()) return false
        val capState = getPermissionState(SMS_PERMISSION_ALIAS)
        if (capState == PermissionState.DENIED) {
            return true
        }
        val act = activity ?: return false
        return capState != PermissionState.PROMPT &&
            !ActivityCompat.shouldShowRequestPermissionRationale(act, Manifest.permission.SEND_SMS)
    }

    private fun buildPermissionDeniedResult(
        permanentlyDenied: Boolean = isSmsPermissionPermanentlyDenied(),
        errorMessage: String? = null
    ): JSObject {
        return JSObject().apply {
            put("sent", false)
            put("success", false)
            put("permissionDenied", true)
            put("permanentlyDenied", permanentlyDenied)
            put("fallback", FALLBACK_WHATSAPP_OR_CLIPBOARD)
            put(
                "error",
                errorMessage ?: if (permanentlyDenied) {
                    "SEND_SMS permission permanently denied"
                } else {
                    "SEND_SMS permission not granted"
                }
            )
        }
    }

    private fun ensureSmsReceiverRegisteredLocked() {
        if (isReceiverRegistered) return
        val filter = IntentFilter().apply {
            addAction(actionSmsSent)
            addAction(actionSmsDelivered)
        }
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context?, intent: Intent?) {
                if (intent == null) return
                handleSmsStatusBroadcast(intent, resultCode)
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("UnspecifiedRegisterReceiverFlag")
            context.registerReceiver(receiver, filter)
        }
        smsStatusReceiver = receiver
        isReceiverRegistered = true
    }

    private fun unregisterSmsReceiverLocked() {
        val receiver = smsStatusReceiver
        if (!isReceiverRegistered || receiver == null) {
            smsStatusReceiver = null
            isReceiverRegistered = false
            return
        }
        try {
            context.unregisterReceiver(receiver)
        } catch (_: IllegalArgumentException) {
            // Receiver was already unregistered
        } catch (_: Exception) {
            // Guard against framework teardown exceptions
        } finally {
            smsStatusReceiver = null
            isReceiverRegistered = false
        }
    }

    private fun recordDeliveryLogLocked(entry: DeliveryLogEntry) {
        while (deliveryLog.size >= MAX_DELIVERY_LOG_ENTRIES) {
            val evicted = deliveryLog.pollFirst() ?: break
            deliveryIndexById.remove(evicted.messageId)
            val staleTimeout = timeoutRunnables.remove(evicted.messageId)
            if (staleTimeout != null) {
                mainHandler.removeCallbacks(staleTimeout)
            }
        }
        deliveryLog.addLast(entry)
        deliveryIndexById[entry.messageId] = entry
    }

    private fun scheduleTimeoutLocked(messageId: String) {
        val runnable = Runnable {
            var snapshot: JSObject? = null
            synchronized(stateLock) {
                timeoutRunnables.remove(messageId)
                val entry = deliveryIndexById[messageId]
                if (entry != null) {
                    if (entry.status == "dispatched") {
                        entry.status = "timeout"
                        entry.errorReason = "Timed out waiting for SMS send confirmation"
                        entry.updatedAtMs = System.currentTimeMillis()
                    }
                    snapshot = entry.toJSObject()
                }
                if (timeoutRunnables.isEmpty()) {
                    unregisterSmsReceiverLocked()
                }
            }
            snapshot?.let { notifyListeners(EVENT_SMS_STATUS_CHANGED, it) }
        }
        timeoutRunnables[messageId] = runnable
        mainHandler.postDelayed(runnable, DELIVERY_TIMEOUT_MS)
    }

    private fun handleSmsStatusBroadcast(intent: Intent, resultCode: Int) {
        val action = intent.action ?: return
        val messageId = intent.getStringExtra(EXTRA_MESSAGE_ID) ?: return
        val partIndex = intent.getIntExtra(EXTRA_PART_INDEX, 0)
        val errorCodeExtra = if (intent.hasExtra("errorCode")) {
            intent.getIntExtra("errorCode", -1)
        } else {
            null
        }

        var updatedPayload: JSObject? = null

        synchronized(stateLock) {
            val entry = deliveryIndexById[messageId] ?: return
            val nowMs = System.currentTimeMillis()
            entry.updatedAtMs = nowMs
            entry.lastResultCode = resultCode
            if (errorCodeExtra != null && errorCodeExtra >= 0) {
                entry.lastErrorCode = errorCodeExtra
            }

            if (action == actionSmsSent) {
                if (entry.seenSentParts.add(partIndex)) {
                    if (resultCode == Activity.RESULT_OK) {
                        entry.sentPartsOk += 1
                    } else {
                        entry.sentPartsFailed += 1
                        entry.errorReason = mapSendErrorReason(resultCode)
                    }
                }
            } else if (action == actionSmsDelivered) {
                if (entry.seenDeliveredParts.add(partIndex)) {
                    val pduStatusFailed = isPduDeliveryFailed(intent)
                    if (resultCode == Activity.RESULT_OK && !pduStatusFailed) {
                        entry.deliveredPartsOk += 1
                    } else {
                        entry.deliveredPartsFailed += 1
                        entry.errorReason = if (pduStatusFailed) {
                            "carrier_delivery_rejected"
                        } else {
                            "delivery_failed"
                        }
                    }
                }
            } else {
                return
            }

            entry.status = computeAggregateStatus(entry)
            updatedPayload = entry.toJSObject()

            val sentComplete = (entry.sentPartsOk + entry.sentPartsFailed) >= entry.totalParts
            val deliveryComplete = !entry.expectDelivery ||
                entry.sentPartsFailed >= entry.totalParts ||
                (entry.deliveredPartsOk + entry.deliveredPartsFailed) >= (entry.totalParts - entry.sentPartsFailed)

            if (sentComplete && deliveryComplete) {
                val timeoutRunnable = timeoutRunnables.remove(messageId)
                if (timeoutRunnable != null) {
                    mainHandler.removeCallbacks(timeoutRunnable)
                }
                if (timeoutRunnables.isEmpty()) {
                    unregisterSmsReceiverLocked()
                }
            }
        }

        updatedPayload?.let { notifyListeners(EVENT_SMS_STATUS_CHANGED, it) }
    }

    private fun computeAggregateStatus(entry: DeliveryLogEntry): String =
        com.spendsense.app.logic.SmsDeliveryLogic.computeAggregateStatus(
            totalParts = entry.totalParts,
            sentOk = entry.sentPartsOk,
            sentFailed = entry.sentPartsFailed,
            deliveredOk = entry.deliveredPartsOk,
            deliveredFailed = entry.deliveredPartsFailed
        )

    private fun isPduDeliveryFailed(intent: Intent): Boolean {
        return try {
            @Suppress("DEPRECATION")
            val pdu = intent.getByteArrayExtra("pdu") ?: return false
            val format = intent.getStringExtra("format")
            val smsMessage = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !format.isNullOrBlank()) {
                SmsMessage.createFromPdu(pdu, format)
            } else {
                @Suppress("DEPRECATION")
                SmsMessage.createFromPdu(pdu)
            } ?: return false
            // 3GPP TP-Status >= 0x40 (64) indicates permanent failure
            smsMessage.status >= 64
        } catch (_: Throwable) {
            false
        }
    }

    private fun mapSendErrorReason(resultCode: Int): String =
        com.spendsense.app.logic.SmsDeliveryLogic.mapSendErrorReason(resultCode)

    private fun detectSmsEncoding(message: String): String {
        return try {
            val metrics = SmsMessage.calculateLength(message, false)
            if (metrics != null && metrics.size >= 4 && metrics[3] == SmsMessage.ENCODING_7BIT) {
                "GSM-7"
            } else {
                "UCS-2"
            }
        } catch (_: Throwable) {
            com.spendsense.app.logic.SmsDeliveryLogic.detectSmsEncoding(message)
        }
    }

    private fun maskPhoneNumber(phone: String): String =
        com.spendsense.app.logic.SmsDeliveryLogic.maskPhoneNumber(phone)
}
