import assert from 'node:assert/strict';

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

async function run() {
  const { moneyText, areAmountsHidden } = await import('../moneyText');

  assert.equal(areAmountsHidden(), false);
  assert.match(moneyText(1234), /1,234/);

  store.set('spendsense_hide_amounts', '1');
  assert.equal(areAmountsHidden(), true);
  const hidden = moneyText(1234);
  assert.doesNotMatch(hidden, /\d/, 'no digits while amounts are hidden');
  assert.match(hidden, /\u2022{4}$/);

  assert.match(moneyText(1234, {}, false), /1,234/, 'explicit reveal wins');
  console.log('moneyText: all checks passed');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
