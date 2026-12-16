package com.spendsense.app

import com.spendsense.app.logic.OcrImageMathLogic
import org.junit.Assert.*
import org.junit.Test

class Stage1S5OcrImageMathTest {

    @Test
    fun downsamplesTwelveMegapixelPhotoWithoutExcessMemory() {
        // 12 MP 4000x3000 with maxLongEdge=1600 -> inSampleSize=2 (2000x1500), final target=1600x1200
        val sample = OcrImageMathLogic.calculateInSampleSize(4000, 3000, 1600)
        assertEquals(2, sample)

        val (targetW, targetH) = OcrImageMathLogic.computeTargetDimensions(4000, 3000, OcrImageMathLogic.ORIENTATION_NORMAL, 1600)
        assertEquals(1600, targetW)
        assertEquals(1200, targetH)
    }

    @Test
    fun handlesAllExifOrientationsAndSwapsPortraitDimensions() {
        assertEquals(0, OcrImageMathLogic.getExifRotationDegrees(OcrImageMathLogic.ORIENTATION_NORMAL))
        assertEquals(180, OcrImageMathLogic.getExifRotationDegrees(OcrImageMathLogic.ORIENTATION_ROTATE_180))
        assertEquals(90, OcrImageMathLogic.getExifRotationDegrees(OcrImageMathLogic.ORIENTATION_ROTATE_90))
        assertEquals(270, OcrImageMathLogic.getExifRotationDegrees(OcrImageMathLogic.ORIENTATION_ROTATE_270))

        assertTrue(OcrImageMathLogic.shouldSwapDimensions(OcrImageMathLogic.ORIENTATION_ROTATE_90))
        assertTrue(OcrImageMathLogic.shouldSwapDimensions(OcrImageMathLogic.ORIENTATION_ROTATE_270))
        assertFalse(OcrImageMathLogic.shouldSwapDimensions(OcrImageMathLogic.ORIENTATION_ROTATE_180))

        val (w6, h6) = OcrImageMathLogic.computeTargetDimensions(4000, 3000, OcrImageMathLogic.ORIENTATION_ROTATE_90, 1600)
        assertEquals(1200, w6)
        assertEquals(1600, h6)

        assertTrue(OcrImageMathLogic.isOrientationMirrored(OcrImageMathLogic.ORIENTATION_FLIP_HORIZONTAL))
        assertFalse(OcrImageMathLogic.isOrientationMirrored(OcrImageMathLogic.ORIENTATION_ROTATE_90))
        assertEquals(1, OcrImageMathLogic.calculateInSampleSize(0, 0, 1600))
    }
}
