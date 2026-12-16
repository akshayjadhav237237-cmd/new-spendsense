package com.spendsense.app

import com.spendsense.app.logic.SmsParsingLogic
import org.junit.Assert.*
import org.junit.Test

class Stage1S1SmsTest {

    @Test
    fun concatenatesMultipartPduWithoutExtraSpaces() {
        val part1 = "Rs. 1,45"
        val part2 = "0.00 debited from HDFC A/c **45"
        val part3 = "21 at SWIGGY INSTAMART on 12-Nov-26. Ref: 991122334455"
        val joined = SmsParsingLogic.concatenatePduBodies(listOf(part1, part2, part3))
        val parsed = SmsParsingLogic.parseTransactionalSms("VM-HDFCBK", joined, 1_700_000_000_000L, "q1")
        assertNotNull(parsed)
        assertEquals(1450.0, parsed!!.amount, 0.01)
        assertEquals("4521", parsed.accountLast4)
        assertEquals("debit", parsed.direction)
        assertEquals("cat_shopping", parsed.category)
        assertEquals("991122334455", parsed.referenceNumber)
    }

    @Test
    fun rejectsOtpPromoFailedAndBalanceOnlyMessages() {
        assertNull(SmsParsingLogic.parseTransactionalSms("VK-HDFC", "Your OTP is 482910 for Rs. 500. Do not share.", 1_700_000_000_000L))
        assertNull(SmsParsingLogic.parseTransactionalSms("AD-ICICI", "Congratulations! Pre-approved loan up to Rs. 5,00,000. Apply now.", 1_700_000_000_000L))
        assertNull(SmsParsingLogic.parseTransactionalSms("VK-SBI", "Available balance in A/c **2210 is Rs. 42,100.00.", 1_700_000_000_000L))
        assertNull(SmsParsingLogic.parseTransactionalSms("VK-AXIS", "Transaction of Rs. 900 failed due to insufficient funds.", 1_700_000_000_000L))
    }

    @Test
    fun extractsCreditAndStripsRawTextKeysFromQueue() {
        val parsed = SmsParsingLogic.parseTransactionalSms(
            rawSender = "SBI-MSG",
            rawBody = "INR 2,000.00 credited to SBI A/c XX2210 from RAHUL SHARMA on 24-Nov-26. UTR: 628194720193.",
            fallbackTimestamp = 1_700_000_000_000L,
            queueId = "q_credit_1"
        )
        assertNotNull(parsed)
        assertEquals("credit", parsed!!.direction)
        assertEquals(2000.0, parsed.amount, 0.01)
        assertEquals("2210", parsed.accountLast4)
        assertTrue(SmsParsingLogic.hasNoRawTextKeys(parsed.toSanitizedKeySet()))
    }

    @Test
    fun deduplicatesByHashAndEnforcesQueueMaxSize() {
        val sample = SmsParsingLogic.parseTransactionalSms(
            "HDFC",
            "Rs. 280.00 spent at BLUE TOKAI on 10-Nov-26.",
            1_700_000_000_000L,
            "q1"
        )!!
        val dupe = sample.copy(queueId = "q2")
        val deduped = SmsParsingLogic.deduplicateAndBoundQueue(listOf(sample), listOf(dupe), 500)
        assertEquals(1, deduped.size)

        val many = (1..520).map { idx ->
            sample.copy(queueId = "q_$idx", hash = "hash_$idx")
        }
        val bounded = SmsParsingLogic.deduplicateAndBoundQueue(emptyList(), many, 500)
        assertEquals(500, bounded.size)
        assertEquals("q_21", bounded.first().queueId)
        assertEquals("q_520", bounded.last().queueId)
    }
}
