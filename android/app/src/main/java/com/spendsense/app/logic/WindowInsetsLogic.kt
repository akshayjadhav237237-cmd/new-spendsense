package com.spendsense.app.logic

import kotlin.math.max
import kotlin.math.round

/**
 * Pure Kotlin edge-to-edge WindowInsets calculation helpers for API 23-35,
 * handling status bar, navigation bar, landscape display cutouts, and IME resize.
 */
object WindowInsetsLogic {

    data class EffectiveMarginsPx(
        val left: Int,
        val top: Int,
        val right: Int,
        val bottom: Int,
        val imeBottom: Int
    )

    fun computeEffectiveMarginsPx(
        barsAndCutoutsLeft: Int,
        barsAndCutoutsTop: Int,
        barsAndCutoutsRight: Int,
        barsAndCutoutsBottom: Int,
        imeBottom: Int
    ): EffectiveMarginsPx {
        return EffectiveMarginsPx(
            left = max(0, barsAndCutoutsLeft),
            top = max(0, barsAndCutoutsTop),
            right = max(0, barsAndCutoutsRight),
            bottom = max(0, max(barsAndCutoutsBottom, imeBottom)),
            imeBottom = max(0, imeBottom)
        )
    }

    fun pxToCssDp(px: Int, density: Float): Double {
        val safeDensity = if (density > 0f && density.isFinite()) density else 1f
        return round((max(0, px) / safeDensity) * 100.0) / 100.0
    }
}
