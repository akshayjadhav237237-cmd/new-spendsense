/**
 * SpendSense v2 - Accounts Feature Engine Test Suite
 * Comprehensive unit testing for:
 * - Multi-account live balance computation
 * - Debits, credits, internal transfers, and transfer reversals
 * - Negative balances, overdraft, and decimal precision
 * - Transfer input validation and error guards
 * - End-to-end atomic transfer execution & reversal cycle
 * - Stroke icon and color resolution
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  calculateLiveBalance,
  computeAccountBalances,
  resolveAccountVisuals,
  validateTransferInput,
  roundCurrency,
  _resetInMemoryStore,
  getAllTransfers,
  executeTransfer,
  reverseTransfer,
} from '../accountsEngine';
import type {
  Account,
  TransactionSummaryInput,
  TransferSummaryInput,
} from '../types';

describe('accountsEngine - Live Balance Calculation Formula', () => {
  test('returns 0 when all parameters are 0 or omitted', () => {
    const balance = calculateLiveBalance({});
    assert.strictEqual(balance, 0);
  });

  test('formula matches: opening_balance + income - expenses - transfers_out + transfers_in', () => {
    const balance = calculateLiveBalance({
      opening_balance: 10000,
      total_income: 5000,
      total_expenses: 3200,
      total_transfers_out: 2000,
      total_transfers_in: 1500,
    });
    // 10000 + 5000 - 3200 - 2000 + 1500 = 11300
    assert.strictEqual(balance, 11300);
  });

  test('correctly handles expenses only (debits against opening balance)', () => {
    const balance = calculateLiveBalance({
      opening_balance: 5000,
      total_expenses: 1250.5,
    });
    // 5000 - 1250.5 = 3749.50
    assert.strictEqual(balance, 3749.5);
  });

  test('correctly handles income only (credits to account)', () => {
    const balance = calculateLiveBalance({
      opening_balance: 2000,
      total_income: 18500.75,
    });
    assert.strictEqual(balance, 20500.75);
  });

  test('correctly handles negative balances (overdraft / credit card balances)', () => {
    const balance = calculateLiveBalance({
      opening_balance: 0,
      total_expenses: 7420,
    });
    assert.strictEqual(balance, -7420);
  });

  test('eliminates IEEE-754 floating point arithmetic precision drift', () => {
    // 0.1 + 0.2 in JS float produces 0.30000000000000004
    const balance = calculateLiveBalance({
      opening_balance: 0.1,
      total_income: 0.2,
      total_expenses: 0.05,
    });
    assert.strictEqual(balance, 0.25);
  });

  test('correctly computes with multiple inflows and outflows', () => {
    const balance = calculateLiveBalance({
      opening_balance: 1000,
      total_income: 2500,
      total_expenses: 1800,
      total_transfers_out: 500,
      total_transfers_in: 200,
    });
    // 1000 + 2500 - 1800 - 500 + 200 = 1400
    assert.strictEqual(balance, 1400);
  });
});

describe('accountsEngine - Multi-Account Balances Computation', () => {
  const mockAccounts: Account[] = [
    {
      id: 'acc_cash',
      name: 'Cash In Hand',
      type: 'cash',
      balance: 1500,
      currency: '₹',
      is_default: 1,
      created_at: 1000,
      updated_at: 1000,
    },
    {
      id: 'acc_bank',
      name: 'Salary Bank Account',
      type: 'bank',
      balance: 50000,
      currency: '₹',
      is_default: 0,
      created_at: 1000,
      updated_at: 1000,
    },
    {
      id: 'acc_wallet',
      name: 'Paytm Wallet',
      type: 'wallet',
      balance: 200,
      currency: '₹',
      is_default: 0,
      created_at: 1000,
      updated_at: 1000,
    },
  ];

  test('computes live balances accurately across multiple accounts', () => {
    const transactions: TransactionSummaryInput[] = [
      // Salary credited to bank
      { accountId: 'acc_bank', type: 'income', amount: 75000 },
      // Groceries paid via cash
      { accountId: 'acc_cash', type: 'expense', amount: 650 },
      // Rent paid via bank
      { accountId: 'acc_bank', type: 'expense', amount: 22000 },
      // Snacks paid via wallet
      { accountId: 'acc_wallet', type: 'expense', amount: 150 },
    ];

    const transfers: TransferSummaryInput[] = [
      // Bank to Wallet transfer (₹1000)
      {
        id: 'tr_1',
        fromAccountId: 'acc_bank',
        toAccountId: 'acc_wallet',
        amount: 1000,
        status: 'completed',
      },
      // Bank to Cash ATM withdrawal (₹5000)
      {
        id: 'tr_2',
        fromAccountId: 'acc_bank',
        toAccountId: 'acc_cash',
        amount: 5000,
        status: 'completed',
      },
    ];

    const results = computeAccountBalances(mockAccounts, transactions, transfers);

    const cash = results.find((a) => a.id === 'acc_cash')!;
    const bank = results.find((a) => a.id === 'acc_bank')!;
    const wallet = results.find((a) => a.id === 'acc_wallet')!;

    // Cash: opening 1500 - expense 650 + transfer_in 5000 = 5850
    assert.strictEqual(cash.opening_balance, 1500);
    assert.strictEqual(cash.total_expenses, 650);
    assert.strictEqual(cash.total_transfers_in, 5000);
    assert.strictEqual(cash.live_balance, 5850);

    // Bank: opening 50000 + income 75000 - expense 22000 - transfers_out (1000+5000=6000) = 97000
    assert.strictEqual(bank.opening_balance, 50000);
    assert.strictEqual(bank.total_income, 75000);
    assert.strictEqual(bank.total_expenses, 22000);
    assert.strictEqual(bank.total_transfers_out, 6000);
    assert.strictEqual(bank.live_balance, 97000);

    // Wallet: opening 200 - expense 150 + transfer_in 1000 = 1050
    assert.strictEqual(wallet.opening_balance, 200);
    assert.strictEqual(wallet.total_expenses, 150);
    assert.strictEqual(wallet.total_transfers_in, 1000);
    assert.strictEqual(wallet.live_balance, 1050);

    // Net worth integrity test:
    // Total opening: 51,700
    // Total income: 75,000
    // Total expenses: 22,800
    // Expected net worth: 51,700 + 75,000 - 22,800 = 103,900
    const totalLive = results.reduce((sum, a) => sum + a.live_balance, 0);
    assert.strictEqual(totalLive, 103900);
  });

  test('excludes reversed transfers from balance computation', () => {
    const transactions: TransactionSummaryInput[] = [];
    const transfers: TransferSummaryInput[] = [
      {
        id: 'tr_valid',
        fromAccountId: 'acc_bank',
        toAccountId: 'acc_cash',
        amount: 2000,
        status: 'completed',
      },
      {
        id: 'tr_reversed',
        fromAccountId: 'acc_bank',
        toAccountId: 'acc_cash',
        amount: 8000,
        status: 'reversed', // should NOT impact balances
      },
    ];

    const results = computeAccountBalances(mockAccounts, transactions, transfers);
    const bank = results.find((a) => a.id === 'acc_bank')!;
    const cash = results.find((a) => a.id === 'acc_cash')!;

    // Only the completed ₹2,000 transfer applies
    assert.strictEqual(bank.total_transfers_out, 2000);
    assert.strictEqual(bank.live_balance, 48000); // 50000 - 2000

    assert.strictEqual(cash.total_transfers_in, 2000);
    assert.strictEqual(cash.live_balance, 3500); // 1500 + 2000
  });

  test('handles zero initial accounts without exceptions', () => {
    const results = computeAccountBalances([], [], []);
    assert.strictEqual(results.length, 0);
  });
});

describe('accountsEngine - Transfer Validation & Error Guards', () => {
  test('rejects transfer when source and target accounts are identical', () => {
    const res = validateTransferInput({
      fromAccountId: 'acc_1',
      toAccountId: 'acc_1',
      amount: 100,
    });
    assert.strictEqual(res.valid, false);
    assert.match(res.error || '', /cannot be the same/i);
  });

  test('rejects transfer when amount is zero or negative', () => {
    const zeroRes = validateTransferInput({
      fromAccountId: 'acc_1',
      toAccountId: 'acc_2',
      amount: 0,
    });
    assert.strictEqual(zeroRes.valid, false);

    const negRes = validateTransferInput({
      fromAccountId: 'acc_1',
      toAccountId: 'acc_2',
      amount: -50,
    });
    assert.strictEqual(negRes.valid, false);
  });

  test('rejects transfer when account IDs are missing', () => {
    const missingRes = validateTransferInput({
      fromAccountId: '',
      toAccountId: 'acc_2',
      amount: 100,
    });
    assert.strictEqual(missingRes.valid, false);

    const missingDest = validateTransferInput({
      fromAccountId: 'acc_1',
      toAccountId: '',
      amount: 100,
    });
    assert.strictEqual(missingDest.valid, false);
  });

  test('rejects NaN or non-number amounts', () => {
    const nanRes = validateTransferInput({
      fromAccountId: 'acc_1',
      toAccountId: 'acc_2',
      amount: NaN,
    });
    assert.strictEqual(nanRes.valid, false);
  });

  test('accepts valid transfer input', () => {
    const validRes = validateTransferInput({
      fromAccountId: 'acc_1',
      toAccountId: 'acc_2',
      amount: 2500,
      note: 'Rent share',
    });
    assert.strictEqual(validRes.valid, true);
  });
});

describe('accountsEngine - Transfer Execution & Atomic Reversal Cycle', () => {
  test('full end-to-end cycle: transfer funds and reverse transfer', async () => {
    _resetInMemoryStore();

    // Mock SQLite DB connection for isolated atomic testing
    const accountsDb: Record<string, Account> = {
      acc_src: {
        id: 'acc_src',
        name: 'Checking',
        type: 'bank',
        balance: 10000,
        currency: '₹',
        is_default: 1,
        created_at: 1,
        updated_at: 1,
      },
      acc_dst: {
        id: 'acc_dst',
        name: 'Savings',
        type: 'savings',
        balance: 5000,
        currency: '₹',
        is_default: 0,
        created_at: 1,
        updated_at: 1,
      },
    };

    let settingsStore: Record<string, string> = {};

    const mockDb: any = {
      query: async (sql: string, params: any[] = []) => {
        if (sql.includes('FROM accounts WHERE id = ?')) {
          const id = params[0];
          return { values: accountsDb[id] ? [accountsDb[id]] : [] };
        }
        if (sql.includes('SELECT value FROM settings WHERE key = ?')) {
          const key = params[0];
          return { values: settingsStore[key] ? [{ value: settingsStore[key] }] : [] };
        }
        return { values: [] };
      },
      run: async (sql: string, params: any[] = []) => {
        if (sql.includes('UPDATE accounts SET balance = balance - ?')) {
          const [amount, now, id] = params;
          if (accountsDb[id]) {
            accountsDb[id].balance -= amount;
            accountsDb[id].updated_at = now;
          }
        } else if (sql.includes('UPDATE accounts SET balance = balance + ?')) {
          const [amount, now, id] = params;
          if (accountsDb[id]) {
            accountsDb[id].balance += amount;
            accountsDb[id].updated_at = now;
          }
        } else if (sql.includes('INSERT INTO settings')) {
          const [key, value] = params;
          settingsStore[key] = value;
        }
        return { changes: 1 };
      },
    };

    // 1. Initial State Check
    assert.strictEqual(accountsDb.acc_src.balance, 10000);
    assert.strictEqual(accountsDb.acc_dst.balance, 5000);

    // 2. Execute Transfer of ₹3,000 from Checking to Savings
    const transfer = await executeTransfer(
      {
        fromAccountId: 'acc_src',
        toAccountId: 'acc_dst',
        amount: 3000,
        note: 'Monthly emergency fund transfer',
      },
      mockDb
    );

    assert.strictEqual(transfer.amount, 3000);
    assert.strictEqual(transfer.status, 'completed');
    assert.strictEqual(transfer.from_account_id, 'acc_src');
    assert.strictEqual(transfer.to_account_id, 'acc_dst');

    // Verify atomic balance updates in database
    assert.strictEqual(accountsDb.acc_src.balance, 7000); // 10000 - 3000
    assert.strictEqual(accountsDb.acc_dst.balance, 8000); // 5000 + 3000

    // Verify stored transfer record in settings
    const storedTransfers = await getAllTransfers(mockDb);
    assert.strictEqual(storedTransfers.length, 1);
    assert.strictEqual(storedTransfers[0].id, transfer.id);

    // 3. Reverse the transfer
    const reversed = await reverseTransfer(
      {
        transferId: transfer.id,
        reason: 'Accidental duplicate',
      },
      mockDb
    );

    assert.strictEqual(reversed.id, transfer.id);
    assert.strictEqual(reversed.status, 'reversed');
    assert.ok(reversed.reversed_at && reversed.reversed_at > 0);

    // Verify balances restored to EXACT original state
    assert.strictEqual(accountsDb.acc_src.balance, 10000); // restored back to 10,000
    assert.strictEqual(accountsDb.acc_dst.balance, 5000);  // restored back to 5,000

    // 4. Attempting to reverse an already reversed transfer throws error
    await assert.rejects(
      async () => {
        await reverseTransfer({ transferId: transfer.id }, mockDb);
      },
      { message: /already been reversed/i }
    );

    // 5. Attempting to reverse a non-existent transfer throws error
    await assert.rejects(
      async () => {
        await reverseTransfer({ transferId: 'tr_does_not_exist' }, mockDb);
      },
      { message: /not found/i }
    );
  });

  test('multiple sequential transfers maintain aggregate balance integrity', async () => {
    _resetInMemoryStore();

    const accountsDb: Record<string, Account> = {
      acc_a: {
        id: 'acc_a',
        name: 'Account A',
        type: 'bank',
        balance: 20000,
        currency: '₹',
        is_default: 1,
        created_at: 1,
        updated_at: 1,
      },
      acc_b: {
        id: 'acc_b',
        name: 'Account B',
        type: 'bank',
        balance: 10000,
        currency: '₹',
        is_default: 0,
        created_at: 1,
        updated_at: 1,
      },
    };

    let settingsStore: Record<string, string> = {};

    const mockDb: any = {
      query: async (sql: string, params: any[] = []) => {
        if (sql.includes('FROM accounts WHERE id = ?')) {
          const id = params[0];
          return { values: accountsDb[id] ? [accountsDb[id]] : [] };
        }
        if (sql.includes('SELECT value FROM settings WHERE key = ?')) {
          const key = params[0];
          return { values: settingsStore[key] ? [{ value: settingsStore[key] }] : [] };
        }
        return { values: [] };
      },
      run: async (sql: string, params: any[] = []) => {
        if (sql.includes('UPDATE accounts SET balance = balance - ?')) {
          const [amount, now, id] = params;
          if (accountsDb[id]) {
            accountsDb[id].balance -= amount;
            accountsDb[id].updated_at = now;
          }
        } else if (sql.includes('UPDATE accounts SET balance = balance + ?')) {
          const [amount, now, id] = params;
          if (accountsDb[id]) {
            accountsDb[id].balance += amount;
            accountsDb[id].updated_at = now;
          }
        } else if (sql.includes('INSERT INTO settings')) {
          const [key, value] = params;
          settingsStore[key] = value;
        }
        return { changes: 1 };
      },
    };

    // Initial sum: 20000 + 10000 = 30000
    const initialTotal = accountsDb.acc_a.balance + accountsDb.acc_b.balance;
    assert.strictEqual(initialTotal, 30000);

    // Transfer 1: 5000 A -> B
    const t1 = await executeTransfer({ fromAccountId: 'acc_a', toAccountId: 'acc_b', amount: 5000 }, mockDb);
    assert.strictEqual(accountsDb.acc_a.balance, 15000);
    assert.strictEqual(accountsDb.acc_b.balance, 15000);
    assert.strictEqual(accountsDb.acc_a.balance + accountsDb.acc_b.balance, 30000);

    // Transfer 2: 2500 B -> A
    await executeTransfer({ fromAccountId: 'acc_b', toAccountId: 'acc_a', amount: 2500 }, mockDb);
    assert.strictEqual(accountsDb.acc_a.balance, 17500);
    assert.strictEqual(accountsDb.acc_b.balance, 12500);
    assert.strictEqual(accountsDb.acc_a.balance + accountsDb.acc_b.balance, 30000);

    // Reverse Transfer 1: restores 5000 back from B to A
    await reverseTransfer({ transferId: t1.id }, mockDb);
    // After t1 reversal: A should have 17500 + 5000 = 22500, B should have 12500 - 5000 = 7500
    assert.strictEqual(accountsDb.acc_a.balance, 22500);
    assert.strictEqual(accountsDb.acc_b.balance, 7500);
    assert.strictEqual(accountsDb.acc_a.balance + accountsDb.acc_b.balance, 30000);
  });
});

describe('accountsEngine - Visuals & Icon Resolution', () => {
  test('resolves default color and stroke icon based on account type', () => {
    const cashVisuals = resolveAccountVisuals({ type: 'cash' });
    assert.strictEqual(cashVisuals.color, 'var(--semantic-success)');
    assert.strictEqual(cashVisuals.icon, 'Money');

    const bankVisuals = resolveAccountVisuals({ type: 'bank' });
    assert.strictEqual(bankVisuals.color, 'var(--accent)');
    assert.strictEqual(bankVisuals.icon, 'Bank');

    const walletVisuals = resolveAccountVisuals({ type: 'wallet' });
    assert.strictEqual(walletVisuals.color, 'var(--accent)');
    assert.strictEqual(walletVisuals.icon, 'Wallet');

    const creditVisuals = resolveAccountVisuals({ type: 'credit' });
    assert.strictEqual(creditVisuals.color, 'var(--semantic-warning)');
    assert.strictEqual(creditVisuals.icon, 'CreditCard');

    const savingsVisuals = resolveAccountVisuals({ type: 'savings' });
    assert.strictEqual(savingsVisuals.color, 'var(--semantic-success)');
    assert.strictEqual(savingsVisuals.icon, 'PiggyBank');

    const investmentVisuals = resolveAccountVisuals({ type: 'investment' });
    assert.strictEqual(investmentVisuals.color, 'var(--accent)');
    assert.strictEqual(investmentVisuals.icon, 'TrendUp');
  });

  test('user metadata color and icon override default type visuals', () => {
    const customVisuals = resolveAccountVisuals(
      { type: 'bank' },
      { color: 'var(--semantic-expense)', icon: 'ShieldCheck' }
    );
    assert.strictEqual(customVisuals.color, 'var(--semantic-expense)');
    assert.strictEqual(customVisuals.icon, 'ShieldCheck');
  });

  test('falls back safely for unknown or empty account types', () => {
    const fallbackVisuals = resolveAccountVisuals({ type: 'crypto_vault' });
    assert.ok(fallbackVisuals.color);
    assert.strictEqual(fallbackVisuals.icon, 'CurrencyInr');
  });
});

describe('accountsEngine - Currency Rounding Helper', () => {
  test('rounds numbers cleanly to two decimals', () => {
    assert.strictEqual(roundCurrency(10.556), 10.56);
    assert.strictEqual(roundCurrency(10.554), 10.55);
    assert.strictEqual(roundCurrency(0), 0);
    assert.strictEqual(roundCurrency(-25.456), -25.46);
  });

  test('handles invalid inputs safely', () => {
    assert.strictEqual(roundCurrency(NaN), 0);
    assert.strictEqual(roundCurrency(Infinity), 0);
  });
});
