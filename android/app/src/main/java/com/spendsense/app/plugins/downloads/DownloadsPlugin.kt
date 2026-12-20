package com.spendsense.app.plugins.downloads

import android.Manifest
import android.content.ContentValues
import android.content.pm.PackageManager
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File

/**
 * Saves a file into the phone's public Downloads folder (Download/SpendSense),
 * where the Files app and file pickers can see it. An optional `folder` puts it
 * in a sub-folder, e.g. "Statements/Rahul Sharma/2026-12-20"; saving again
 * reuses the same folders.
 *
 * Android 10+ uses MediaStore, which needs no permission. Older versions write
 * the file directly and need the storage permission, which the app declares up
 * to Android 10.
 */
@CapacitorPlugin(name = "Downloads")
class DownloadsPlugin : Plugin() {

    @PluginMethod
    fun save(call: PluginCall) {
        val filename = call.getString("filename")?.takeIf { it.isNotBlank() }
            ?: return call.reject("filename is required")
        val base64 = call.getString("data") ?: return call.reject("data is required")
        val mime = call.getString("mimeType") ?: "application/octet-stream"
        // Each part of the sub-folder is cleaned so it can't climb out of Download/SpendSense.
        val folder = (call.getString("folder") ?: "")
            .split('/')
            .map { part -> part.replace(Regex("[\\\\:*?\"<>|\\p{Cntrl}]"), "").trim().trim('.') }
            .filter { it.isNotEmpty() }
            .joinToString("/")
        val relative = if (folder.isEmpty()) "SpendSense" else "SpendSense/$folder"

        val bytes = try {
            Base64.decode(base64.substringAfter("base64,", base64), Base64.DEFAULT)
        } catch (e: IllegalArgumentException) {
            return call.reject("data is not valid base64")
        }

        try {
            val ret = JSObject()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val resolver = context.contentResolver
                val values = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, filename)
                    put(MediaStore.MediaColumns.MIME_TYPE, mime)
                    put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/$relative")
                    put(MediaStore.MediaColumns.IS_PENDING, 1)
                }
                val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    ?: return call.reject("Couldn't create the file in Downloads")
                try {
                    val stream = resolver.openOutputStream(uri) ?: throw IllegalStateException("Couldn't open the file for writing")
                    stream.use { it.write(bytes) }
                    values.clear()
                    values.put(MediaStore.MediaColumns.IS_PENDING, 0)
                    resolver.update(uri, values, null, null)
                } catch (e: Exception) {
                    // Don't leave a hidden, half-written file behind.
                    try { resolver.delete(uri, null, null) } catch (_: Exception) {}
                    throw e
                }
                ret.put("uri", uri.toString())
            } else {
                val granted = ContextCompat.checkSelfPermission(
                    context, Manifest.permission.WRITE_EXTERNAL_STORAGE
                ) == PackageManager.PERMISSION_GRANTED
                if (!granted) return call.reject("Storage permission needed", "PERMISSION")
                @Suppress("DEPRECATION")
                val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), relative)
                if (!dir.exists()) dir.mkdirs()
                val file = File(dir, filename)
                file.writeBytes(bytes)
                ret.put("uri", file.toURI().toString())
            }
            ret.put("path", "Download/$relative/$filename")
            call.resolve(ret)
        } catch (e: Exception) {
            call.reject("${e.javaClass.simpleName}: ${e.message ?: "Couldn't save to Downloads"}")
        }
    }
}
