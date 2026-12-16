package com.spendsense.app.plugins.privacy

import android.content.Context
import android.view.WindowManager
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "PrivacyScreen")
class PrivacyScreenPlugin : Plugin() {

    @PluginMethod
    fun enable(call: PluginCall) {
        activity?.runOnUiThread {
            activity?.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
            context.getSharedPreferences("SpendSensePrefs", Context.MODE_PRIVATE)
                .edit()
                .putBoolean("flag_secure_enabled", true)
                .apply()
            call.resolve()
        }
    }

    @PluginMethod
    fun disable(call: PluginCall) {
        activity?.runOnUiThread {
            activity?.window?.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
            context.getSharedPreferences("SpendSensePrefs", Context.MODE_PRIVATE)
                .edit()
                .putBoolean("flag_secure_enabled", false)
                .apply()
            call.resolve()
        }
    }

    @PluginMethod
    fun isEnabled(call: PluginCall) {
        val window = activity?.window
        val flags = window?.attributes?.flags ?: 0
        val isSecure = (flags and WindowManager.LayoutParams.FLAG_SECURE) != 0
        val ret = JSObject()
        ret.put("enabled", isSecure)
        call.resolve(ret)
    }

    @PluginMethod
    fun toggle(call: PluginCall) {
        activity?.runOnUiThread {
            val window = activity?.window
            val flags = window?.attributes?.flags ?: 0
            val isSecure = (flags and WindowManager.LayoutParams.FLAG_SECURE) != 0
            val newSecure = !isSecure
            if (newSecure) {
                window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
            } else {
                window?.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
            }
            context.getSharedPreferences("SpendSensePrefs", Context.MODE_PRIVATE)
                .edit()
                .putBoolean("flag_secure_enabled", newSecure)
                .apply()
            val ret = JSObject()
            ret.put("enabled", newSecure)
            call.resolve(ret)
        }
    }
}
