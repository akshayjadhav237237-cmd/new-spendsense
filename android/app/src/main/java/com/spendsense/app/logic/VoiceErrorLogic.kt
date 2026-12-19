package com.spendsense.app.logic

/**
 * Pure Kotlin speech recognizer error mapping & offline pack detection logic (S4).
 */
object VoiceErrorLogic {

    // Mirrors Android android.speech.SpeechRecognizer constants 1..13
    const val ERROR_NETWORK_TIMEOUT = 1
    const val ERROR_NETWORK = 2
    const val ERROR_AUDIO = 3
    const val ERROR_SERVER = 4
    const val ERROR_CLIENT = 5
    const val ERROR_SPEECH_TIMEOUT = 6
    const val ERROR_NO_MATCH = 7
    const val ERROR_RECOGNIZER_BUSY = 8
    const val ERROR_INSUFFICIENT_PERMISSIONS = 9
    const val ERROR_TOO_MANY_REQUESTS = 10
    const val ERROR_SERVER_DISCONNECTED = 11
    const val ERROR_LANGUAGE_NOT_SUPPORTED = 12
    const val ERROR_LANGUAGE_UNAVAILABLE = 13
    const val ERROR_RECOGNITION_UNAVAILABLE = -1

    data class MappedVoiceError(
        val errorCode: Int,
        val errorName: String,
        val message: String,
        val isSpeechPackMissing: Boolean,
        val isPermissionDenied: Boolean,
        val isRecognizerUnavailable: Boolean,
        val language: String,
        val preferOffline: Boolean
    )

    fun normalizeLocale(rawLang: String?): String {
        val trimmed = rawLang?.trim() ?: ""
        return when (trimmed.lowercase()) {
            "", "en", "en_in", "en-in" -> "en-IN"
            "hi", "hi_in", "hi-in" -> "hi-IN"
            "en_us", "en-us" -> "en-US"
            else -> trimmed.replace('_', '-')
        }
    }

    fun mapError(error: Int, lang: String, preferOffline: Boolean): MappedVoiceError {
        val normLang = normalizeLocale(lang)
        val errorName: String
        val errorMsg: String
        var isSpeechPackMissing = false
        var isPermissionDenied = false
        var isRecognizerUnavailable = false

        when (error) {
            ERROR_RECOGNITION_UNAVAILABLE -> {
                errorName = "recognition-unavailable"
                errorMsg = "Speech recognition service unavailable on this device"
                isRecognizerUnavailable = true
            }
            ERROR_AUDIO -> {
                errorName = "audio-capture"
                errorMsg = "Audio recording error"
            }
            ERROR_CLIENT -> {
                errorName = "client"
                errorMsg = "Client-side error"
            }
            ERROR_INSUFFICIENT_PERMISSIONS -> {
                errorName = "not-allowed"
                errorMsg = "Insufficient microphone permissions"
                isPermissionDenied = true
            }
            ERROR_NETWORK -> {
                errorName = "network"
                errorMsg = "Network error or offline speech pack missing for $normLang"
                isSpeechPackMissing = true
            }
            ERROR_NETWORK_TIMEOUT -> {
                errorName = "network-timeout"
                errorMsg = "Network timeout or offline speech pack missing for $normLang"
                isSpeechPackMissing = true
            }
            ERROR_NO_MATCH -> {
                errorName = "no-match"
                errorMsg = "No speech match found"
            }
            ERROR_RECOGNIZER_BUSY -> {
                errorName = "recognizer-busy"
                errorMsg = "Recognition service busy"
            }
            ERROR_SERVER -> {
                errorName = "server"
                errorMsg = if (preferOffline) {
                    "Offline speech pack unavailable or server error for $normLang"
                } else {
                    "Speech recognition server error"
                }
                // A one-off service hiccup, not a missing language pack.
                isSpeechPackMissing = false
            }
            ERROR_SPEECH_TIMEOUT -> {
                errorName = "no-speech"
                errorMsg = "No speech input detected"
            }
            ERROR_TOO_MANY_REQUESTS -> {
                errorName = "too-many-requests"
                errorMsg = "Too many speech recognition requests"
            }
            ERROR_SERVER_DISCONNECTED -> {
                errorName = "server-disconnected"
                errorMsg = "Speech recognition service disconnected for $normLang"
                // Happens when a new try starts while the last one is still closing.
                isSpeechPackMissing = false
            }
            ERROR_LANGUAGE_NOT_SUPPORTED -> {
                errorName = "language-not-supported"
                errorMsg = "Language $normLang is not supported by the speech recognizer"
                isSpeechPackMissing = true
            }
            ERROR_LANGUAGE_UNAVAILABLE -> {
                errorName = "language-unavailable"
                errorMsg = "Offline speech pack for $normLang is not downloaded"
                isSpeechPackMissing = true
            }
            else -> {
                errorName = "unknown"
                errorMsg = "Speech recognition error code: $error"
            }
        }

        return MappedVoiceError(
            errorCode = error,
            errorName = errorName,
            message = errorMsg,
            isSpeechPackMissing = isSpeechPackMissing,
            isPermissionDenied = isPermissionDenied,
            isRecognizerUnavailable = isRecognizerUnavailable,
            language = normLang,
            preferOffline = preferOffline
        )
    }
}
