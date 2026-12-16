package com.spendsense.app.plugins.contacts

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.ContactsContract
import android.provider.Settings
import androidx.activity.result.ActivityResult
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

@CapacitorPlugin(
    name = "ContactPicker",
    permissions = [
        Permission(
            strings = [Manifest.permission.READ_CONTACTS],
            alias = "contacts"
        )
    ]
)
class ContactPickerPlugin : Plugin() {

    @PluginMethod
    fun checkPermission(call: PluginCall) {
        call.resolve(buildPermissionStatus(afterRequest = false))
    }

    @PluginMethod
    fun requestPermission(call: PluginCall) {
        val current = buildPermissionStatus(afterRequest = false)
        if (current.getString("contacts") == "granted") {
            clearAskedContactsPermission()
            call.resolve(current)
            return
        }
        requestPermissionForAlias(CONTACTS_ALIAS, call, "contactsPermsCallback")
    }

    @PluginMethod
    fun pickContact(call: PluginCall) {
        val status = buildPermissionStatus(afterRequest = false)
        if (status.getString("contacts") == "granted") {
            clearAskedContactsPermission()
            launchContactPicker(call)
            return
        }
        requestPermissionForAlias(CONTACTS_ALIAS, call, "pickContactPermsCallback")
    }

    @PluginMethod
    fun openAppSettings(call: PluginCall) {
        val act = activity
        val ctx = context
        if (act == null || ctx == null) {
            call.reject("Activity unavailable", "UNAVAILABLE")
            return
        }
        try {
            val intent = Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", ctx.packageName, null)
            )
            act.startActivity(intent)
            call.resolve()
        } catch (ex: Exception) {
            call.reject("Could not open app settings: ${ex.message}", "SETTINGS_FAILED", ex)
        }
    }

    @PermissionCallback
    private fun contactsPermsCallback(call: PluginCall?) {
        if (call == null) return
        val granted = isContactsPermissionGranted()
        if (granted) {
            clearAskedContactsPermission()
        } else {
            markAskedContactsPermission()
        }
        call.resolve(buildPermissionStatus(afterRequest = !granted))
    }

    @PermissionCallback
    private fun pickContactPermsCallback(call: PluginCall?) {
        if (call == null) return
        val granted = isContactsPermissionGranted()
        if (!granted) {
            markAskedContactsPermission()
            val status = buildPermissionStatus(afterRequest = true)
            val permanentlyDenied = status.optBoolean("permanentlyDenied", false)
            val code = if (permanentlyDenied) "PERMISSION_PERMANENTLY_DENIED" else "PERMISSION_DENIED"
            val msg = if (permanentlyDenied) {
                "Contacts permission is permanently denied"
            } else {
                "Contacts permission was denied"
            }
            call.reject(msg, code)
            return
        }
        clearAskedContactsPermission()
        launchContactPicker(call)
    }

    private fun launchContactPicker(call: PluginCall) {
        val intent = Intent(Intent.ACTION_PICK, ContactsContract.Contacts.CONTENT_URI)
        try {
            startActivityForResult(call, intent, "pickContactResult")
        } catch (ex: ActivityNotFoundException) {
            call.reject("No contacts app available on this device", "CONTACTS_UNAVAILABLE", ex)
        } catch (ex: Exception) {
            call.reject("Failed to open contact picker: ${ex.message}", "PICKER_FAILED", ex)
        }
    }

    @ActivityCallback
    private fun pickContactResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return

        if (result.resultCode != Activity.RESULT_OK) {
            call.resolve(cancelledPayload())
            return
        }

        val contactUri: Uri? = result.data?.data
        if (contactUri == null) {
            call.resolve(cancelledPayload())
            return
        }

        try {
            val picked = readContactFromUri(contactUri)
            if (picked == null) {
                call.reject("Selected contact could not be loaded", "CONTACT_NOT_FOUND")
                return
            }
            call.resolve(picked)
        } catch (secEx: SecurityException) {
            call.reject(
                "Contacts permission is required to read the selected contact",
                "PERMISSION_DENIED",
                secEx
            )
        } catch (ex: Exception) {
            call.reject("Failed to read contact details: ${ex.message}", "READ_FAILED", ex)
        }
    }

    private fun readContactFromUri(contactUri: Uri): JSObject? {
        val ctx = context ?: return null
        val resolver = ctx.contentResolver

        var contactId: String? = null
        var displayName = ""

        val contactProjection = arrayOf(
            ContactsContract.Contacts._ID,
            ContactsContract.Contacts.DISPLAY_NAME_PRIMARY
        )

        resolver.query(contactUri, contactProjection, null, null, null)?.use { cursor ->
            if (!cursor.moveToFirst()) {
                return null
            }
            val idCol = cursor.getColumnIndex(ContactsContract.Contacts._ID)
            val nameCol = cursor.getColumnIndex(ContactsContract.Contacts.DISPLAY_NAME_PRIMARY)
            if (idCol >= 0) {
                contactId = cursor.getString(idCol)
            }
            if (nameCol >= 0) {
                displayName = cursor.getString(nameCol)?.trim() ?: ""
            }
        } ?: return null

        val resolvedContactId = contactId ?: return null

        val numbersArray = JSArray()
        val detailsArray = JSArray()
        val seenNumbers = HashSet<String>()

        val phoneProjection = arrayOf(
            ContactsContract.CommonDataKinds.Phone.NUMBER,
            ContactsContract.CommonDataKinds.Phone.TYPE,
            ContactsContract.CommonDataKinds.Phone.LABEL
        )
        val selection = "${ContactsContract.CommonDataKinds.Phone.CONTACT_ID} = ?"
        val selectionArgs = arrayOf(resolvedContactId)
        val sortOrder =
            "${ContactsContract.CommonDataKinds.Phone.IS_SUPER_PRIMARY} DESC, " +
                "${ContactsContract.CommonDataKinds.Phone.IS_PRIMARY} DESC"

        resolver.query(
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
            phoneProjection,
            selection,
            selectionArgs,
            sortOrder
        )?.use { phoneCursor ->
            val numCol = phoneCursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
            val typeCol = phoneCursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.TYPE)
            val labelCol = phoneCursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.LABEL)
            val resources = ctx.resources

            while (phoneCursor.moveToNext()) {
                val rawNumber = if (numCol >= 0) phoneCursor.getString(numCol) else null
                val normalized = normalizePhoneNumber(rawNumber)
                if (normalized.isEmpty() || !seenNumbers.add(normalized)) {
                    continue
                }

                val label = if (typeCol >= 0 && !phoneCursor.isNull(typeCol)) {
                    val phoneType = phoneCursor.getInt(typeCol)
                    val customLabel = if (labelCol >= 0 && !phoneCursor.isNull(labelCol)) {
                        phoneCursor.getString(labelCol)
                    } else {
                        null
                    }
                    ContactsContract.CommonDataKinds.Phone
                        .getTypeLabel(resources, phoneType, customLabel)
                        ?.toString()
                        ?.trim()
                        ?: ""
                } else {
                    ""
                }

                numbersArray.put(normalized)
                detailsArray.put(
                    JSObject().apply {
                        put("number", normalized)
                        if (label.isNotEmpty()) {
                            put("label", label)
                        }
                    }
                )
            }
        }

        return JSObject().apply {
            put("cancelled", false)
            put("name", displayName)
            put("numbers", numbersArray)
            put("numberDetails", detailsArray)
        }
    }

    private fun isContactsPermissionGranted(): Boolean {
        val ctx = context ?: return false
        return ContextCompat.checkSelfPermission(
            ctx,
            Manifest.permission.READ_CONTACTS
        ) == PackageManager.PERMISSION_GRANTED
    }

    private fun buildPermissionStatus(afterRequest: Boolean): JSObject {
        val act = activity
        val granted = isContactsPermissionGranted()

        val state: String
        val permanentlyDenied: Boolean

        if (granted) {
            state = "granted"
            permanentlyDenied = false
        } else {
            val showRationale = act != null &&
                ActivityCompat.shouldShowRequestPermissionRationale(
                    act,
                    Manifest.permission.READ_CONTACTS
                )
            val hasAskedBefore = afterRequest || hasAskedContactsPermission()

            when {
                showRationale -> {
                    state = "prompt-with-rationale"
                    permanentlyDenied = false
                }
                hasAskedBefore -> {
                    state = "denied"
                    permanentlyDenied = true
                }
                else -> {
                    state = "prompt"
                    permanentlyDenied = false
                }
            }
        }

        return JSObject().apply {
            put("contacts", state)
            put("permanentlyDenied", permanentlyDenied)
        }
    }

    private fun hasAskedContactsPermission(): Boolean {
        val prefs = context?.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE) ?: return false
        return prefs.getBoolean(KEY_ASKED_CONTACTS, false)
    }

    private fun markAskedContactsPermission() {
        context?.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            ?.edit()
            ?.putBoolean(KEY_ASKED_CONTACTS, true)
            ?.apply()
    }

    private fun clearAskedContactsPermission() {
        context?.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            ?.edit()
            ?.remove(KEY_ASKED_CONTACTS)
            ?.apply()
    }

    private fun cancelledPayload(): JSObject {
        return JSObject().apply {
            put("cancelled", true)
            put("name", "")
            put("numbers", JSArray())
            put("numberDetails", JSArray())
        }
    }

    companion object {
        const val CONTACTS_ALIAS = "contacts"
        private const val PREFS_NAME = "spendsense_contact_picker_prefs"
        private const val KEY_ASKED_CONTACTS = "asked_read_contacts"

        internal fun normalizePhoneNumber(raw: String?): String =
            com.spendsense.app.logic.ContactNormalizerLogic.normalizePhoneNumber(raw)
    }
}
