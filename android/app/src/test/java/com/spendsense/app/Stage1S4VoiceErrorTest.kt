package com.spendsense.app

import com.spendsense.app.logic.VoiceErrorLogic
import org.junit.Assert.*
import org.junit.Test

class Stage1S4VoiceErrorTest {

    @Test
    fun flagsMissingOfflineSpeechPacksForEnInAndHiIn() {
        val langUnavailableEn = VoiceErrorLogic.mapError(VoiceErrorLogic.ERROR_LANGUAGE_UNAVAILABLE, "en_IN", true)
        assertTrue(langUnavailableEn.isSpeechPackMissing)
        assertEquals("language-unavailable", langUnavailableEn.errorName)
        assertEquals("en-IN", langUnavailableEn.language)

        val langUnsupportedHi = VoiceErrorLogic.mapError(VoiceErrorLogic.ERROR_LANGUAGE_NOT_SUPPORTED, "hi", true)
        assertTrue(langUnsupportedHi.isSpeechPackMissing)
        assertEquals("hi-IN", langUnsupportedHi.language)

        val offlineServerFail = VoiceErrorLogic.mapError(VoiceErrorLogic.ERROR_SERVER, "hi-IN", true)
        assertTrue(offlineServerFail.isSpeechPackMissing)
    }

    @Test
    fun distinguishesPermissionDeniedAndRecognizerUnavailable() {
        val denied = VoiceErrorLogic.mapError(VoiceErrorLogic.ERROR_INSUFFICIENT_PERMISSIONS, "en-IN", true)
        assertTrue(denied.isPermissionDenied)
        assertFalse(denied.isRecognizerUnavailable)
        assertEquals("not-allowed", denied.errorName)

        val missingEngine = VoiceErrorLogic.mapError(VoiceErrorLogic.ERROR_RECOGNITION_UNAVAILABLE, "en-IN", true)
        assertTrue(missingEngine.isRecognizerUnavailable)
        assertFalse(missingEngine.isPermissionDenied)
        assertEquals("recognition-unavailable", missingEngine.errorName)
    }
}
