package com.spendsense.app.plugins.contacts

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.provider.ContactsContract
import android.provider.Settings
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Lets the user pick one phone number from the system contacts app.
 *
 * The system picker hands back only the row the user tapped, with a one-time
 * read grant, so SpendSense never needs READ_CONTACTS and never sees the rest
 * of the address book.
 */
@CapacitorPlugin(name = "ContactPicker")
class ContactPickerPlugin : Plugin() {

    @PluginMethod
    fun checkPermission(call: PluginCall) {
        call.resolve(grantedStatus())
    }

    @PluginMethod
    fun requestPermission(call: PluginCall) {
        call.resolve(grantedStatus())
    }

    @PluginMethod
    fun pickContact(call: PluginCall) {
        val intent = Intent(Intent.ACTION_PICK, ContactsContract.CommonDataKinds.Phone.CONTENT_URI)
        try {
            startActivityForResult(call, intent, "pickContactResult")
        } catch (ex: ActivityNotFoundException) {
            call.reject("No contacts app on this phone", "CONTACTS_UNAVAILABLE", ex)
        } catch (ex: Exception) {
            call.reject("Couldn't open contacts: ${ex.message}", "PICKER_FAILED", ex)
        }
    }

    @PluginMethod
    fun openAppSettings(call: PluginCall) {
        val act = activity
        if (act == null) {
            call.reject("Activity unavailable", "UNAVAILABLE")
            return
        }
        try {
            act.startActivity(
                Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", act.packageName, null)
                )
            )
            call.resolve()
        } catch (ex: Exception) {
            call.reject("Couldn't open app settings: ${ex.message}", "SETTINGS_FAILED", ex)
        }
    }

    @ActivityCallback
    private fun pickContactResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val uri: Uri? = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            call.resolve(cancelledPayload())
            return
        }

        try {
            val ctx = context
            val projection = arrayOf(
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                ContactsContract.CommonDataKinds.Phone.NUMBER,
                ContactsContract.CommonDataKinds.Phone.TYPE,
                ContactsContract.CommonDataKinds.Phone.LABEL
            )
            ctx.contentResolver.query(uri, projection, null, null, null)?.use { cursor ->
                if (!cursor.moveToFirst()) {
                    call.reject("That contact couldn't be loaded", "CONTACT_NOT_FOUND")
                    return
                }
                val name = cursor.getString(0)?.trim().orEmpty()
                val number = normalizePhoneNumber(cursor.getString(1))
                val label = if (!cursor.isNull(2)) {
                    ContactsContract.CommonDataKinds.Phone
                        .getTypeLabel(ctx.resources, cursor.getInt(2), cursor.getString(3))
                        ?.toString()?.trim().orEmpty()
                } else ""

                val numbers = JSArray()
                val details = JSArray()
                if (number.isNotEmpty()) {
                    numbers.put(number)
                    details.put(JSObject().apply {
                        put("number", number)
                        if (label.isNotEmpty()) put("label", label)
                    })
                }
                call.resolve(JSObject().apply {
                    put("cancelled", false)
                    put("name", name)
                    put("numbers", numbers)
                    put("numberDetails", details)
                })
                return
            }
            call.reject("That contact couldn't be loaded", "CONTACT_NOT_FOUND")
        } catch (ex: Exception) {
            call.reject("Couldn't read that contact: ${ex.message}", "READ_FAILED", ex)
        }
    }

    private fun grantedStatus(): JSObject = JSObject().apply {
        put("contacts", "granted")
        put("permanentlyDenied", false)
    }

    private fun cancelledPayload(): JSObject = JSObject().apply {
        put("cancelled", true)
        put("name", "")
        put("numbers", JSArray())
        put("numberDetails", JSArray())
    }

    companion object {
        internal fun normalizePhoneNumber(raw: String?): String =
            com.spendsense.app.logic.ContactNormalizerLogic.normalizePhoneNumber(raw)
    }
}
