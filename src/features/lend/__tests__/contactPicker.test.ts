import assert from 'node:assert/strict';
import {
  dedupeContactNumbers,
  isContactPickerAvailable,
  normalizeContactPhone,
  pickContactWithFlow,
  NO_NUMBER_MESSAGE,
  type ContactPickerPlugin,
  type WebContactsManager,
} from '../contactPicker';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${name}`);
    console.error(err);
  }
}

async function main() {
  // 1. Availability detection
  await runTest('isContactPickerAvailable is true on Android Capacitor even without navigator.contacts', () => {
    const available = isContactPickerAvailable({
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      isPluginAvailable: () => true,
      hasWebContactPicker: () => false,
    });
    assert.equal(available, true);
  });

  await runTest('isContactPickerAvailable supports Web Contact Picker fallback and rejects unsupported web', () => {
    assert.equal(
      isContactPickerAvailable({
        isNativePlatform: () => false,
        getPlatform: () => 'web',
        isPluginAvailable: () => false,
        hasWebContactPicker: () => true,
      }),
      true
    );
    assert.equal(
      isContactPickerAvailable({
        isNativePlatform: () => false,
        getPlatform: () => 'web',
        isPluginAvailable: () => false,
        hasWebContactPicker: () => false,
      }),
      false
    );
  });

  // 2. Normalization & deduplication (+91 / spaces / hyphens / leading 0 equivalence)
  await runTest('normalizeContactPhone and dedupeContactNumbers collapse +91 and spaces equivalents', () => {
    assert.equal(normalizeContactPhone('+91 98765 43210'), '9876543210');
    assert.equal(normalizeContactPhone('098765-43210'), '9876543210');
    assert.equal(normalizeContactPhone('91 9876543210'), '9876543210');
    assert.equal(normalizeContactPhone('0091 98765 43210'), '9876543210');
    assert.equal(normalizeContactPhone('9123456789'), '9123456789');
    assert.equal(normalizeContactPhone('+1 (415) 555-0199'), '+14155550199');
    assert.equal(normalizeContactPhone('---'), '');

    const deduped = dedupeContactNumbers([
      '+91 98765 43210',
      '98765 43210',
      '09876543210',
      '+91-91234-56789',
      '9123456789',
    ]);
    assert.deepEqual(deduped.numbers, ['9876543210', '9123456789']);
  });

  // 3. Permission flow: temporary denial (prompt-with-rationale)
  await runTest('native permission denied once returns non-permanent permission_denied without calling pickContact', async () => {
    let pickCalled = false;
    let requestCalled = false;
    const plugin: Pick<ContactPickerPlugin, 'checkPermission' | 'requestPermission' | 'pickContact'> = {
      checkPermission: async () => ({ contacts: 'prompt', permanentlyDenied: false }),
      requestPermission: async () => {
        requestCalled = true;
        return { contacts: 'prompt-with-rationale', permanentlyDenied: false };
      },
      pickContact: async () => {
        pickCalled = true;
        return { name: 'Should Not Reach', numbers: [] };
      },
    };

    const outcome = await pickContactWithFlow({
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      nativePlugin: plugin,
    });

    assert.equal(requestCalled, true);
    assert.equal(pickCalled, false);
    assert.equal(outcome.status, 'permission_denied');
    if (outcome.status === 'permission_denied') {
      assert.equal(outcome.permanentlyDenied, false);
      assert.match(outcome.message, /denied/i);
    }
  });

  // 4. Permission flow: permanently denied on checkPermission
  await runTest('native permission permanentlyDenied skips requestPermission and returns actionable guidance', async () => {
    let requestCalled = false;
    let pickCalled = false;
    const plugin: Pick<ContactPickerPlugin, 'checkPermission' | 'requestPermission' | 'pickContact'> = {
      checkPermission: async () => ({ contacts: 'denied', permanentlyDenied: true }),
      requestPermission: async () => {
        requestCalled = true;
        return { contacts: 'denied', permanentlyDenied: true };
      },
      pickContact: async () => {
        pickCalled = true;
        return { name: 'Should Not Reach', numbers: [] };
      },
    };

    const outcome = await pickContactWithFlow({
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      nativePlugin: plugin,
    });

    assert.equal(requestCalled, false);
    assert.equal(pickCalled, false);
    assert.equal(outcome.status, 'permission_denied');
    if (outcome.status === 'permission_denied') {
      assert.equal(outcome.permanentlyDenied, true);
      assert.match(outcome.message, /App Settings/i);
    }
  });

  // 5. Permission flow: user permanently denies inside requestPermission dialog
  await runTest('native permission becomes permanentlyDenied after requestPermission denial', async () => {
    const plugin: Pick<ContactPickerPlugin, 'checkPermission' | 'requestPermission' | 'pickContact'> = {
      checkPermission: async () => ({ contacts: 'prompt-with-rationale', permanentlyDenied: false }),
      requestPermission: async () => ({ contacts: 'denied', permanentlyDenied: true }),
      pickContact: async () => ({ name: 'Nope', numbers: [] }),
    };

    const outcome = await pickContactWithFlow({
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      nativePlugin: plugin,
    });

    assert.equal(outcome.status, 'permission_denied');
    if (outcome.status === 'permission_denied') {
      assert.equal(outcome.permanentlyDenied, true);
    }
  });

  // 6. Contact with 0 phone numbers
  await runTest('native contact with 0 numbers returns no_number and preserves non-empty name', async () => {
    const plugin: Pick<ContactPickerPlugin, 'checkPermission' | 'requestPermission' | 'pickContact'> = {
      checkPermission: async () => ({ contacts: 'granted', permanentlyDenied: false }),
      requestPermission: async () => ({ contacts: 'granted', permanentlyDenied: false }),
      pickContact: async () => ({
        cancelled: false,
        name: '  Aarav NoPhone  ',
        numbers: [],
      }),
    };

    const outcome = await pickContactWithFlow({
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      nativePlugin: plugin,
    });

    assert.equal(outcome.status, 'no_number');
    if (outcome.status === 'no_number') {
      assert.equal(outcome.name, 'Aarav NoPhone');
      assert.deepEqual(outcome.numbers, []);
      assert.equal(outcome.message, NO_NUMBER_MESSAGE);
    }
  });

  // 7. Contact with 1 phone number (and equivalent duplicate formats collapse to 1)
  await runTest('native contact with 1 number (including +91/spaces duplicates) auto-selects normalized number', async () => {
    const plugin: Pick<ContactPickerPlugin, 'checkPermission' | 'requestPermission' | 'pickContact'> = {
      checkPermission: async () => ({ contacts: 'prompt', permanentlyDenied: false }),
      requestPermission: async () => ({ contacts: 'granted', permanentlyDenied: false }),
      pickContact: async () => ({
        cancelled: false,
        name: 'Priya Kapoor',
        numbers: ['+91 98765 43210', '9876543210', '098765-43210'],
      }),
    };

    const outcome = await pickContactWithFlow({
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      nativePlugin: plugin,
    });

    assert.equal(outcome.status, 'picked');
    if (outcome.status === 'picked') {
      assert.equal(outcome.name, 'Priya Kapoor');
      assert.equal(outcome.phone, '9876543210');
      assert.deepEqual(outcome.numbers, ['9876543210']);
    }
  });

  // 8. Contact with multiple distinct numbers
  await runTest('native contact with multiple distinct numbers returns multiple_numbers with deduped list and labels', async () => {
    const plugin: Pick<ContactPickerPlugin, 'checkPermission' | 'requestPermission' | 'pickContact'> = {
      checkPermission: async () => ({ contacts: 'granted', permanentlyDenied: false }),
      requestPermission: async () => ({ contacts: 'granted', permanentlyDenied: false }),
      pickContact: async () => ({
        cancelled: false,
        name: 'Rohan Mehta',
        numbers: ['+91 98765 43210', '98765 43210', '+91 91234 56789'],
        numberDetails: [
          { number: '+91 98765 43210', label: 'Mobile' },
          { number: '98765 43210', label: 'Other' },
          { number: '+91 91234 56789', label: 'Work' },
        ],
      }),
    };

    const outcome = await pickContactWithFlow({
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      nativePlugin: plugin,
    });

    assert.equal(outcome.status, 'multiple_numbers');
    if (outcome.status === 'multiple_numbers') {
      assert.equal(outcome.name, 'Rohan Mehta');
      assert.deepEqual(outcome.numbers, ['9876543210', '9123456789']);
      assert.deepEqual(outcome.details, [
        { number: '9876543210', label: 'Mobile' },
        { number: '9123456789', label: 'Work' },
      ]);
    }
  });

  // 9. Native cancel
  await runTest('native picker cancellation resolves to cancelled without error', async () => {
    const plugin: Pick<ContactPickerPlugin, 'checkPermission' | 'requestPermission' | 'pickContact'> = {
      checkPermission: async () => ({ contacts: 'granted' }),
      requestPermission: async () => ({ contacts: 'granted' }),
      pickContact: async () => ({ cancelled: true, name: '', numbers: [] }),
    };

    const outcome = await pickContactWithFlow({
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      nativePlugin: plugin,
    });

    assert.equal(outcome.status, 'cancelled');
  });

  // 10. Web Contact Picker fallback (0, 1, multiple, AbortError)
  await runTest('Web Contact Picker fallback handles 0, 1, multiple numbers and AbortError', async () => {
    const makeWebDeps = (manager: WebContactsManager) => ({
      isNativePlatform: () => false,
      getPlatform: () => 'web',
      hasWebContactPicker: () => true,
      getWebContactsManager: () => manager,
    });

    // 0 numbers
    const zeroOutcome = await pickContactWithFlow(
      makeWebDeps({
        select: async () => [{ name: ['Web NoPhone'], tel: [] }],
      })
    );
    assert.equal(zeroOutcome.status, 'no_number');
    if (zeroOutcome.status === 'no_number') {
      assert.equal(zeroOutcome.name, 'Web NoPhone');
      assert.equal(zeroOutcome.message, NO_NUMBER_MESSAGE);
    }

    // 1 number (with equivalent duplicates)
    const oneOutcome = await pickContactWithFlow(
      makeWebDeps({
        select: async () => [
          { name: ['Web Single'], tel: ['+91 98765 00001', '9876500001'] },
        ],
      })
    );
    assert.equal(oneOutcome.status, 'picked');
    if (oneOutcome.status === 'picked') {
      assert.equal(oneOutcome.phone, '9876500001');
    }

    // multiple distinct numbers
    const multiOutcome = await pickContactWithFlow(
      makeWebDeps({
        select: async () => [
          { name: ['Web Multi'], tel: ['+91 98765 11111', '+91 98765 22222'] },
        ],
      })
    );
    assert.equal(multiOutcome.status, 'multiple_numbers');
    if (multiOutcome.status === 'multiple_numbers') {
      assert.deepEqual(multiOutcome.numbers, ['9876511111', '9876522222']);
    }

    // AbortError
    const abortOutcome = await pickContactWithFlow(
      makeWebDeps({
        select: async () => {
          const err = new Error('User aborted');
          err.name = 'AbortError';
          throw err;
        },
      })
    );
    assert.equal(abortOutcome.status, 'cancelled');
  });

  console.log(`\nContactPicker tests: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exitCode = 1;
  }
}

main();
