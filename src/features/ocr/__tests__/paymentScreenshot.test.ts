/**
 * Payment-app screenshots: the merchant is the "Paid to" name, never the
 * status line ("Bill Payment Successful", "Transaction Successful").
 */
import { describe, it } from 'node:test';
import assert from 'node:assert';
// @ts-ignore - Needed for Node.js native test runner ESM resolution
import { extractMerchant } from '../ocrExtractor.ts';

describe('OCR merchant on payment screenshots', () => {
  it('ignores "Bill Payment Successful" and uses the biller after "Paid to"', () => {
    const text = ['10:42', 'Bill Payment Successful', '19 Dec 2026, 10:41 am', 'Paid to', 'Airtel Postpaid', '9876543210', '₹ 599', 'Debited from', 'XXXX1234', 'Transaction ID', 'T2612191041'].join('\n');
    assert.strictEqual(extractMerchant(text).merchant, 'Airtel Postpaid');
  });

  it('reads an inline "Paid to <name>"', () => {
    const text = ['Transaction Successful', 'Paid to Rahul Sharma', 'rahul@okaxis', '₹250'].join('\n');
    assert.strictEqual(extractMerchant(text).merchant, 'Rahul Sharma');
  });

  it('skips UPI IDs after "To"', () => {
    const text = ['Payment successful', 'To', 'blinkit@ybl', 'Blinkit', '₹ 412.00', 'UPI transaction ID', '612345678901'].join('\n');
    assert.strictEqual(extractMerchant(text).merchant, 'Blinkit');
  });

  it('maps a known brand after "Paid to"', () => {
    const text = ['Paid successfully to', 'Starbucks', '₹ 340'].join('\n');
    assert.strictEqual(extractMerchant(text).merchant, 'Starbucks Coffee');
  });

  it('leaves the merchant empty instead of guessing when no name is found', () => {
    const text = ['Bill Payment Successful', '₹ 1,250', '19 Dec 2026', 'Transaction ID T123'].join('\n');
    const r = extractMerchant(text);
    assert.strictEqual(r.merchant, null);
  });

  it('still reads normal receipts the old way', () => {
    const text = ['SHREE GANESH SWEETS', 'MG Road, Pune', 'Tax Invoice', 'Total 320.00'].join('\n');
    assert.strictEqual(extractMerchant(text).merchant, 'SHREE GANESH SWEETS');
  });

  it('does not treat "add more sugar" as More Retail', () => {
    const text = ['add more sugar', 'Total 50.00'].join('\n');
    assert.notStrictEqual(extractMerchant(text).merchant, 'More Retail');
  });

  it('does not treat "social media" as Social', () => {
    const text = ['social media', 'Total 120.00'].join('\n');
    assert.notStrictEqual(extractMerchant(text).merchant, 'Social');
  });
});
