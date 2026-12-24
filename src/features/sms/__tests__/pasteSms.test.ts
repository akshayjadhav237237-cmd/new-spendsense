import assert from 'node:assert/strict';
import { parsePastedSms, MAX_PASTE_LENGTH } from '../pasteSms';

const alert = 'Rs 450 debited from HDFC Bank A/c XX1234 to SWIGGY via UPI ref 123456789012.';
const txn = parsePastedSms(alert);
assert.ok(txn);
assert.equal(txn.amount, 450);
assert.equal(txn.direction, 'debit');
assert.equal(txn.body, '');
assert.equal(txn.id, parsePastedSms(alert, Date.now() + 60000)?.id);
assert.equal(parsePastedSms('Your OTP is 123456. ' + alert), null);
assert.equal(parsePastedSms('x'.repeat(MAX_PASTE_LENGTH) + alert), null);
assert.equal(parsePastedSms('Happy birthday'), null);
