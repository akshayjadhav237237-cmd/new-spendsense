/**
 * Phase 4 Unit Tests: Pure Consecutive-Day Streak Calculator
 * Covers day rollover, UTC+14 (Pacific/Kiritimati), UTC-12 (Etc/GMT+12),
 * backfilled dates, and zero dependency on XP/gamification tables.
 */

import assert from 'node:assert';
import { execSync } from 'node:child_process';
import { calculateStreak, formatLocalDate } from '../streakCalculator';

function testLocalStreakLogic() {
  // 1. Day rollover: logged before midnight yesterday, reference right after midnight today (23:59 -> 00:01)
  const day1Late = new Date(2026, 11, 10, 23, 59, 59).getTime();
  const day2Late = new Date(2026, 11, 11, 23, 59, 0).getTime();
  const afterMidnightNoEntryYet = new Date(2026, 11, 12, 0, 1, 0); // Dec 12 00:01
  assert.strictEqual(
    calculateStreak([{ date: day1Late }, { date: day2Late }], [], afterMidnightNoEntryYet),
    2,
    'Day rollover at 00:01 preserves 2-day streak from Dec 10 + Dec 11'
  );

  // Logged after rollover on Dec 12 -> becomes 3
  const day3Early = new Date(2026, 11, 12, 0, 1, 30).getTime();
  assert.strictEqual(
    calculateStreak([{ date: day1Late }, { date: day2Late }, { date: day3Early }], [], afterMidnightNoEntryYet),
    3,
    'Logging at 00:01 increments streak to 3'
  );

  // 2. Backfilled date filling a gap retroactively heals streak
  const d10 = new Date(2026, 11, 10, 12, 0, 0).getTime();
  const d11Missing = new Date(2026, 11, 11, 12, 0, 0).getTime();
  const d12 = new Date(2026, 11, 12, 12, 0, 0).getTime();
  const refDec12 = new Date(2026, 11, 12, 18, 0, 0);

  assert.strictEqual(
    calculateStreak([{ date: d10 }, { date: d12 }], [], refDec12),
    1,
    'Missing Dec 11 breaks streak at 1'
  );
  assert.strictEqual(
    calculateStreak([{ date: d10 }, { date: d11Missing }, { date: d12 }], [], refDec12),
    3,
    'Backfilling Dec 11 heals streak to 3'
  );

  // 3. Muted / 0 state when empty or stale (> 1 day gap)
  const stale = new Date(2026, 11, 9, 23, 59, 59).getTime();
  assert.strictEqual(calculateStreak([], [], refDec12), 0, 'Empty expenses => 0 streak');
  assert.strictEqual(calculateStreak([{ date: stale }], [], refDec12), 0, '2+ day gap => 0 streak');
  assert.strictEqual(formatLocalDate(refDec12), '2026-12-12', 'formatLocalDate produces YYYY-MM-DD');

  console.log('✓ Local rollover & backfill assertions passed');
}

function testTimezoneSubprocess(tz: string, utcIsoRef: string, utcIsoExpList: string[], expectedStreak: number) {
  const script = `
    const { calculateStreak, formatLocalDate } = require('./src/core/streak/streakCalculator');
    const ref = new Date('${utcIsoRef}');
    const exps = ${JSON.stringify(utcIsoExpList)}.map((iso) => ({ date: new Date(iso).getTime() }));
    const s = calculateStreak(exps, [], ref);
    console.log(JSON.stringify({ tz: process.env.TZ, refLocal: formatLocalDate(ref), streak: s }));
    if (s !== ${expectedStreak}) process.exit(2);
  `;
  const out = execSync(`npx tsx -e "${script.replace(/\n/g, ' ').replace(/"/g, '\\"')}"`, {
    env: { ...process.env, TZ: tz },
    encoding: 'utf8',
  }).trim();
  console.log(`✓ TZ=${tz}:`, out);
}

async function main() {
  testLocalStreakLogic();

  // Reference instant: 2026-12-11T10:30:00Z
  // In UTC+14 (Pacific/Kiritimati): 2026-12-12 00:30 (already Dec 12!)
  // Expenses at 2026-12-11T09:00Z (Kiritimati Dec 11 23:00) and 2026-12-10T09:00Z (Kiritimati Dec 10 23:00) -> 2 days ending yesterday (Dec 11)
  testTimezoneSubprocess(
    'Pacific/Kiritimati',
    '2026-12-11T10:30:00.000Z',
    ['2026-12-11T09:00:00.000Z', '2026-12-10T09:00:00.000Z'],
    2
  );

  // In UTC-12 (Etc/GMT+12): 2026-12-11T12:30Z is Dec 11 00:30.
  // Expenses at 2026-12-11T11:30Z (Dec 10 23:30) and 2026-12-10T11:30Z (Dec 09 23:30) -> 2 consecutive days (Dec 09 + Dec 10)
  testTimezoneSubprocess(
    'Etc/GMT+12',
    '2026-12-11T12:30:00.000Z',
    ['2026-12-11T11:30:00.000Z', '2026-12-10T11:30:00.000Z'],
    2
  );

  console.log('\nSTREAK CALCULATOR TESTS PASSED (including UTC+14 & UTC-12)');
}

main();
