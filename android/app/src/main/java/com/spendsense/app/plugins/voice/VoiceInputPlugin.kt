package com.spendsense.app.plugins.voice

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

@CapacitorPlugin(
    name = "VoiceInput",
    permissions = [
        Permission(
            alias = "microphone",
            strings = [Manifest.permission.RECORD_AUDIO]
        )
    ]
)
class VoiceInputPlugin : Plugin() {

    companion object {
        private const val RECOGNITION_SERVICE_ACTION = "android.speech.RecognitionService"
        private const val ACTION_VOICE_INPUT_SETTINGS = "android.settings.VOICE_INPUT_SETTINGS"

        // API 31+ SpeechRecognizer error constants defined explicitly for compileSdk compatibility
        private const val ERROR_CODE_TOO_MANY_REQUESTS = 10
        private const val ERROR_CODE_SERVER_DISCONNECTED = 11
        private const val ERROR_CODE_LANGUAGE_NOT_SUPPORTED = 12
        private const val ERROR_CODE_LANGUAGE_UNAVAILABLE = 13
        private const val ERROR_CODE_RECOGNITION_UNAVAILABLE = -1
    }

    private var speechRecognizer: SpeechRecognizer? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private var activeSessionId: Long = 0L

    private fun hasRecordAudioPermission(): Boolean {
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
    }

    private fun buildPermissionPayload(): JSObject {
        val granted = hasRecordAudioPermission()
        val permState = getPermissionState("microphone")
        val status = if (granted) "granted" else permState.toString().lowercase()
        val permanentlyDenied = !granted && permState == PermissionState.DENIED

        return JSObject().apply {
            put("granted", granted)
            put("status", status)
            put("permanentlyDenied", permanentlyDenied)
        }
    }

    private fun mapErrorPayload(error: Int, lang: String, preferOffline: Boolean): JSObject {
        val mapped = com.spendsense.app.logic.VoiceErrorLogic.mapError(error, lang, preferOffline)
        return JSObject().apply {
            put("errorCode", mapped.errorCode)
            put("errorName", mapped.errorName)
            put("message", mapped.message)
            put("isSpeechPackMissing", mapped.isSpeechPackMissing)
            put("isPermissionDenied", mapped.isPermissionDenied)
            put("isRecognizerUnavailable", mapped.isRecognizerUnavailable)
            put("language", mapped.language)
            put("preferOffline", mapped.preferOffline)
        }
    }

    @PluginMethod
    fun checkPermission(call: PluginCall) {
        call.resolve(buildPermissionPayload())
    }

    @PluginMethod
    fun requestPermission(call: PluginCall) {
        if (hasRecordAudioPermission()) {
            call.resolve(buildPermissionPayload())
            return
        }
        requestPermissionForAlias("microphone", call, "microphonePermsCallback")
    }

    @PermissionCallback
    private fun microphonePermsCallback(call: PluginCall) {
        call.resolve(buildPermissionPayload())
    }

    @PluginMethod
    fun isAvailable(call: PluginCall) {
        val available = SpeechRecognizer.isRecognitionAvailable(context)
        val serviceCount = try {
            context.packageManager.queryIntentServices(
                Intent(RECOGNITION_SERVICE_ACTION),
                0
            ).size
        } catch (_: Exception) {
            0
        }

        val ret = JSObject().apply {
            put("available", available)
            put("recognitionServiceCount", serviceCount)
            put("sdkInt", Build.VERSION.SDK_INT)
            put("needsManifestQueries", !available && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R)
        }
        call.resolve(ret)
    }

    @PluginMethod
    fun startListening(call: PluginCall) {
        if (!hasRecordAudioPermission()) {
            val errObj = mapErrorPayload(
                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS,
                call.getString("language") ?: "en-IN",
                call.getBoolean("preferOffline", true) ?: true
            )
            notifyListeners("onVoiceError", errObj)
            call.reject("RECORD_AUDIO permission not granted", "PERMISSION_DENIED")
            return
        }

        val lang = call.getString("language") ?: "en-IN"
        val preferOffline = call.getBoolean("preferOffline", true) ?: true
        val maxResults = call.getInt("maxResults", 3) ?: 3

        mainHandler.post {
            try {
                if (!SpeechRecognizer.isRecognitionAvailable(context)) {
                    val errObj = mapErrorPayload(ERROR_CODE_RECOGNITION_UNAVAILABLE, lang, preferOffline)
                    notifyListeners("onVoiceError", errObj)
                    call.reject("Speech recognition service unavailable on this device", "RECOGNITION_UNAVAILABLE")
                    return@post
                }

                activeSessionId += 1L
                val sessionId = activeSessionId

                // A recognizer left over from the previous try is still bound to
                // the speech service. Starting a new one straight away makes the
                // service report "disconnected"/"busy", so release it and give
                // the service a moment before starting again.
                val hadPrevious = speechRecognizer != null
                releaseRecognizer()

                val begin = Runnable begin@{
                if (sessionId != activeSessionId) return@begin
                try {
                speechRecognizer = SpeechRecognizer.createSpeechRecognizer(context)

                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, lang)
                    putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, preferOffline)
                    putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                    putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, maxResults)
                }

                speechRecognizer?.setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {
                        if (sessionId != activeSessionId) return
                        val event = JSObject()
                        event.put("status", "ready")
                        notifyListeners("onVoiceReady", event)
                    }

                    override fun onBeginningOfSpeech() {
                        if (sessionId != activeSessionId) return
                        val event = JSObject()
                        event.put("status", "listening")
                        notifyListeners("onVoiceStart", event)
                    }

                    override fun onRmsChanged(rmsdB: Float) {
                        if (sessionId != activeSessionId) return
                        val normalized = ((rmsdB + 2f) / 12f).coerceIn(0f, 1f)
                        val event = JSObject().apply {
                            put("rms", rmsdB)
                            put("level", normalized)
                        }
                        notifyListeners("onRmsChanged", event)
                    }

                    override fun onBufferReceived(buffer: ByteArray?) {}

                    override fun onEndOfSpeech() {
                        if (sessionId != activeSessionId) return
                        val event = JSObject()
                        event.put("status", "processing")
                        notifyListeners("onVoiceEnd", event)
                    }

                    override fun onError(error: Int) {
                        if (sessionId != activeSessionId) return
                        val errObj = mapErrorPayload(error, lang, preferOffline)
                        notifyListeners("onVoiceError", errObj)
                        mainHandler.post { if (sessionId == activeSessionId) releaseRecognizer() }
                    }

                    override fun onResults(results: Bundle?) {
                        if (sessionId != activeSessionId) return
                        val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val text = matches?.firstOrNull()?.trim() ?: ""
                        if (text.isEmpty()) {
                            val errObj = mapErrorPayload(SpeechRecognizer.ERROR_NO_MATCH, lang, preferOffline)
                            notifyListeners("onVoiceError", errObj)
                            return
                        }
                        val alternatives = JSArray()
                        matches?.forEach { alternatives.put(it) }
                        val resObj = JSObject().apply {
                            put("transcript", text)
                            put("alternatives", alternatives)
                        }
                        notifyListeners("onVoiceResult", resObj)
                        mainHandler.post { if (sessionId == activeSessionId) releaseRecognizer() }
                    }

                    override fun onPartialResults(partialResults: Bundle?) {
                        if (sessionId != activeSessionId) return
                        val matches = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val text = matches?.firstOrNull() ?: ""
                        val resObj = JSObject()
                        resObj.put("partial", text)
                        notifyListeners("onVoicePartial", resObj)
                    }

                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })

                speechRecognizer?.startListening(intent)
                call.resolve(JSObject().put("listening", true))
                } catch (e: Exception) {
                    call.reject("Failed to start voice recognition: ${e.message}", e)
                }
                }

                if (hadPrevious) mainHandler.postDelayed(begin, 350L) else begin.run()
            } catch (e: Exception) {
                call.reject("Failed to start voice recognition: ${e.message}", e)
            }
        }
    }

    private fun releaseRecognizer() {
        val r = speechRecognizer ?: return
        speechRecognizer = null
        try {
            r.cancel()
        } catch (_: Exception) {
            // already stopped
        }
        try {
            r.destroy()
        } catch (_: Exception) {
            // already destroyed
        }
    }

    @PluginMethod
    fun stopListening(call: PluginCall) {
        mainHandler.post {
            try {
                speechRecognizer?.stopListening()
                call.resolve(JSObject().put("stopped", true))
            } catch (e: Exception) {
                call.reject("Failed to stop voice recognition: ${e.message}", e)
            }
        }
    }

    @PluginMethod
    fun cancelListening(call: PluginCall) {
        mainHandler.post {
            try {
                activeSessionId += 1L
                speechRecognizer?.cancel()
                call.resolve(JSObject().put("cancelled", true))
            } catch (e: Exception) {
                call.reject("Failed to cancel voice recognition: ${e.message}", e)
            }
        }
    }

    @PluginMethod
    fun openSpeechSettings(call: PluginCall) {
        mainHandler.post {
            val candidates = listOf(
                Intent(ACTION_VOICE_INPUT_SETTINGS),
                Intent(Settings.ACTION_LOCALE_SETTINGS),
                Intent(Settings.ACTION_INPUT_METHOD_SETTINGS),
                Intent(Settings.ACTION_SETTINGS)
            )
            val openedAction = launchFirstResolvableIntent(candidates)
            call.resolve(JSObject().apply {
                put("opened", openedAction != null)
                if (openedAction != null) {
                    put("action", openedAction)
                }
            })
        }
    }

    @PluginMethod
    fun openAppSettings(call: PluginCall) {
        mainHandler.post {
            val appSettingsIntent = Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", context.packageName, null)
            )
            val openedAction = launchFirstResolvableIntent(
                listOf(appSettingsIntent, Intent(Settings.ACTION_SETTINGS))
            )
            call.resolve(JSObject().apply {
                put("opened", openedAction != null)
                if (openedAction != null) {
                    put("action", openedAction)
                }
            })
        }
    }

    private fun launchFirstResolvableIntent(candidates: List<Intent>): String? {
        val pm = context.packageManager
        for (intent in candidates) {
            try {
                if (intent.resolveActivity(pm) != null) {
                    val hostActivity = activity
                    if (hostActivity != null) {
                        hostActivity.startActivity(intent)
                    } else {
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        context.startActivity(intent)
                    }
                    return intent.action
                }
            } catch (_: Exception) {
                // Try next fallback settings intent
            }
        }
        return null
    }

    override fun handleOnDestroy() {
        mainHandler.post {
            activeSessionId += 1L
            try {
                speechRecognizer?.destroy()
            } catch (_: Exception) {
                // Safe ignore
            }
            speechRecognizer = null
        }
        super.handleOnDestroy()
    }
}
