# SpendSense v2 — Release ProGuard / R8 Optimization & Obfuscation Rules

# ==============================================================================
# Capacitor Core & Plugin Bridge
# ==============================================================================
-keep class com.getcapacitor.** { *; }
-keep interface com.getcapacitor.** { *; }
-keep public class * extends com.getcapacitor.Plugin {
    public <methods>;
}
-keep class * extends com.getcapacitor.BridgeActivity { *; }
-keep class com.spendsense.app.MainActivity { *; }
-keep class com.spendsense.app.MainActivity$* { *; }
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod public *;
}

# ==============================================================================
# Capacitor Community SQLite Plugin
# ==============================================================================
-keep class com.getcapacitor.community.database.sqlite.** { *; }
-keep interface com.getcapacitor.community.database.sqlite.** { *; }

# ==============================================================================
# SpendSense Native Kotlin Plugins
# ==============================================================================
-keep class com.spendsense.app.plugins.** { *; }
-keep class com.spendsense.app.plugins.ocr.OcrScannerPlugin { *; }
-keep class com.spendsense.app.plugins.sms.SmsReaderPlugin { *; }
-keep class com.spendsense.app.plugins.sms.SmsSenderPlugin { *; }
-keep class com.spendsense.app.plugins.sms.SmsReceiver { *; }
-keep class com.spendsense.app.plugins.voice.VoiceInputPlugin { *; }
-keep class com.spendsense.app.plugins.quickadd.QuickAddPlugin { *; }
-keep class com.spendsense.app.plugins.quickadd.QuickAddNotificationReceiver { *; }
-keep class com.spendsense.app.plugins.quickadd.SpendSenseWidgetProvider { *; }
-keep class com.spendsense.app.plugins.reminders.BootReceiver { *; }
-keep class com.spendsense.app.plugins.reminders.ReminderWorker { *; }

# ==============================================================================
# AndroidX WorkManager & JobScheduler
# ==============================================================================
-keep class * extends androidx.work.Worker {
    public <init>(android.content.Context, androidx.work.WorkerParameters);
}
-keep class * extends androidx.work.ListenableWorker {
    public <init>(android.content.Context, androidx.work.WorkerParameters);
}
-keep class androidx.work.** { *; }

# ==============================================================================
# Android AppWidget & BroadcastReceivers
# ==============================================================================
-keep class * extends android.appwidget.AppWidgetProvider { *; }
-keep class * extends android.content.BroadcastReceiver { *; }

# ==============================================================================
# Google ML Kit Text Recognition (Bundled Latin Model)
# ==============================================================================
-keep class com.google.mlkit.** { *; }
-keep interface com.google.mlkit.** { *; }
-keep class com.google.android.gms.tasks.** { *; }
-dontwarn com.google.mlkit.**

# ==============================================================================
# WebKit & JavaScript Interface Reflection
# ==============================================================================
-keepattributes JavascriptInterface
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# ==============================================================================
# Reflection, Annotations & Line Number Tables for Crash Reports
# ==============================================================================
-keepattributes SourceFile,LineNumberTable
-keepattributes *Annotation*
-keepattributes Signature
-keepattributes EnclosingMethod
