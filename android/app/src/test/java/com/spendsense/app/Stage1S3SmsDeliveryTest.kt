package com.spendsense.app

import com.spendsense.app.logic.SmsDeliveryLogic
import org.junit.Assert.*
import org.junit.Test

class Stage1S3SmsDeliveryTest {

    @Test
    fun detectsGsm7VsUcs2EncodingAndMultipartSegments() {
        val asciiMsg = "Hi Rahul, friendly reminder for INR 2500 pending since Nov 10."
        assertEquals("GSM-7", SmsDeliveryLogic.detectSmsEncoding(asciiMsg))
        assertEquals(1, SmsDeliveryLogic.computeSegmentCount(asciiMsg))

        val longAscii = "A".repeat(161)
        assertEquals("GSM-7", SmsDeliveryLogic.detectSmsEncoding(longAscii))
        assertEquals(2, SmsDeliveryLogic.computeSegmentCount(longAscii))

        val rupeeMsg = "Hi Rahul, friendly reminder for ₹2,500 due tomorrow."
        assertEquals("UCS-2", SmsDeliveryLogic.detectSmsEncoding(rupeeMsg))
        assertEquals(1, SmsDeliveryLogic.computeSegmentCount(rupeeMsg))

        val longRupeeMsg = "₹" + "A".repeat(70)
        assertEquals("UCS-2", SmsDeliveryLogic.detectSmsEncoding(longRupeeMsg))
        assertEquals(2, SmsDeliveryLogic.computeSegmentCount(longRupeeMsg))
    }

    @Test
    fun computesAggregateDeliveryStatusAndMasksPhones() {
        assertEquals("delivered", SmsDeliveryLogic.computeAggregateStatus(2, 2, 0, 2, 0))
        assertEquals("partially_delivered", SmsDeliveryLogic.computeAggregateStatus(2, 2, 0, 1, 0))
        assertEquals("partially_sent", SmsDeliveryLogic.computeAggregateStatus(2, 1, 1, 0, 0))
        assertEquals("send_failed", SmsDeliveryLogic.computeAggregateStatus(2, 0, 1, 0, 0))
        assertEquals("delivery_failed", SmsDeliveryLogic.computeAggregateStatus(2, 2, 0, 0, 1))
        assertEquals("sent", SmsDeliveryLogic.computeAggregateStatus(1, 1, 0, 0, 0))

        assertEquals("*********3210", SmsDeliveryLogic.maskPhoneNumber("+919876543210"))
        assertEquals("****", SmsDeliveryLogic.maskPhoneNumber("123"))
        assertEquals("no_service", SmsDeliveryLogic.mapSendErrorReason(SmsDeliveryLogic.ERROR_NO_SERVICE))
    }
}
