package com.spendsense.app.plugins.reminders

import android.content.Context
import android.content.SharedPreferences
import android.database.sqlite.SQLiteDatabase
import android.os.Environment
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

class ReminderWorker(
    context: Context,
    workerParams: WorkerParameters
) : Worker(context, workerParams) {

    override fun doWork(): Result {
        // 1. Scheduled daily backup to accessible device folder (Documents/SpendSenseBackups/)
        try {
            performDailyBackup(applicationContext)
        } catch (e: Exception) {
            e.printStackTrace()
        }

        // 2. Lending reminders policy gate (API 34+ safe: standard Worker, no ForegroundInfo)
        val prefs = applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        if (!isGlobalRemindersEnabled(applicationContext, prefs)) {
            return Result.success()
        }

        val (startHour, startMinute) = resolveQuietBoundary(
            prefs,
            PREF_QUIET_START_TIME,
            PREF_QUIET_START_HOUR,
            PREF_QUIET_START_MINUTE,
            DEFAULT_QUIET_HOURS_START_HOUR,
            DEFAULT_QUIET_HOURS_START_MINUTE
        )
        val (endHour, endMinute) = resolveQuietBoundary(
            prefs,
            PREF_QUIET_END_TIME,
            PREF_QUIET_END_HOUR,
            PREF_QUIET_END_MINUTE,
            DEFAULT_QUIET_HOURS_END_HOUR,
            DEFAULT_QUIET_HOURS_END_MINUTE
        )

        val nowCalendar = Calendar.getInstance()
        if (isQuietHours(nowCalendar, startHour, endHour, startMinute, endMinute)) {
            return Result.success()
        }

        // Reminder dispatch is owned by the JS reminderEngine (consent + SMS/WhatsApp permissions).
        // Any future native notification/dispatch path must pass canSendReminder(...) so quiet hours
        // and 7-day per-lending / per-borrower cooldowns are always enforced.
        return Result.success()
    }

    fun performDailyBackup(context: Context): Boolean {
        try {
            val backupDir = File(
                Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS),
                "SpendSenseBackups"
            )
            if (!backupDir.exists()) {
                backupDir.mkdirs()
            }

            val primaryDb = findPrimaryDatabaseFile(context) ?: return false

            val dateStr = SimpleDateFormat("yyyyMMdd", Locale.US).format(Date())
            val destFile = File(backupDir, "spendsense_daily_${dateStr}.db")

            FileInputStream(primaryDb).use { input ->
                FileOutputStream(destFile).use { output ->
                    input.copyTo(output)
                }
            }
            return true
        } catch (e: Exception) {
            e.printStackTrace()
            return false
        }
    }

    companion object {
        const val PREFS_NAME = "SpendSensePrefs"
        const val PREF_GLOBAL_ENABLED = "reminders_global_enabled"
        const val PREF_QUIET_START_TIME = "reminders_quiet_start"
        const val PREF_QUIET_END_TIME = "reminders_quiet_end"
        const val PREF_QUIET_START_HOUR = "reminders_quiet_start_hour"
        const val PREF_QUIET_START_MINUTE = "reminders_quiet_start_minute"
        const val PREF_QUIET_END_HOUR = "reminders_quiet_end_hour"
        const val PREF_QUIET_END_MINUTE = "reminders_quiet_end_minute"

        const val DAY_MS: Long = 24L * 60L * 60L * 1000L
        const val SEVEN_DAYS_MS: Long = 7L * DAY_MS

        const val DEFAULT_QUIET_HOURS_START_HOUR = 21
        const val DEFAULT_QUIET_HOURS_START_MINUTE = 0
        const val DEFAULT_QUIET_HOURS_END_HOUR = 9
        const val DEFAULT_QUIET_HOURS_END_MINUTE = 0

        @JvmStatic
        fun parseTimeToHourMinute(timeStr: String?): Pair<Int, Int>? =
            com.spendsense.app.logic.ReminderPolicyLogic.parseTimeToHourMinute(timeStr)

        private fun resolveQuietBoundary(
            prefs: SharedPreferences,
            timeKey: String,
            hourKey: String,
            minuteKey: String,
            defaultHour: Int,
            defaultMinute: Int
        ): Pair<Int, Int> {
            val fromString = parseTimeToHourMinute(prefs.getString(timeKey, null))
            if (fromString != null) {
                return fromString
            }
            val hour = prefs.getInt(hourKey, defaultHour).coerceIn(0, 23)
            val minute = prefs.getInt(minuteKey, defaultMinute).coerceIn(0, 59)
            return hour to minute
        }

        @JvmStatic
        @JvmOverloads
        fun isQuietHours(
            hour: Int,
            minute: Int = 0,
            startHour: Int = DEFAULT_QUIET_HOURS_START_HOUR,
            endHour: Int = DEFAULT_QUIET_HOURS_END_HOUR,
            startMinute: Int = DEFAULT_QUIET_HOURS_START_MINUTE,
            endMinute: Int = DEFAULT_QUIET_HOURS_END_MINUTE
        ): Boolean = com.spendsense.app.logic.ReminderPolicyLogic.isQuietHours(
            hour, minute, startHour, endHour, startMinute, endMinute
        )

        @JvmStatic
        @JvmOverloads
        fun isQuietHours(
            calendar: Calendar,
            startHour: Int = DEFAULT_QUIET_HOURS_START_HOUR,
            endHour: Int = DEFAULT_QUIET_HOURS_END_HOUR,
            startMinute: Int = DEFAULT_QUIET_HOURS_START_MINUTE,
            endMinute: Int = DEFAULT_QUIET_HOURS_END_MINUTE
        ): Boolean = com.spendsense.app.logic.ReminderPolicyLogic.isQuietHours(
            calendar.get(Calendar.HOUR_OF_DAY),
            calendar.get(Calendar.MINUTE),
            startHour, endHour, startMinute, endMinute
        )

        @JvmStatic
        @JvmOverloads
        fun isQuietHours(
            timestampMs: Long,
            startHour: Int = DEFAULT_QUIET_HOURS_START_HOUR,
            endHour: Int = DEFAULT_QUIET_HOURS_END_HOUR,
            startMinute: Int = DEFAULT_QUIET_HOURS_START_MINUTE,
            endMinute: Int = DEFAULT_QUIET_HOURS_END_MINUTE
        ): Boolean = com.spendsense.app.logic.ReminderPolicyLogic.isQuietHours(
            timestampMs, startHour, endHour, startMinute, endMinute
        )

        @JvmStatic
        @JvmOverloads
        fun isQuietHours(
            timeHhmm: String,
            startHour: Int = DEFAULT_QUIET_HOURS_START_HOUR,
            endHour: Int = DEFAULT_QUIET_HOURS_END_HOUR,
            startMinute: Int = DEFAULT_QUIET_HOURS_START_MINUTE,
            endMinute: Int = DEFAULT_QUIET_HOURS_END_MINUTE
        ): Boolean = com.spendsense.app.logic.ReminderPolicyLogic.isQuietHours(
            timeHhmm, startHour, endHour, startMinute, endMinute
        )

        @JvmStatic
        @JvmOverloads
        fun isCooldownActive(
            lastSentAtMs: Long?,
            nowMs: Long = System.currentTimeMillis()
        ): Boolean = com.spendsense.app.logic.ReminderPolicyLogic.isCooldownActive(lastSentAtMs, nowMs)

        @JvmStatic
        @JvmOverloads
        fun getCooldownRemainingDays(
            lastSentAtMs: Long?,
            nowMs: Long = System.currentTimeMillis()
        ): Int = com.spendsense.app.logic.ReminderPolicyLogic.getCooldownRemainingDays(lastSentAtMs, nowMs)

        @JvmStatic
        @JvmOverloads
        fun canSendReminder(
            consentConfirmed: Int,
            enabled: Int,
            ruleLastSentAtMs: Long?,
            borrowerLastSentAtMs: Long?,
            nowMs: Long = System.currentTimeMillis(),
            startHour: Int = DEFAULT_QUIET_HOURS_START_HOUR,
            endHour: Int = DEFAULT_QUIET_HOURS_END_HOUR,
            startMinute: Int = DEFAULT_QUIET_HOURS_START_MINUTE,
            endMinute: Int = DEFAULT_QUIET_HOURS_END_MINUTE
        ): Boolean = com.spendsense.app.logic.ReminderPolicyLogic.canSendReminder(
            consentConfirmed, enabled, ruleLastSentAtMs, borrowerLastSentAtMs,
            nowMs, startHour, endHour, startMinute, endMinute
        )

        internal fun findPrimaryDatabaseFile(context: Context): File? {
            val databasesDir = File(context.applicationInfo.dataDir, "databases")
            if (!databasesDir.exists()) return null

            val dbFiles = databasesDir.listFiles { _, name ->
                (name.startsWith("spendsense_v2") || name.startsWith("spendsense")) &&
                    !name.endsWith("-journal") && !name.endsWith("-shm") && !name.endsWith("-wal")
            } ?: return null

            return dbFiles.firstOrNull { it.name.endsWith(".db") || it.name == "spendsense_v2" }
        }

        internal fun isGlobalRemindersEnabled(context: Context, prefs: SharedPreferences): Boolean {
            if (prefs.contains(PREF_GLOBAL_ENABLED)) {
                return prefs.getBoolean(PREF_GLOBAL_ENABLED, true)
            }
            // Fallback: inspect unencrypted SQLite settings table read-only if present
            val dbFile = findPrimaryDatabaseFile(context) ?: return true
            return try {
                SQLiteDatabase.openDatabase(
                    dbFile.absolutePath,
                    null,
                    SQLiteDatabase.OPEN_READONLY
                ).use { db ->
                    db.rawQuery(
                        "SELECT value FROM settings WHERE key = ? LIMIT 1",
                        arrayOf(PREF_GLOBAL_ENABLED)
                    ).use { cursor ->
                        if (cursor.moveToFirst()) {
                            val v = cursor.getString(0)
                            v == "1" || v == "true"
                        } else {
                            true
                        }
                    }
                }
            } catch (_: Exception) {
                true
            }
        }
    }
}
