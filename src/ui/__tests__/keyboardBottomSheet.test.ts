/**
 * Unit tests for BottomSheet keyboard & visualViewport layout math (360x640 Android edge-to-edge)
 */

import { computeKeyboardSheetMetrics } from '../BottomSheet';

function runTests() {
  console.log('--- Testing BottomSheet Keyboard & VisualViewport Metrics ---');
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

  // 1. 360x640 with soft keyboard closed
  const closed = computeKeyboardSheetMetrics(640, 640, 0, '92vh');
  assert(closed.keyboardInset === 0, 'Keyboard closed: keyboardInset is 0');
  assert(!closed.isKeyboardOpen, 'Keyboard closed: isKeyboardOpen is false');
  assert(closed.topOffsetPx === 0 && closed.bottomOffsetPx === 0, 'Keyboard closed: container spans full vertical viewport');
  assert(closed.maxHeight === '588px' && closed.maxHeightPx === 588, 'Keyboard closed: resolves clamped 92vh maxHeight (588px)');
  assert(closed.maxHeightPx <= 640 - 16, 'Keyboard closed: maxHeightPx leaves >= 16px top margin');
  assert(
    closed.visibleBottomPx - closed.maxHeightPx >= closed.visibleTopPx + 16 &&
      closed.visibleBottomPx <= 640,
    'Keyboard closed: sheet stays strictly within 640px visible bounds'
  );

  // 2. 360x640 with soft keyboard open (visualViewport shrinks to 340px while innerHeight remains 640px)
  const open = computeKeyboardSheetMetrics(640, 340, 0, '92vh');
  assert(open.keyboardInset === 300, 'Keyboard open (340px vv): keyboardInset is 300px');
  assert(open.isKeyboardOpen, 'Keyboard open (340px vv): isKeyboardOpen is true');
  assert(open.bottomOffsetPx === 300, 'Keyboard open (340px vv): bottomOffsetPx pins sheet above keyboard');
  assert(open.maxHeightPx === 324, 'Keyboard open (340px vv): maxHeightPx is vv.height - 16 (324px)');
  assert(open.maxHeight === '324px', 'Keyboard open (340px vv): CSS maxHeight is 324px');
  assert(open.height === undefined, 'Keyboard open (340px vv): fixed height released to flex-fit content');

  // Verify simulated sheet chrome (handle 16px + header 42px + footer 64px = 122px) + input area
  const sheetBottom = 640 - open.bottomOffsetPx;
  const sheetTop = sheetBottom - open.maxHeightPx;
  const headerAndFooterHeight = 16 + 42 + 64;
  const scrollableInputHeight = open.maxHeightPx - headerAndFooterHeight;
  assert(
    sheetTop >= open.visibleTopPx + 16 && sheetBottom <= open.visibleBottomPx,
    'Keyboard open (340px vv): sheet top & bottom stay strictly inside [0, 340]'
  );
  assert(
    scrollableInputHeight >= 150,
    `Keyboard open (340px vv): scrollable input area retains ample room (${scrollableInputHeight}px) above footer`
  );

  // 3. 360x640 with keyboard open and non-zero visualViewport.offsetTop
  const scrolledVv = computeKeyboardSheetMetrics(640, 340, 40, '92vh');
  assert(scrolledVv.keyboardInset === 260, 'Offset visualViewport: keyboardInset accounts for offsetTop (260px)');
  assert(scrolledVv.topOffsetPx === 40 && scrolledVv.bottomOffsetPx === 260, 'Offset visualViewport: container aligns to [40, 380]');
  assert(scrolledVv.maxHeightPx === 324, 'Offset visualViewport: maxHeightPx remains 324px');
  assert(
    640 - scrolledVv.bottomOffsetPx - scrolledVv.maxHeightPx >= scrolledVv.visibleTopPx + 16 &&
      640 - scrolledVv.bottomOffsetPx === scrolledVv.visibleBottomPx,
    'Offset visualViewport: sheet fits strictly inside shifted visible viewport [40, 380]'
  );

  // 4. detent='half' at 360x640 with keyboard closed vs open
  const halfClosed = computeKeyboardSheetMetrics(640, 640, 0, '92vh', 'half', true);
  assert(!halfClosed.isKeyboardOpen, 'detent=half closed: isKeyboardOpen is false');
  assert(halfClosed.height === '333px' && halfClosed.maxHeight === '333px', 'detent=half closed: keeps clamped 52vh detent (333px)');

  const halfOpen = computeKeyboardSheetMetrics(640, 340, 0, '92vh', 'half', true);
  assert(halfOpen.isKeyboardOpen, 'detent=half open (340px vv): isKeyboardOpen is true');
  assert(halfOpen.bottomOffsetPx === 300, 'detent=half open (340px vv): bottomOffsetPx is 300px');
  assert(halfOpen.maxHeightPx <= 340 - 16, 'detent=half open (340px vv): does not overflow vv.height - 16 (324px vs old 52vh=332.8px)');
  assert(halfOpen.maxHeight === '324px' && halfOpen.height === undefined, 'detent=half open (340px vv): releases fixed 52vh height and caps at 324px');
  assert(
    640 - halfOpen.bottomOffsetPx - halfOpen.maxHeightPx >= 16 &&
      640 - halfOpen.bottomOffsetPx <= 340,
    'detent=half open (340px vv): input area and footer stay strictly inside [16, 340]'
  );

  // 5. adjustResize resized innerHeight (340px) with detent='half' should not crush to 52vh of 340 (176px)
  const adjustResizeHalf = computeKeyboardSheetMetrics(340, 340, 0, '92vh', 'half', true);
  assert(adjustResizeHalf.keyboardInset === 0, 'adjustResize 340px half: keyboardInset is 0');
  assert(adjustResizeHalf.maxHeightPx === 324, 'adjustResize 340px half: expands cap to 324px instead of 176px');
  assert(adjustResizeHalf.height === undefined, 'adjustResize 340px half: releases fixed 52vh height');

  // 6. Explicit smaller pixel cap is preserved when tighter than vv.height - 16
  const smallCap = computeKeyboardSheetMetrics(640, 340, 0, '260px');
  assert(smallCap.maxHeightPx === 260 && smallCap.maxHeight === '260px', 'Smaller explicit 260px cap preserved when keyboard open');

  // 7. Missing visualViewport fallback
  const fallback = computeKeyboardSheetMetrics(640, null, 0, '90vh');
  assert(fallback.keyboardInset === 0 && !fallback.isKeyboardOpen && fallback.maxHeight === '576px', 'Null visualViewport falls back to innerHeight (576px)');

  console.log(`\nResults: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTests();
