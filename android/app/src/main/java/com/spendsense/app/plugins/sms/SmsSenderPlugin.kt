package com.spendsense.app.plugins.sms

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Opens the user's SMS app with a reminder already typed in.
 *
 * SpendSense never sends a text on its own. The user sees the message in their
 * own messaging app and taps Send themselves, so the app needs no SEND_SMS
 * permission. The method names are kept so the JS layer does not change.
 */
@CapacitorPlugin(name = "SmsSender")
class SmsSenderPlugin : Plugin() {

    @PluginMethod
    fun checkPermission(call: PluginCall) {
        call.resolve(JSObject().apply {
            put("granted", true)
            put("composeOnly", true)
        })
    }

    @PluginMethod
    fun requestSmsPermission(call: PluginCall) {
        checkPermission(call)
    }

    @PluginMethod
    fun getSimCards(call: PluginCall) {
        call.resolve(JSObject().apply {
            put("sims", JSArray())
            put("canReadSimInfo", false)
            put("permissionFallback", true)
            put("reason", "COMPOSE_ONLY")
        })
    }

    @PluginMethod
    fun sendSms(call: PluginCall) {
        val phoneNumber = (call.getString("phoneNumber") ?: call.getString("to")).orEmpty()
        val message = call.getString("message") ?: call.getString("body")

        if (message.isNullOrBlank()) {
            call.reject("Message is required")
            return
        }

        val digits = phoneNumber.filter { it.isDigit() || it == '+' }
        val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(digits))).apply {
            putExtra("sms_body", message)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }

        try {
            (activity ?: context).startActivity(intent)
            call.resolve(JSObject().apply {
                put("success", true)
                put("sent", false)
                put("composed", true)
            })
        } catch (e: ActivityNotFoundException) {
            call.resolve(JSObject().apply {
                put("success", false)
                put("sent", false)
                put("error", "No SMS app found on this phone")
            })
        }
    }

    @PluginMethod
    fun getDeliveryLog(call: PluginCall) {
        call.resolve(JSObject().apply { put("entries", JSArray()) })
    }

    @PluginMethod
    fun clearDeliveryLog(call: PluginCall) {
        call.resolve(JSObject().apply { put("cleared", 0) })
    }
}
