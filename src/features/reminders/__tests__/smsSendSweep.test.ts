/**
 * Stage 1 Suspect 3 Sweep Tests:
 * - GSM-7 vs UCS-2 multipart SMS splitting (including ₹ and Hindi/Unicode)
 * - Dual-SIM selection & graceful READ_PHONE_STATE fallback
 * - Permission-denied fallback routing (WhatsApp / Clipboard)
 * - Delivery log status normalization
 */

import assert from 'node:assert/strict';
import {
  analyzeSmsSegments,
  isGsm7Char,
  normalizeSimCardsResponse,
  selectSimForSending,
  resolveSmsFallbackDecision,
  executeSmsPermissionFallback,
  normalizeDeliveryStatus,
  GSM7_SINGLE_LIMIT,
  GSM7_MULTIPART_LIMIT,
  UCS2_SINGLE_LIMIT,
  UCS2_MULTIPART_LIMIT,
} from '../smsSendUtils';

interface TestCase {
  name: string;
  fn: () => void | Promise<void>;
}

const tests: TestCase[] = [];

function it(name: string, fn: () => void | Promise<void>) {
  tests.push({ name, fn });
}

// -----------------------------------------------------------------------------
// 1. GSM-7 vs UCS-2 & Multipart Splitting (especially ₹)
// -----------------------------------------------------------------------------

it('empty string produces 0 segments and GSM-7 encoding', () => {
  const res = analyzeSmsSegments('');
  assert.equal(res.encoding, 'GSM-7');
  assert.equal(res.segments, 0);
  assert.equal(res.partCount, 0);
  assert.deepEqual(res.parts, []);
  assert.equal(res.hasRupeeSymbol, false);
});

it('160 pure ASCII GSM-7 chars fit in 1 segment', () => {
  const msg = 'A'.repeat(GSM7_SINGLE_LIMIT);
  const res = analyzeSmsSegments(msg);
  assert.equal(res.encoding, 'GSM-7');
  assert.equal(res.isUnicode, false);
  assert.equal(res.segments, 1);
  assert.equal(res.unitsUsed, 160);
  assert.equal(res.remainingInCurrentSegment, 0);
  assert.equal(res.parts.length, 1);
});

it('161 pure ASCII GSM-7 chars split into 2 multipart segments (153 + 8)', () => {
  const msg = 'A'.repeat(161);
  const res = analyzeSmsSegments(msg);
  assert.equal(res.encoding, 'GSM-7');
  assert.equal(res.segments, 2);
  assert.equal(res.parts.length, 2);
  assert.equal(res.parts[0].length, GSM7_MULTIPART_LIMIT);
  assert.equal(res.parts[1].length, 8);
  assert.equal(res.parts.join(''), msg);
});

it('GSM-7 extended characters (€, {, [) cost 2 septets and do not split mid-escape', () => {
  assert.equal(isGsm7Char('€'), true);
  assert.equal(isGsm7Char('₹'), false);

  // 158 basic + 1 extended = 160 septets -> 1 segment
  const single = 'a'.repeat(158) + '€';
  const singleRes = analyzeSmsSegments(single);
  assert.equal(singleRes.encoding, 'GSM-7');
  assert.equal(singleRes.unitsUsed, 160);
  assert.equal(singleRes.segments, 1);

  // 152 basic + 1 extended (at boundary 153-154) + 10 basic -> extended moves to part 2
  const boundary = 'a'.repeat(152) + '€' + 'b'.repeat(10);
  const boundaryRes = analyzeSmsSegments(boundary);
  assert.equal(boundaryRes.encoding, 'GSM-7');
  assert.equal(boundaryRes.segments, 2);
  assert.equal(boundaryRes.parts[0], 'a'.repeat(152));
  assert.equal(boundaryRes.parts[1], '€' + 'b'.repeat(10));
});

it('strings containing ₹ switch to UCS-2 with 70/67 limits', () => {
  const msg = 'Hi Rahul, friendly reminder for ₹500 lent for lunch.';
  const res = analyzeSmsSegments(msg);
  assert.equal(res.encoding, 'UCS-2');
  assert.equal(res.isUnicode, true);
  assert.equal(res.hasRupeeSymbol, true);
  assert.equal(res.singleSegmentLimit, UCS2_SINGLE_LIMIT);
  assert.equal(res.multipartSegmentLimit, UCS2_MULTIPART_LIMIT);
  assert.equal(res.segments, 1);
  assert.deepEqual(res.nonGsmChars, ['₹']);
});

it('70-char string with ₹ stays 1 UCS-2 segment; 71-char splits into 67 + 4', () => {
  const exact70 = 'Pay ₹500 ' + 'x'.repeat(61);
  assert.equal(exact70.length, 70);
  const res70 = analyzeSmsSegments(exact70);
  assert.equal(res70.encoding, 'UCS-2');
  assert.equal(res70.segments, 1);
  assert.equal(res70.remainingInCurrentSegment, 0);

  const exact71 = exact70 + 'y';
  assert.equal(exact71.length, 71);
  const res71 = analyzeSmsSegments(exact71);
  assert.equal(res71.encoding, 'UCS-2');
  assert.equal(res71.segments, 2);
  assert.equal(res71.parts[0].length, 67);
  assert.equal(res71.parts[1].length, 4);
  assert.equal(res71.parts.join(''), exact71);
});

it('Hindi Devanagari reminder with ₹ splits cleanly across UCS-2 multipart boundaries', () => {
  const msg =
    'नमस्ते अमित जी, कृपया ₹2,500 का बकाया इस सप्ताह चुका दें। समय मिलने पर पेमेंट कन्फर्म करें। धन्यवाद!';
  const res = analyzeSmsSegments(msg);
  assert.equal(res.encoding, 'UCS-2');
  assert.equal(res.hasRupeeSymbol, true);
  assert.ok(msg.length > UCS2_SINGLE_LIMIT);
  assert.equal(res.segments, Math.ceil(msg.length / UCS2_MULTIPART_LIMIT));
  assert.equal(res.parts.join(''), msg);
  for (const part of res.parts) {
    assert.ok(part.length <= UCS2_MULTIPART_LIMIT);
  }
});

it('surrogate pair emoji at UCS-2 boundary (66..67) is never torn in half', () => {
  const msg = '₹' + 'a'.repeat(65) + '🙏' + 'Thanks';
  // Total UTF-16 code units: 1 + 65 + 2 + 6 = 74 -> 2 parts, surrogate pair starts at index 66
  const res = analyzeSmsSegments(msg);
  assert.equal(res.encoding, 'UCS-2');
  assert.equal(res.segments, 2);
  assert.equal(res.parts[0].length, 66);
  assert.ok(res.parts[1].startsWith('🙏'));
  assert.equal(res.parts.join(''), msg);
});

// -----------------------------------------------------------------------------
// 2. Dual-SIM Selection & Graceful Fallback
// -----------------------------------------------------------------------------

it('selects explicit subscriptionId or slotIndex when dual-SIM list is readable', () => {
  const simPayload = normalizeSimCardsResponse({
    sims: [
      { subscriptionId: 101, simSlotIndex: 0, displayName: 'Jio 4G', carrierName: 'JIO', isDefaultSms: true },
      { subscriptionId: 102, simSlotIndex: 1, displayName: 'Airtel', carrierName: 'AIRTEL', isDefaultSms: false },
    ],
    defaultSubscriptionId: 101,
    canReadSimInfo: true,
    permissionFallback: false,
  });

  assert.equal(simPayload.isDualSim, true);

  const bySubId = selectSimForSending(simPayload, { preferredSubscriptionId: 102 });
  assert.equal(bySubId.subscriptionId, 102);
  assert.equal(bySubId.simSlotIndex, 1);
  assert.equal(bySubId.usedFallback, false);
  assert.equal(bySubId.fallbackReason, 'none');

  const bySlot = selectSimForSending(simPayload, { preferredSlotIndex: 1 });
  assert.equal(bySlot.subscriptionId, 102);
  assert.equal(bySlot.usedFallback, false);
});

it('falls back to default SMS SIM when requested subscriptionId is missing/removed', () => {
  const simPayload = {
    sims: [
      { subscriptionId: 101, simSlotIndex: 0, displayName: 'Jio 4G', isDefaultSms: false },
      { subscriptionId: 102, simSlotIndex: 1, displayName: 'Airtel', isDefaultSms: true },
    ],
    defaultSubscriptionId: 102,
    canReadSimInfo: true,
  };

  const selection = selectSimForSending(simPayload, { preferredSubscriptionId: 999 });
  assert.equal(selection.subscriptionId, 102);
  assert.equal(selection.simSlotIndex, 1);
  assert.equal(selection.usedFallback, true);
  assert.equal(selection.fallbackReason, 'requested_sim_not_found');
});

it('gracefully falls back when READ_PHONE_STATE is absent or throws SecurityException', () => {
  const restricted = selectSimForSending(
    {
      sims: [],
      defaultSubscriptionId: 105,
      canReadSimInfo: false,
      permissionFallback: true,
      reason: 'READ_PHONE_STATE_UNAVAILABLE',
    },
    { preferredSlotIndex: 1 }
  );

  assert.equal(restricted.subscriptionId, 105);
  assert.equal(restricted.simSlotIndex, null);
  assert.equal(restricted.usedFallback, true);
  assert.equal(restricted.fallbackReason, 'sim_info_unavailable');
  assert.equal(restricted.label, 'Default SMS SIM');

  const nullPayload = selectSimForSending(null);
  assert.equal(nullPayload.subscriptionId, null);
  assert.equal(nullPayload.usedFallback, true);
  assert.equal(nullPayload.fallbackReason, 'sim_info_unavailable');
});

// -----------------------------------------------------------------------------
// 3. Permission-Denied Fallback Routing (WhatsApp / Clipboard)
// -----------------------------------------------------------------------------

it('routes permissionDenied response to whatsapp_or_clipboard fallback when phone exists', async () => {
  const decision = resolveSmsFallbackDecision(
    {
      sent: false,
      permissionDenied: true,
      fallback: 'whatsapp_or_clipboard',
    },
    { hasPhoneNumber: true }
  );

  assert.equal(decision.sent, false);
  assert.equal(decision.shouldFallback, true);
  assert.equal(decision.reason, 'permission_denied');
  assert.equal(decision.recommendedChannel, 'whatsapp_or_clipboard');
  assert.equal(decision.autoCopyToClipboard, true);

  let copiedText = '';
  let openedUrl = '';
  const outcome = await executeSmsPermissionFallback(
    {
      phoneNumber: '+919876543210',
      message: 'Hi Amit, reminder for ₹1,000.',
      decision,
      preferWhatsApp: true,
    },
    {
      copyText: async (txt) => {
        copiedText = txt;
        return true;
      },
      openUrl: (url) => {
        openedUrl = url;
        return true;
      },
      buildWhatsAppUrl: (phone, text) =>
        `https://wa.me/${(phone ?? '').replace(/\D/g, '')}?text=${encodeURIComponent(text)}`,
    }
  );

  assert.equal(outcome.clipboardCopied, true);
  assert.equal(outcome.whatsappOpened, true);
  assert.equal(outcome.channelUsed, 'whatsapp_or_clipboard');
  assert.equal(copiedText, 'Hi Amit, reminder for ₹1,000.');
  assert.ok(openedUrl.startsWith('https://wa.me/919876543210?text='));
});

it('handles permanently denied SEND_SMS and missing phone number with clipboard primary', async () => {
  const decision = resolveSmsFallbackDecision(
    {
      sent: false,
      success: false,
      permissionDenied: true,
      permanentlyDenied: true,
      fallback: 'whatsapp_or_clipboard',
    },
    { hasPhoneNumber: false }
  );

  assert.equal(decision.reason, 'permission_permanently_denied');
  assert.equal(decision.recommendedChannel, 'clipboard');
  assert.match(decision.userMessage, /permanently denied/i);

  const outcome = await executeSmsPermissionFallback(
    {
      phoneNumber: null,
      message: 'Reminder ₹750',
      decision,
      preferWhatsApp: false,
    },
    {
      copyText: async () => true,
      buildWhatsAppUrl: (_p, t) => `https://wa.me/?text=${encodeURIComponent(t)}`,
    }
  );

  assert.equal(outcome.clipboardCopied, true);
  assert.equal(outcome.whatsappOpened, false);
  assert.equal(outcome.channelUsed, 'clipboard');
});

it('does not trigger fallback when SMS send succeeds', () => {
  const decision = resolveSmsFallbackDecision(
    { sent: true, success: true, partsSent: 2 },
    { hasPhoneNumber: true }
  );
  assert.equal(decision.sent, true);
  assert.equal(decision.shouldFallback, false);
  assert.equal(decision.reason, 'sent');
  assert.equal(decision.recommendedChannel, 'none');
});

// -----------------------------------------------------------------------------
// 4. Delivery Status Normalization
// -----------------------------------------------------------------------------

it('normalizes queued, sent, partially_delivered, and delivered states accurately', () => {
  const dispatched = normalizeDeliveryStatus({ status: 'dispatched', totalParts: 2 });
  assert.equal(dispatched.phase, 'queued');
  assert.equal(dispatched.isTerminal, false);

  const sent = normalizeDeliveryStatus({ status: 'sent', totalParts: 2, sentPartsOk: 2 });
  assert.equal(sent.phase, 'sent');
  assert.equal(sent.isSuccess, true);
  assert.equal(sent.partSummary, '2/2 parts sent');

  const partialDeliv = normalizeDeliveryStatus({
    status: 'partially_delivered',
    totalParts: 2,
    sentPartsOk: 2,
    deliveredPartsOk: 1,
  });
  assert.equal(partialDeliv.phase, 'partially_delivered');
  assert.equal(partialDeliv.isTerminal, false);
  assert.equal(partialDeliv.partSummary, '1/2 parts delivered');

  const delivered = normalizeDeliveryStatus({
    status: 'delivered',
    totalParts: 2,
    sentPartsOk: 2,
    deliveredPartsOk: 2,
  });
  assert.equal(delivered.phase, 'delivered');
  assert.equal(delivered.isTerminal, true);
  assert.equal(delivered.isSuccess, true);
  assert.equal(delivered.shouldOfferFallback, false);
  assert.equal(delivered.partSummary, '2/2 parts delivered');
});

it('normalizes Android send/delivery failure codes and permission denial with fallback flag', () => {
  const radioOff = normalizeDeliveryStatus({
    action: 'sent',
    resultCode: 2, // SmsManager.RESULT_ERROR_RADIO_OFF
    totalParts: 1,
    sentPartsFailed: 1,
  });
  assert.equal(radioOff.phase, 'failed');
  assert.equal(radioOff.isTerminal, true);
  assert.equal(radioOff.isFailure, true);
  assert.equal(radioOff.shouldOfferFallback, true);
  assert.match(radioOff.errorReason ?? '', /airplane/i);

  const partialSent = normalizeDeliveryStatus({
    status: 'partially_sent',
    totalParts: 2,
    sentPartsOk: 1,
    sentPartsFailed: 1,
    errorReason: 'no_service',
  });
  assert.equal(partialSent.phase, 'partially_sent');
  assert.equal(partialSent.shouldOfferFallback, true);
  assert.match(partialSent.errorReason ?? '', /service/i);

  const permDenied = normalizeDeliveryStatus({ permissionDenied: true });
  assert.equal(permDenied.phase, 'permission_denied');
  assert.equal(permDenied.shouldOfferFallback, true);
});

// -----------------------------------------------------------------------------
// Execute all tests
// -----------------------------------------------------------------------------

async function runAll() {
  let passed = 0;
  let failed = 0;

  for (const t of tests) {
    try {
      await t.fn();
      passed += 1;
      console.log(`PASS: ${t.name}`);
    } catch (err) {
      failed += 1;
      console.error(`FAIL: ${t.name}`);
      console.error(err);
    }
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed, ${tests.length} total`);
  if (failed > 0) {
    process.exitCode = 1;
  }
}

void runAll();
