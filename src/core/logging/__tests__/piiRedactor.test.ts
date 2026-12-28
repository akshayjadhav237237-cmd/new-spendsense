/**
 * Unit tests for PII Redactor
 */

import { redactPii, sanitizeContext } from '../piiRedactor';

function runTests() {
  console.log('--- Testing PII Redactor ---');
  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, name: string) {
    if (condition) {
      console.log(`✓ ${name}`);
      passed++;
    } else {
      console.error(`✗ ${name}`);
      failed++;
    }
  }

  // 1. Currency & Amount tests
  const test1 = redactPii('Debited Rs. 450.00 from account');
  assert(test1.includes('[AMOUNT REDACTED]'), 'Redacts Rs. 450.00');
  assert(!test1.includes('450.00'), 'Does not leak 450.00');

  const test2 = redactPii('Paid ₹1500 for groceries');
  assert(test2.includes('[AMOUNT REDACTED]'), 'Redacts ₹1500');
  assert(!test2.includes('1500'), 'Does not leak 1500');

  const test3 = redactPii('Amount: $99.99 charged to user');
  assert(test3.includes('[AMOUNT REDACTED]'), 'Redacts $99.99');

  const test4 = redactPii('spent: 2500 on dining');
  assert(test4.includes('[AMOUNT REDACTED]'), 'Redacts contextual spent: 2500');

  const test5 = redactPii('debited by 1250 on 20-Nov-26');
  assert(test5.includes('[AMOUNT REDACTED]'), 'Redacts debited by 1250');

  // 2. Phone number tests
  const testPhone1 = redactPii('Contact customer support at +91 98765 43210');
  assert(testPhone1.includes('[PHONE REDACTED]'), 'Redacts Indian mobile with spaces');
  assert(!testPhone1.includes('98765'), 'Does not leak phone');

  const testPhone2 = redactPii('SMS from 9876543210 failed');
  assert(testPhone2.includes('[PHONE REDACTED]'), 'Redacts continuous 10-digit number');

  const testPhone3 = redactPii('Phone: (555) 123-4567 in error payload');
  assert(testPhone3.includes('[PHONE REDACTED]'), 'Redacts US phone format');

  // 3. Account numbers
  const testAcct1 = redactPii('Card ending in XX1234 was declined');
  assert(testAcct1.includes('[ACCT REDACTED]'), 'Redacts XX1234');

  const testAcct2 = redactPii('A/c no: 987654321 failed to reconcile');
  assert(testAcct2.includes('[ACCT REDACTED]'), 'Redacts A/c no: 987654321');

  const testAcct3 = redactPii('Card 4111 2222 3333 4444 charged');
  assert(testAcct3.includes('[ACCT REDACTED]'), 'Redacts 16-digit card');

  // 4. SMS & Personal name
  const testSms = redactPii('smsBody: "Your OTP is 123456 for Rs 500 txn"');
  assert(testSms.includes('[SMS TEXT REDACTED]'), 'Redacts smsBody');

  const testName = redactPii('borrowerName: "Rajesh Sharma"');
  assert(testName.includes('[NAME REDACTED]'), 'Redacts borrowerName');

  // 4b. UPI IDs, notes, shop names, merchants, payees
  const testUpi = redactPii('Transfer failed for rahul.k@okaxis ref 12345');
  assert(testUpi.includes('[UPI REDACTED]'), 'Redacts UPI ID');
  assert(!testUpi.includes('rahul.k@okaxis'), 'Does not leak UPI ID');

  const testPayee = redactPii('payee: "Sharma Kirana", note: "rent for mom"');
  assert(!testPayee.includes('Sharma Kirana'), 'Redacts payee');
  assert(!testPayee.includes('rent for mom'), 'Redacts note');

  const testShop = redactPii('merchant=BigBazaar shop: "Fresh Mart"');
  assert(!testShop.includes('BigBazaar'), 'Redacts merchant');
  assert(!testShop.includes('Fresh Mart'), 'Redacts shop');

  // 5. Context Sanitizer
  const contextObj = {
    amount: 500,
    phone: '9876543210',
    borrower: 'Amit Kumar',
    upiId: 'amit@ybl',
    merchant: 'Chai Point',
    note: 'paid for lunch',
    status: 'failed',
    nested: {
      accountNumber: '1234567890',
      smsText: 'Secret bank text',
      errorCode: 404,
    },
  };
  const sanitized = sanitizeContext(contextObj) as any;
  assert(sanitized.amount === '[AMOUNT REDACTED]', 'Sanitizes amount field in object');
  assert(sanitized.phone === '[PHONE REDACTED]', 'Sanitizes phone field in object');
  assert(sanitized.borrower === '[NAME REDACTED]', 'Sanitizes borrower field in object');
  assert(sanitized.upiId === '[UPI REDACTED]', 'Sanitizes upiId field in object');
  assert(sanitized.merchant === '[NAME REDACTED]', 'Sanitizes merchant field in object');
  assert(sanitized.note === '[NAME REDACTED]', 'Sanitizes note field in object');
  assert(sanitized.status === 'failed', 'Preserves harmless status');
  assert(sanitized.nested.accountNumber === '[ACCT REDACTED]', 'Sanitizes nested account');
  assert(sanitized.nested.smsText === '[SMS TEXT REDACTED]', 'Sanitizes nested SMS');
  assert(sanitized.nested.errorCode === 404, 'Preserves numeric error code');

  console.log(`\nResults: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTests();
