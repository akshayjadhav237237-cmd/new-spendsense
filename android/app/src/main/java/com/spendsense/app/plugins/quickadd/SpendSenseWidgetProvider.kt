package com.spendsense.app.plugins.quickadd

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.res.Configuration
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import androidx.core.content.ContextCompat
import com.spendsense.app.MainActivity
import com.spendsense.app.R
import java.text.NumberFormat
import java.util.Locale
import kotlin.math.abs
import kotlin.math.round

class SpendSenseWidgetProvider : AppWidgetProvider() {

    companion object {
        const val KEY_SPENT_TODAY = "widget_spent_today"
        const val KEY_SPENT_MONTH = "widget_spent_month"
        const val KEY_CURRENCY_SYMBOL = "widget_currency_symbol"
        const val KEY_HIDE_AMOUNTS = "widget_hide_amounts"

        const val EXTRA_ACTION = "action"
        const val EXTRA_SOURCE = "source"
        const val EXTRA_WIDGET_ID = "widget_id"

        const val ACTION_OPEN_APP = "open_app"
        const val ACTION_QUICK_ADD = "action_quick_add"
        const val ACTION_VOICE = "action_voice"
        const val ACTION_SCAN = "action_scan"

        const val URI_OPEN_APP = "spendsense://widget/home"
        const val URI_QUICK_ADD = "spendsense://widget/quick-add"
        const val URI_VOICE = "spendsense://widget/voice"
        const val URI_SCAN = "spendsense://widget/scan"

        private const val SLOT_OPEN_APP = 0
        private const val SLOT_QUICK_ADD = 1
        private const val SLOT_VOICE = 2
        private const val SLOT_SCAN = 3
        private const val REQUEST_CODE_STRIDE = 16
        private const val COMPACT_WIDTH_DP = 165

        @JvmStatic
        fun updateAllWidgets(context: Context) {
            val appWidgetManager = AppWidgetManager.getInstance(context)
            val thisWidget = ComponentName(context, SpendSenseWidgetProvider::class.java)
            val allWidgetIds = appWidgetManager.getAppWidgetIds(thisWidget)
            for (widgetId in allWidgetIds) {
                val options = appWidgetManager.getAppWidgetOptions(widgetId)
                updateAppWidget(context, appWidgetManager, widgetId, options)
            }
        }

        @JvmStatic
        fun refreshAllWidgets(context: Context) {
            updateAllWidgets(context)
        }

        internal fun formatAmount(prefs: SharedPreferences, amount: Double): String =
            com.spendsense.app.logic.WidgetFormatLogic.formatAmount(
                amount,
                prefs.getString(KEY_CURRENCY_SYMBOL, null),
                prefs.getBoolean(KEY_HIDE_AMOUNTS, false)
            )

        private fun readSafePrefAmount(prefs: SharedPreferences, key: String): Double? {
            if (!prefs.contains(key)) return null
            val raw = try {
                prefs.getFloat(key, 0.0f).toDouble()
            } catch (_: ClassCastException) {
                try {
                    prefs.getString(key, null)?.toDoubleOrNull() ?: 0.0
                } catch (_: Exception) {
                    0.0
                }
            }
            return if (raw.isFinite() && raw >= 0.0) raw else 0.0
        }

        private fun isNightMode(context: Context): Boolean {
            val nightMask = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
            return nightMask == Configuration.UI_MODE_NIGHT_YES
        }

        private fun buildDeepLinkPendingIntent(
            context: Context,
            appWidgetId: Int,
            slot: Int,
            actionExtra: String,
            deepLinkUri: String
        ): PendingIntent {
            val intent = Intent(context, MainActivity::class.java).apply {
                action = Intent.ACTION_VIEW
                data = Uri.parse(deepLinkUri)
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP
                putExtra(EXTRA_ACTION, actionExtra)
                putExtra(EXTRA_SOURCE, "widget")
                putExtra(EXTRA_WIDGET_ID, appWidgetId)
            }
            val requestCode = (appWidgetId * REQUEST_CODE_STRIDE) + slot
            return PendingIntent.getActivity(
                context,
                requestCode,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        private fun updateAppWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int,
            options: Bundle? = null
        ) {
            val prefs = context.getSharedPreferences(QuickAddPlugin.PREFS_NAME, Context.MODE_PRIVATE)
            val spentToday = readSafePrefAmount(prefs, KEY_SPENT_TODAY) ?: 0.0
            val spentMonth = readSafePrefAmount(prefs, KEY_SPENT_MONTH)

            val widgetOptions = options ?: appWidgetManager.getAppWidgetOptions(appWidgetId)
            val minWidthDp = widgetOptions?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 180) ?: 180
            val isCompact = minWidthDp in 1 until COMPACT_WIDTH_DP

            val formattedToday = formatAmount(prefs, spentToday)
            val todayLabel = if (isCompact) {
                context.getString(R.string.widget_today_compact, formattedToday)
            } else {
                context.getString(R.string.widget_spent_today, formattedToday)
            }

            val views = RemoteViews(context.packageName, R.layout.widget_layout)

            // Ensure light/dark palette tokens follow Configuration.UI_MODE_NIGHT_MASK
            val nightActive = isNightMode(context)
            val themedConfig = Configuration(context.resources.configuration).apply {
                uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or
                    if (nightActive) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO
            }
            val themedContext = context.createConfigurationContext(themedConfig)

            views.setInt(R.id.widget_root, "setBackgroundResource", R.drawable.widget_background)
            views.setTextColor(R.id.widget_title, ContextCompat.getColor(themedContext, R.color.widget_text_title))
            views.setTextColor(R.id.widget_spent_month, ContextCompat.getColor(themedContext, R.color.widget_text_secondary))
            views.setTextColor(R.id.widget_spent_today, ContextCompat.getColor(themedContext, R.color.widget_text_spent))

            views.setTextViewText(R.id.widget_spent_today, todayLabel)

            if (spentMonth != null) {
                val monthText = if (isCompact) {
                    formatAmount(prefs, spentMonth)
                } else {
                    context.getString(R.string.widget_month, formatAmount(prefs, spentMonth))
                }
                views.setTextViewText(R.id.widget_spent_month, monthText)
                views.setViewVisibility(R.id.widget_spent_month, View.VISIBLE)
            } else {
                views.setViewVisibility(R.id.widget_spent_month, View.GONE)
            }

            views.setTextViewText(
                R.id.btn_quick_add,
                context.getString(if (isCompact) R.string.widget_add_compact else R.string.widget_add_expense)
            )

            val chipButtons = intArrayOf(R.id.btn_quick_add, R.id.btn_voice, R.id.btn_scan)
            val chipTextColor = ContextCompat.getColor(themedContext, R.color.widget_chip_text)
            for (buttonId in chipButtons) {
                views.setInt(buttonId, "setBackgroundResource", R.drawable.widget_chip_background)
                views.setTextColor(buttonId, chipTextColor)
            }

            // Distinct collision-free PendingIntents for root card and every action button
            views.setOnClickPendingIntent(
                R.id.widget_root,
                buildDeepLinkPendingIntent(context, appWidgetId, SLOT_OPEN_APP, ACTION_OPEN_APP, URI_OPEN_APP)
            )
            views.setOnClickPendingIntent(
                R.id.btn_quick_add,
                buildDeepLinkPendingIntent(context, appWidgetId, SLOT_QUICK_ADD, ACTION_QUICK_ADD, URI_QUICK_ADD)
            )
            views.setOnClickPendingIntent(
                R.id.btn_voice,
                buildDeepLinkPendingIntent(context, appWidgetId, SLOT_VOICE, ACTION_VOICE, URI_VOICE)
            )
            views.setOnClickPendingIntent(
                R.id.btn_scan,
                buildDeepLinkPendingIntent(context, appWidgetId, SLOT_SCAN, ACTION_SCAN, URI_SCAN)
            )

            // Non-collection RemoteViews refresh immediately via updateAppWidget
            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }

    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        updateAllWidgets(context)
    }

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        for (appWidgetId in appWidgetIds) {
            val options = appWidgetManager.getAppWidgetOptions(appWidgetId)
            updateAppWidget(context, appWidgetManager, appWidgetId, options)
        }
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle
    ) {
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions)
        updateAppWidget(context, appWidgetManager, appWidgetId, newOptions)
    }

    override fun onRestored(
        context: Context,
        oldWidgetIds: IntArray?,
        newWidgetIds: IntArray?
    ) {
        super.onRestored(context, oldWidgetIds, newWidgetIds)
        updateAllWidgets(context)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == Intent.ACTION_CONFIGURATION_CHANGED) {
            updateAllWidgets(context)
        }
    }
}
