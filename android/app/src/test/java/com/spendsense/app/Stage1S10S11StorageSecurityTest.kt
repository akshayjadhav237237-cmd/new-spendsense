package com.spendsense.app

import com.spendsense.app.logic.StorageAndSecurityLogic
import org.junit.Assert.*
import org.junit.Test

class Stage1S10S11StorageSecurityTest {

    @Test
    fun validatesLowStorageBackupPruningAndFileProviderPaths() {
        assertTrue(StorageAndSecurityLogic.isLowStorage(199L * 1024L * 1024L))
        assertFalse(StorageAndSecurityLogic.isLowStorage(201L * 1024L * 1024L))

        val toPrune = StorageAndSecurityLogic.selectBackupNamesToPrune(
            listOf("b7", "b6", "b5", "b4", "b3", "b2", "b1"),
            5
        )
        assertEquals(listOf("b2", "b1"), toPrune)

        assertTrue(StorageAndSecurityLogic.isAllowedFileProviderRelativePath("exports/spendsense.json"))
        assertTrue(StorageAndSecurityLogic.isAllowedFileProviderRelativePath("statements/rahul.pdf"))
        assertTrue(StorageAndSecurityLogic.isAllowedFileProviderRelativePath("receipts/rcpt_1.jpg"))
        assertFalse(StorageAndSecurityLogic.isAllowedFileProviderRelativePath("../shared_prefs/SpendSensePrefs.xml"))
        assertFalse(StorageAndSecurityLogic.isAllowedFileProviderRelativePath("/data/data/secret.db"))
    }

    @Test
    fun scrubsPiiAmountsPhonesNamesAndSmsTextInLogs() {
        val raw = "Failed payment amount: ₹4,850 for borrowerName=\"Rahul Sharma\" phone +91 98765 43210 smsBody='Rs.4850 debited from A/c XX4521' rahul@example.com"
        val clean = StorageAndSecurityLogic.redactPii(raw)
        assertFalse(clean.contains("4850"))
        assertFalse(clean.contains("4,850"))
        assertFalse(clean.contains("98765"))
        assertFalse(clean.contains("Rahul Sharma"))
        assertFalse(clean.contains("rahul@example.com"))
        assertTrue(clean.contains("[PHONE REDACTED]"))
        assertTrue(clean.contains("[AMOUNT REDACTED]"))
        assertTrue(clean.contains("[EMAIL REDACTED]"))
    }
}
