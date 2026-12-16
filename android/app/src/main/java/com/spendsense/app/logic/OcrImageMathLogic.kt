package com.spendsense.app.logic

/**
 * Pure Kotlin image downsampling & EXIF orientation math for 12 MP receipt capture/OCR (S5).
 */
object OcrImageMathLogic {

    // Mirrors android.media.ExifInterface orientation tags 1..8
    const val ORIENTATION_NORMAL = 1
    const val ORIENTATION_FLIP_HORIZONTAL = 2
    const val ORIENTATION_ROTATE_180 = 3
    const val ORIENTATION_FLIP_VERTICAL = 4
    const val ORIENTATION_TRANSPOSE = 5
    const val ORIENTATION_ROTATE_90 = 6
    const val ORIENTATION_TRANSVERSE = 7
    const val ORIENTATION_ROTATE_270 = 8

    fun calculateInSampleSize(width: Int, height: Int, maxLongEdge: Int): Int {
        if (width <= 0 || height <= 0 || maxLongEdge <= 0) return 1
        var inSampleSize = 1
        val longEdge = maxOf(width, height)
        if (longEdge > maxLongEdge) {
            while (longEdge / (inSampleSize * 2) >= maxLongEdge) {
                inSampleSize *= 2
            }
        }
        return inSampleSize
    }

    fun getExifRotationDegrees(orientation: Int): Int {
        return when (orientation) {
            ORIENTATION_TRANSPOSE, ORIENTATION_ROTATE_90 -> 90
            ORIENTATION_ROTATE_180, ORIENTATION_FLIP_VERTICAL -> 180
            ORIENTATION_TRANSVERSE, ORIENTATION_ROTATE_270 -> 270
            else -> 0
        }
    }

    fun isOrientationMirrored(orientation: Int): Boolean {
        return when (orientation) {
            ORIENTATION_FLIP_HORIZONTAL,
            ORIENTATION_FLIP_VERTICAL,
            ORIENTATION_TRANSPOSE,
            ORIENTATION_TRANSVERSE -> true
            else -> false
        }
    }

    fun shouldSwapDimensions(orientation: Int): Boolean {
        return orientation in ORIENTATION_TRANSPOSE..ORIENTATION_ROTATE_270
    }

    fun computeTargetDimensions(
        rawWidth: Int,
        rawHeight: Int,
        orientation: Int,
        maxLongEdge: Int
    ): Pair<Int, Int> {
        if (rawWidth <= 0 || rawHeight <= 0 || maxLongEdge <= 0) return 0 to 0
        val uprightW = if (shouldSwapDimensions(orientation)) rawHeight else rawWidth
        val uprightH = if (shouldSwapDimensions(orientation)) rawWidth else rawHeight
        val longEdge = maxOf(uprightW, uprightH)
        if (longEdge <= maxLongEdge) {
            return uprightW to uprightH
        }
        val scale = maxLongEdge.toDouble() / longEdge.toDouble()
        val targetW = maxOf(1, Math.round(uprightW * scale).toInt())
        val targetH = maxOf(1, Math.round(uprightH * scale).toInt())
        return targetW to targetH
    }

    fun clampJpegQuality(quality: Int): Int {
        return quality.coerceIn(10, 100)
    }
}
