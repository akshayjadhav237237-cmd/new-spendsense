package com.spendsense.app.plugins.ocr

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.mlkit.common.MlKitException
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.io.File
import java.io.FileInputStream
import java.io.InputStream
import java.util.concurrent.Executors

@CapacitorPlugin(name = "OcrScanner")
class OcrScannerPlugin : Plugin() {

    companion object {
        private const val MAX_OCR_LONG_EDGE = 1600
    }

    private val recognizer by lazy {
        TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
    }

    private val executor = Executors.newSingleThreadExecutor()

    private sealed class ImageSource {
        data class LocalFile(val file: File) : ImageSource()
        data class ContentUri(val uri: Uri) : ImageSource()
    }

    private fun resolveImageSource(rawPath: String): ImageSource? {
        val trimmed = rawPath.trim()
        if (trimmed.isEmpty()) return null

        if (trimmed.startsWith("content://")) {
            return ImageSource.ContentUri(Uri.parse(trimmed))
        }

        val resolvedFile = when {
            trimmed.startsWith("file://") -> {
                val parsedPath = Uri.parse(trimmed).path
                if (parsedPath.isNullOrBlank()) null else File(parsedPath)
            }
            trimmed.startsWith("/") -> File(trimmed)
            else -> {
                // Capacitor Directory.Data relative paths (e.g. "receipts/rcpt_123.jpg")
                File(context.filesDir, trimmed)
            }
        }

        return if (resolvedFile != null && resolvedFile.exists() && resolvedFile.isFile) {
            ImageSource.LocalFile(resolvedFile)
        } else {
            null
        }
    }

    private fun openStream(source: ImageSource): InputStream? {
        return when (source) {
            is ImageSource.LocalFile -> FileInputStream(source.file)
            is ImageSource.ContentUri -> context.contentResolver.openInputStream(source.uri)
        }
    }

    private fun readExifOrientation(source: ImageSource): Int {
        return try {
            when (source) {
                is ImageSource.LocalFile -> {
                    ExifInterface(source.file.absolutePath).getAttributeInt(
                        ExifInterface.TAG_ORIENTATION,
                        ExifInterface.ORIENTATION_NORMAL
                    )
                }
                is ImageSource.ContentUri -> {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                        context.contentResolver.openInputStream(source.uri)?.use { stream ->
                            ExifInterface(stream).getAttributeInt(
                                ExifInterface.TAG_ORIENTATION,
                                ExifInterface.ORIENTATION_NORMAL
                            )
                        } ?: ExifInterface.ORIENTATION_NORMAL
                    } else {
                        ExifInterface.ORIENTATION_NORMAL
                    }
                }
            }
        } catch (_: Exception) {
            ExifInterface.ORIENTATION_NORMAL
        }
    }

    private fun calculateInSampleSize(width: Int, height: Int, maxLongEdge: Int): Int =
        com.spendsense.app.logic.OcrImageMathLogic.calculateInSampleSize(width, height, maxLongEdge)

    private fun decodeSampledBitmap(source: ImageSource, maxLongEdge: Int): Bitmap? {
        val boundsOptions = BitmapFactory.Options().apply {
            inJustDecodeBounds = true
        }
        openStream(source)?.use { stream ->
            BitmapFactory.decodeStream(stream, null, boundsOptions)
        }

        val rawWidth = boundsOptions.outWidth
        val rawHeight = boundsOptions.outHeight
        if (rawWidth <= 0 || rawHeight <= 0) {
            return null
        }

        var sampleSize = calculateInSampleSize(rawWidth, rawHeight, maxLongEdge)
        for (attempt in 0 until 3) {
            val decodeOptions = BitmapFactory.Options().apply {
                inSampleSize = sampleSize
                inPreferredConfig = Bitmap.Config.ARGB_8888
            }
            try {
                val decoded = openStream(source)?.use { stream ->
                    BitmapFactory.decodeStream(stream, null, decodeOptions)
                }
                if (decoded != null) {
                    return decoded
                }
            } catch (_: OutOfMemoryError) {
                sampleSize *= 2
            }
        }
        return null
    }

    private fun transformUprightAndScale(
        bitmap: Bitmap,
        orientation: Int,
        maxLongEdge: Int
    ): Bitmap {
        val matrix = Matrix()
        val currentLongEdge = maxOf(bitmap.width, bitmap.height)
        val scale = if (currentLongEdge > maxLongEdge) {
            maxLongEdge.toFloat() / currentLongEdge.toFloat()
        } else {
            1f
        }

        if (scale < 1f) {
            matrix.postScale(scale, scale)
        }

        var needsTransform = scale < 1f
        when (orientation) {
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> {
                matrix.postScale(-1f, 1f)
                needsTransform = true
            }
            ExifInterface.ORIENTATION_ROTATE_180 -> {
                matrix.postRotate(180f)
                needsTransform = true
            }
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> {
                matrix.postScale(1f, -1f)
                needsTransform = true
            }
            ExifInterface.ORIENTATION_TRANSPOSE -> {
                matrix.postRotate(90f)
                matrix.postScale(-1f, 1f)
                needsTransform = true
            }
            ExifInterface.ORIENTATION_ROTATE_90 -> {
                matrix.postRotate(90f)
                needsTransform = true
            }
            ExifInterface.ORIENTATION_TRANSVERSE -> {
                matrix.postRotate(270f)
                matrix.postScale(-1f, 1f)
                needsTransform = true
            }
            ExifInterface.ORIENTATION_ROTATE_270 -> {
                matrix.postRotate(270f)
                needsTransform = true
            }
        }

        if (!needsTransform) {
            return bitmap
        }

        val transformed = Bitmap.createBitmap(
            bitmap,
            0,
            0,
            bitmap.width,
            bitmap.height,
            matrix,
            true
        )
        if (transformed !== bitmap) {
            bitmap.recycle()
        }
        return transformed
    }

    @PluginMethod
    fun scanReceipt(call: PluginCall) {
        val filePath = call.getString("filePath")
        if (filePath.isNullOrBlank()) {
            call.reject("filePath is required")
            return
        }

        val source = resolveImageSource(filePath)
        if (source == null) {
            call.reject("File does not exist at path: $filePath")
            return
        }

        executor.execute {
            var uprightBitmap: Bitmap? = null
            try {
                val orientation = readExifOrientation(source)
                val sampledBitmap = decodeSampledBitmap(source, MAX_OCR_LONG_EDGE)
                if (sampledBitmap == null) {
                    call.reject("Unsupported or unreadable image at path: $filePath")
                    return@execute
                }

                uprightBitmap = transformUprightAndScale(
                    sampledBitmap,
                    orientation,
                    MAX_OCR_LONG_EDGE
                )

                val image = InputImage.fromBitmap(uprightBitmap, 0)
                val bitmapToRecycle = uprightBitmap

                recognizer.process(image)
                    .addOnSuccessListener { visionText ->
                        val result = JSObject()
                        result.put("rawText", visionText.text)

                        val blocksArray = JSArray()
                        for (block in visionText.textBlocks) {
                            val bObj = JSObject()
                            bObj.put("text", block.text)

                            val linesArray = JSArray()
                            for (line in block.lines) {
                                linesArray.put(line.text)
                            }
                            bObj.put("lines", linesArray)
                            blocksArray.put(bObj)
                        }

                        result.put("blocks", blocksArray)
                        call.resolve(result)
                    }
                    .addOnFailureListener { e ->
                        if (e is MlKitException && e.errorCode == MlKitException.UNAVAILABLE) {
                            call.reject("The scanner is still getting ready. Try again in a minute.", "OCR_NOT_READY", e)
                        } else {
                            call.reject("Couldn't read this receipt. Try a clearer photo.", e)
                        }
                    }
                    .addOnCompleteListener {
                        if (!bitmapToRecycle.isRecycled) {
                            bitmapToRecycle.recycle()
                        }
                    }
            } catch (e: OutOfMemoryError) {
                if (uprightBitmap != null && !uprightBitmap.isRecycled) {
                    uprightBitmap.recycle()
                }
                call.reject("Out of memory while preparing image for OCR: ${e.message}")
            } catch (e: Exception) {
                if (uprightBitmap != null && !uprightBitmap.isRecycled) {
                    uprightBitmap.recycle()
                }
                call.reject("Failed to load image for OCR: ${e.message}", e)
            }
        }
    }

    @PluginMethod
    fun openAppSettings(call: PluginCall) {
        try {
            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.fromParts("package", context.packageName, null)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            val result = JSObject()
            result.put("opened", true)
            call.resolve(result)
        } catch (e: Exception) {
            call.reject("Could not open app settings: ${e.message}", e)
        }
    }
}
