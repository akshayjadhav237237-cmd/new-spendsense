package com.spendsense.app

import com.spendsense.app.logic.ContactNormalizerLogic
import org.junit.Assert.*
import org.junit.Test

class Stage1S6S7ContactsWhatsAppTest {

    @Test
    fun normalizesAndDeduplicatesMultiNumberContacts() {
        val deduped = ContactNormalizerLogic.deduplicatePhoneNumbers(
            listOf("+91 98765 43210", "09876543210", "98765-43210", "0091 98234 56781", "12")
        )
        assertEquals(listOf("9876543210", "9823456781"), deduped)
        assertTrue(ContactNormalizerLogic.deduplicatePhoneNumbers(listOf("", null, "abc")).isEmpty())
    }

    @Test
    fun formatsInternationalWhatsAppDigitsAcrossCommonFormats() {
        assertEquals("919876543210", ContactNormalizerLogic.formatWhatsAppDigits("+91 98765 43210"))
        assertEquals("919876543210", ContactNormalizerLogic.formatWhatsAppDigits("09876543210"))
        assertEquals("919876543210", ContactNormalizerLogic.formatWhatsAppDigits("98765 43210"))
        assertEquals("14155550199", ContactNormalizerLogic.formatWhatsAppDigits("+1 (415) 555-0199"))
        assertNull(ContactNormalizerLogic.formatWhatsAppDigits(""))
    }
}
