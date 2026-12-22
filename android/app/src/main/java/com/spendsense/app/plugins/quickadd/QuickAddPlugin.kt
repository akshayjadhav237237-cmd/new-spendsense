package com.spendsense.app.plugins.quickadd

import android.Manifest
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.RemoteInput
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.spendsense.app.MainActivity
import com.spendsense.app.R
import org.json.JSONArray
import org.json.JSONObject

@CapacitorPlugin(
    name = "QuickAdd",
    permissions = [
        Permission(
            strings = [Manifest.permission.POST_NOTIFICATIONS],
            alias = "notifications"
        )
    ]
)
class QuickAddPlugin : Plugin() {

    internal data class NotificationPermissionEvaluation(
        val state: String,
        val permanentlyDenied: Boolean,
        val areNotificationsEnabled: Boolean
    )

    companion object {
        const val PREFS_NAME = "SpendSensePrefs"
        const val QUEUE_KEY = "ss_quick_queue"
        const val QUEUE_SEQ_KEY = "ss_quick_queue_seq"
        const val NOTIFICATION_ENABLED_KEY = "quick_add_notification_enabled"
        const val NOTIF_PERM_REQUEST_COUNT_KEY = "notif_perm_request_count"
        const val NOTIF_PERM_SAW_RATIONALE_KEY = "notif_perm_saw_rationale"
        const val NOTIFICATION_CHANNEL_ID = "spendsense_quick_add"
        const val NOTIFICATION_ID = 1001
        const val KEY_TEXT_REPLY = "key_text_reply"
        const val ACTION_QUICK_ADD_REPLY = "com.spendsense.app.ACTION_QUICK_ADD_REPLY"

        fun actionQuickAddReply(context: Context): String =
            "${context.packageName}.ACTION_QUICK_ADD_REPLY"

        internal fun evaluateNotificationPermission(
            context: Context,
            activity: Activity?
        ): NotificationPermissionEvaluation {
            val areNotificationsEnabled = NotificationManagerCompat.from(context).areNotificationsEnabled()
            val runtimeGranted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.POST_NOTIFICATIONS
                ) == PackageManager.PERMISSION_GRANTED
            } else {
                true
            }

            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val requestCount = prefs.getInt(NOTIF_PERM_REQUEST_COUNT_KEY, 0)
            val sawRationale = prefs.getBoolean(NOTIF_PERM_SAW_RATIONALE_KEY, false)
            val shouldShowRationale = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                !runtimeGranted &&
                activity != null &&
                ActivityCompat.shouldShowRequestPermissionRationale(
                    activity,
                    Manifest.permission.POST_NOTIFICATIONS
                )

            if (shouldShowRationale && !sawRationale) {
                prefs.edit().putBoolean(NOTIF_PERM_SAW_RATIONALE_KEY, true).apply()
            }

            val res = com.spendsense.app.logic.QuickAddLogic.evaluatePermissionState(
                sdkInt = Build.VERSION.SDK_INT,
                areNotificationsEnabled = areNotificationsEnabled,
                runtimeGranted = runtimeGranted,
                shouldShowRationale = shouldShowRationale,
                requestCount = requestCount,
                sawRationale = sawRationale
            )
            return NotificationPermissionEvaluation(
                state = res.state,
                permanentlyDenied = res.permanentlyDenied,
                areNotificationsEnabled = res.areNotificationsEnabled
            )
        }

        internal fun buildPermissionPayload(
            context: Context,
            activity: Activity?
        ): JSObject {
            val eval = evaluateNotificationPermission(context, activity)
            return JSObject().apply {
                put("notifications", eval.state)
                put("permanentlyDenied", eval.permanentlyDenied)
                put("areNotificationsEnabled", eval.areNotificationsEnabled)
                put("apiLevel", Build.VERSION.SDK_INT)
            }
        }

        internal fun showQuickAddNotification(
            context: Context,
            statusText: String? = null
        ): Boolean {
            if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) {
                return false
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                val granted = ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.POST_NOTIFICATIONS
                ) == PackageManager.PERMISSION_GRANTED
                if (!granted) {
                    return false
                }
            }

            val notificationManager =
                context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val channel = NotificationChannel(
                    NOTIFICATION_CHANNEL_ID,
                    context.getString(R.string.quickadd_channel_name),
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = context.getString(R.string.quickadd_channel_description)
                    setShowBadge(false)
                }
                notificationManager.createNotificationChannel(channel)
            }

            val launchIntent = Intent(context, MainActivity::class.java).apply {
                setPackage(context.packageName)
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val launchFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            } else {
                PendingIntent.FLAG_UPDATE_CURRENT
            }
            val pendingLaunch = PendingIntent.getActivity(
                context,
                0,
                launchIntent,
                launchFlags
            )

            val remoteInput = RemoteInput.Builder(KEY_TEXT_REPLY)
                .setLabel(context.getString(R.string.quickadd_reply_hint))
                .build()

            // Android 14+ (API 34+) throws IllegalArgumentException for mutable PendingIntents
            // unless the wrapped Intent uses an explicit component (and package).
            val replyIntent = Intent(context, QuickAddNotificationReceiver::class.java).apply {
                action = actionQuickAddReply(context)
                setPackage(context.packageName)
            }
            val replyFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
            } else {
                PendingIntent.FLAG_UPDATE_CURRENT
            }
            val pendingReply = PendingIntent.getBroadcast(
                context,
                1,
                replyIntent,
                replyFlags
            )

            val action = NotificationCompat.Action.Builder(
                R.drawable.ic_notification,
                context.getString(R.string.quickadd_action_label),
                pendingReply
            )
                .addRemoteInput(remoteInput)
                .setAllowGeneratedReplies(false)
                .build()

            val bodyText = statusText ?: context.getString(R.string.quickadd_notification_text)
            val notification = NotificationCompat.Builder(context, NOTIFICATION_CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_notification)
                .setContentTitle(context.getString(R.string.quickadd_notification_title))
                .setContentText(bodyText)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setContentIntent(pendingLaunch)
                .addAction(action)
                .build()

            return try {
                notificationManager.notify(NOTIFICATION_ID, notification)
                true
            } catch (_: SecurityException) {
                false
            }
        }
    }

    @PluginMethod
    override fun checkPermissions(call: PluginCall) {
        call.resolve(buildPermissionPayload(context, activity))
    }

    @PluginMethod
    fun checkNotificationPermission(call: PluginCall) {
        call.resolve(buildPermissionPayload(context, activity))
    }

    @PluginMethod
    override fun requestPermissions(call: PluginCall) {
        requestNotificationPermissionInternal(call, "notificationPermissionCallback")
    }

    @PluginMethod
    fun requestNotificationPermission(call: PluginCall) {
        requestNotificationPermissionInternal(call, "notificationPermissionCallback")
    }

    private fun requestNotificationPermissionInternal(call: PluginCall, callbackName: String) {
        val eval = evaluateNotificationPermission(context, activity)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            eval.state == "granted" ||
            eval.permanentlyDenied ||
            activity == null
        ) {
            call.resolve(buildPermissionPayload(context, activity))
            return
        }

        requestPermissionForAlias("notifications", call, callbackName)
    }

    private fun recordPermissionRequestAttempt() {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val currentCount = prefs.getInt(NOTIF_PERM_REQUEST_COUNT_KEY, 0)
        val act = activity
        val sawRationale = act != null &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ActivityCompat.shouldShowRequestPermissionRationale(
                act,
                Manifest.permission.POST_NOTIFICATIONS
            )
        prefs.edit().apply {
            putInt(NOTIF_PERM_REQUEST_COUNT_KEY, currentCount + 1)
            if (sawRationale) {
                putBoolean(NOTIF_PERM_SAW_RATIONALE_KEY, true)
            }
            commit()
        }
    }

    @PermissionCallback
    private fun notificationPermissionCallback(call: PluginCall) {
        recordPermissionRequestAttempt()
        call.resolve(buildPermissionPayload(context, activity))
    }

    @PluginMethod
    fun drainQueue(call: PluginCall) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        synchronized(QuickAddPlugin::class.java) {
            val jsonStr = prefs.getString(QUEUE_KEY, "[]") ?: "[]"
            val items = JSArray()
            try {
                val arr = JSONArray(jsonStr)
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val jsObj = JSObject()
                    val keys = obj.keys()
                    while (keys.hasNext()) {
                        val key = keys.next()
                        jsObj.put(key, obj.get(key))
                    }
                    items.put(jsObj)
                }
            } catch (e: Exception) {
                call.reject("Failed to parse queue: ${e.message}", e)
                return
            }

            val ret = JSObject()
            ret.put("items", items)
            call.resolve(ret)
        }
    }

    @PluginMethod
    fun clearQueue(call: PluginCall) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val drainedIds = call.getArray("drainedIds")

        synchronized(QuickAddPlugin::class.java) {
            if (drainedIds == null) {
                // Explicit full clear when drainedIds is omitted
                prefs.edit().putString(QUEUE_KEY, "[]").commit()
            } else if (drainedIds.length() > 0) {
                val currentStr = prefs.getString(QUEUE_KEY, "[]") ?: "[]"
                try {
                    val currentArr = JSONArray(currentStr)
                    val remainingArr = JSONArray()
                    val toRemove = HashSet<String>()
                    for (i in 0 until drainedIds.length()) {
                        val value = drainedIds.optString(i, "")
                        if (value.isNotEmpty()) {
                            toRemove.add(value)
                        }
                    }

                    for (i in 0 until currentArr.length()) {
                        val obj = currentArr.optJSONObject(i) ?: continue
                        val id = obj.optString("id", "")
                        val queueId = obj.optString("queueId", "")
                        val shouldRemove = (id.isNotEmpty() && toRemove.contains(id)) ||
                            (queueId.isNotEmpty() && toRemove.contains(queueId))
                        if (!shouldRemove) {
                            remainingArr.put(obj)
                        }
                    }
                    prefs.edit().putString(QUEUE_KEY, remainingArr.toString()).commit()
                } catch (e: Exception) {
                    call.reject("Failed to update queue: ${e.message}", e)
                    return
                }
            }

            val ret = JSObject()
            ret.put("success", true)
            call.resolve(ret)
        }
    }

    @PluginMethod
    fun openSettings(call: PluginCall) {
        try {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                    putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
            } else {
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.fromParts("package", context.packageName, null)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
            }
            try {
                context.startActivity(intent)
            } catch (_: Exception) {
                val fallbackIntent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.fromParts("package", context.packageName, null)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(fallbackIntent)
            }
            call.resolve(JSObject().put("success", true))
        } catch (e: Exception) {
            call.reject("Could not open settings: ${e.message}", e)
        }
    }

    @PluginMethod
    fun updateWidgetSpentToday(call: PluginCall) {
        val spentToday = call.getDouble("spentToday") ?: 0.0
        val spentMonth = call.getDouble("spentMonth")
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val editor = prefs.edit().putFloat("widget_spent_today", spentToday.toFloat())
        if (spentMonth != null && spentMonth >= 0.0) {
            editor.putFloat("widget_spent_month", spentMonth.toFloat())
        }
        call.getString("currencySymbol")?.let {
            editor.putString(SpendSenseWidgetProvider.KEY_CURRENCY_SYMBOL, it)
        }
        call.getBoolean("hideAmounts")?.let {
            editor.putBoolean(SpendSenseWidgetProvider.KEY_HIDE_AMOUNTS, it)
        }
        editor.commit()

        SpendSenseWidgetProvider.refreshAllWidgets(context)
        call.resolve(JSObject().put("success", true))
    }

    @PluginMethod
    fun togglePersistentNotification(call: PluginCall) {
        val enabled = call.getBoolean("enabled") ?: false
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val notificationManager =
            context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        if (!enabled) {
            notificationManager.cancel(NOTIFICATION_ID)
            prefs.edit().putBoolean(NOTIFICATION_ENABLED_KEY, false).commit()
            call.resolve(JSObject().put("enabled", false))
            return
        }

        val eval = evaluateNotificationPermission(context, activity)
        if (eval.state == "granted") {
            val posted = showQuickAddNotification(context, null)
            prefs.edit().putBoolean(NOTIFICATION_ENABLED_KEY, posted).commit()
            call.resolve(buildPermissionPayload(context, activity).apply {
                put("enabled", posted)
            })
            return
        }

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || eval.permanentlyDenied || activity == null) {
            prefs.edit().putBoolean(NOTIFICATION_ENABLED_KEY, false).commit()
            call.resolve(buildPermissionPayload(context, activity).apply {
                put("enabled", false)
            })
            return
        }

        requestPermissionForAlias("notifications", call, "toggleNotificationPermissionCallback")
    }

    @PermissionCallback
    private fun toggleNotificationPermissionCallback(call: PluginCall) {
        recordPermissionRequestAttempt()
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val eval = evaluateNotificationPermission(context, activity)
        val posted = if (eval.state == "granted") {
            showQuickAddNotification(context, null)
        } else {
            false
        }
        prefs.edit().putBoolean(NOTIFICATION_ENABLED_KEY, posted).commit()
        call.resolve(buildPermissionPayload(context, activity).apply {
            put("enabled", posted)
        })
    }
}
