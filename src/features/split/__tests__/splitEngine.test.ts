/**
 * SpendSense v2 - Split Engine Unit Tests
 * Testing rounding accuracy across 3, 5, 7 participants, modes, and safe undo guard.
 */

import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import initSqlJs from 'sql.js';
import { calculateSplit, executeSplit, undoSplit, canUndoSplit, getSplitByExpenseId, getSplitByLendingId } from '../splitEngine';
import { USER_BORROWER_ID, type SplitParticipantInput } from '../types';
import { SCHEMA_V1, SCHEMA_V2 } from '../../../db/schema';
import type { SQLiteDBConnection } from '@capacitor-community/sqlite';

// Helper to create an in-memory test database with full SpendSense v2 schema
async function createTestDatabase(): Promise<SQLiteDBConnection> {
  const SQL = await initSqlJs({
    locateFile: (file: string) => path.resolve(process.cwd(), 'node_modules/sql.js/dist', file),
  });
  const sqlDb = new SQL.Database();

  const conn: any = {
    async execute(statements: string): Promise<any> {
      sqlDb.exec(statements);
      return { changes: { changes: 1 } };
    },
    async run(statement: string, values?: any[]): Promise<any> {
      sqlDb.run(statement, values || []);
      return { changes: { changes: 1 } };
    },
    async query(statement: string, values?: any[]): Promise<{ values?: any[] }> {
      const stmt = sqlDb.prepare(statement);
      if (values && values.length > 0) {
        stmt.bind(values);
      }
      const rows: any[] = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject());
      }
      stmt.free();
      return { values: rows };
    },
    async isDBOpen() {
      return { result: true };
    },
    async isTransactionActive() {
      return { result: false };
    },
    async beginTransaction() {},
    async commitTransaction() {},
    async rollbackTransaction() {},
  };

  await conn.execute(SCHEMA_V1);
  await conn.execute(SCHEMA_V2);

  return conn as SQLiteDBConnection;
}

describe('Split Engine - Exact Paise/Cent Rounding Accuracy', () => {
  it('splits ₹100.00 across 3 participants with exact paise rounding (remainder to payer)', () => {
    const participants: SplitParticipantInput[] = [
      { borrowerId: USER_BORROWER_ID, name: 'You', isPayer: true },
      { borrowerId: 'bor_1', name: 'Rohan' },
      { borrowerId: 'bor_2', name: 'Priya' },
    ];

    const res = calculateSplit(100.0, 'equal', participants);

    assert.equal(res.isValid, true);
    assert.equal(res.discrepancy, 0);
    assert.equal(res.total, 100.0);
    assert.equal(res.sum, 100.0);

    // 10000 paise / 3 = 3333 paise each, remainder 1 paisa to payer
    assert.equal(res.payerShare.amount, 33.34);
    assert.equal(res.payerShare.amountPaise, 3334);
    assert.equal(res.payerShare.remainderPaise, 1);

    assert.equal(res.friendShares[0].amount, 33.33);
    assert.equal(res.friendShares[0].amountPaise, 3333);

    assert.equal(res.friendShares[1].amount, 33.33);
    assert.equal(res.friendShares[1].amountPaise, 3333);

    // Exact sum check
    const totalCheck = Number(
      (res.payerShare.amount + res.friendShares[0].amount + res.friendShares[1].amount).toFixed(2)
    );
    assert.equal(totalCheck, 100.0);
  });

  it('splits ₹100.03 across 5 participants with exact paise rounding', () => {
    const participants: SplitParticipantInput[] = [
      { borrowerId: USER_BORROWER_ID, name: 'You', isPayer: true },
      { borrowerId: 'bor_1', name: 'Amit' },
      { borrowerId: 'bor_2', name: 'Sneha' },
      { borrowerId: 'bor_3', name: 'Vikram' },
      { borrowerId: 'bor_4', name: 'Ananya' },
    ];

    // 10003 paise / 5 = 2000 paise base, 3 remainder to payer
    const res = calculateSplit(100.03, 'equal', participants);

    assert.equal(res.isValid, true);
    assert.equal(res.discrepancy, 0);
    assert.equal(res.payerShare.amount, 20.03);
    assert.equal(res.payerShare.amountPaise, 2003);
    assert.equal(res.payerShare.remainderPaise, 3);

    res.friendShares.forEach((friend) => {
      assert.equal(friend.amount, 20.0);
      assert.equal(friend.amountPaise, 2000);
    });

    const sum = Number(
      (
        res.payerShare.amount +
        res.friendShares.reduce((acc, f) => acc + f.amount, 0)
      ).toFixed(2)
    );
    assert.equal(sum, 100.03);
  });

  it('splits ₹1,000.00 across 7 participants with exact remainder to payer', () => {
    const participants: SplitParticipantInput[] = [
      { borrowerId: USER_BORROWER_ID, name: 'You', isPayer: true },
      { borrowerId: 'b1', name: 'P1' },
      { borrowerId: 'b2', name: 'P2' },
      { borrowerId: 'b3', name: 'P3' },
      { borrowerId: 'b4', name: 'P4' },
      { borrowerId: 'b5', name: 'P5' },
      { borrowerId: 'b6', name: 'P6' },
    ];

    // 100000 paise / 7 = 14285 base (₹142.85), remainder = 5 paise
    // Payer gets 14285 + 5 = 14290 paise (₹142.90)
    const res = calculateSplit(1000.0, 'equal', participants);

    assert.equal(res.isValid, true);
    assert.equal(res.discrepancy, 0);
    assert.equal(res.payerShare.amount, 142.9);
    assert.equal(res.payerShare.amountPaise, 14290);
    assert.equal(res.payerShare.remainderPaise, 5);

    res.friendShares.forEach((f) => {
      assert.equal(f.amount, 142.85);
      assert.equal(f.amountPaise, 14285);
    });

    const sum = Number(
      (
        res.payerShare.amount +
        res.friendShares.reduce((acc, f) => acc + f.amount, 0)
      ).toFixed(2)
    );
    assert.equal(sum, 1000.0);
  });

  it('splits ₹77.77 across 7 participants with exact paise accuracy', () => {
    const participants: SplitParticipantInput[] = [
      { borrowerId: USER_BORROWER_ID, name: 'You', isPayer: true },
      { borrowerId: 'b1', name: 'P1' },
      { borrowerId: 'b2', name: 'P2' },
      { borrowerId: 'b3', name: 'P3' },
      { borrowerId: 'b4', name: 'P4' },
      { borrowerId: 'b5', name: 'P5' },
      { borrowerId: 'b6', name: 'P6' },
    ];

    // 7777 paise / 7 = 1111 base, 0 remainder
    const res = calculateSplit(77.77, 'equal', participants);

    assert.equal(res.isValid, true);
    assert.equal(res.discrepancy, 0);
    assert.equal(res.payerShare.amount, 11.11);
    assert.equal(res.payerShare.remainderPaise, 0);

    res.friendShares.forEach((f) => {
      assert.equal(f.amount, 11.11);
    });

    const sum = Number(
      (
        res.payerShare.amount +
        res.friendShares.reduce((acc, f) => acc + f.amount, 0)
      ).toFixed(2)
    );
    assert.equal(sum, 77.77);
  });

  it('splits ₹250.75 across 3, 5, and 7 participants without losing a single paisa', () => {
    const counts = [3, 5, 7];

    counts.forEach((count) => {
      const participants: SplitParticipantInput[] = [
        { borrowerId: USER_BORROWER_ID, name: 'You', isPayer: true },
      ];
      for (let i = 1; i < count; i++) {
        participants.push({ borrowerId: `bor_${i}`, name: `Friend ${i}` });
      }

      const res = calculateSplit(250.75, 'equal', participants);
      assert.equal(res.isValid, true);
      assert.equal(res.discrepancy, 0);

      const computedSum = Number(
        (
          res.payerShare.amount +
          res.friendShares.reduce((acc, f) => acc + f.amount, 0)
        ).toFixed(2)
      );
      assert.equal(computedSum, 250.75);
    });
  });

  it('splits ₹0.01 (1 paisa) among 3 participants cleanly (payer gets 1 paisa)', () => {
    const participants: SplitParticipantInput[] = [
      { borrowerId: USER_BORROWER_ID, name: 'You', isPayer: true },
      { borrowerId: 'bor_1', name: 'Friend 1' },
      { borrowerId: 'bor_2', name: 'Friend 2' },
    ];

    const res = calculateSplit(0.01, 'equal', participants);
    assert.equal(res.isValid, true);
    assert.equal(res.discrepancy, 0);
    assert.equal(res.payerShare.amount, 0.01);
    assert.equal(res.payerShare.amountPaise, 1);
    assert.equal(res.friendShares[0].amount, 0);
    assert.equal(res.friendShares[1].amount, 0);
  });
});

describe('Split Engine - Modes (Percentage, By Shares, Custom)', () => {
  it('Percentage mode: handles 33.33%, 33.33%, 33.34% totaling 100% on ₹100.00', () => {
    const participants: SplitParticipantInput[] = [
      { borrowerId: USER_BORROWER_ID, name: 'You', isPayer: true, percentage: 33.34 },
      { borrowerId: 'b1', name: 'Friend 1', percentage: 33.33 },
      { borrowerId: 'b2', name: 'Friend 2', percentage: 33.33 },
    ];

    const res = calculateSplit(100.0, 'percentage', participants);
    assert.equal(res.isValid, true);
    assert.equal(res.discrepancy, 0);
    assert.equal(res.sum, 100.0);

    const sum = Number(
      (res.payerShare.amount + res.friendShares[0].amount + res.friendShares[1].amount).toFixed(2)
    );
    assert.equal(sum, 100.0);
  });

  it('Percentage mode: validates discrepancy when percentages sum to != 100%', () => {
    const participants: SplitParticipantInput[] = [
      { borrowerId: USER_BORROWER_ID, name: 'You', isPayer: true, percentage: 50 },
      { borrowerId: 'b1', name: 'Friend 1', percentage: 30 },
      // total = 80% (under by 20%)
    ];

    const res = calculateSplit(100.0, 'percentage', participants);
    assert.equal(res.isValid, false);
    assert.notEqual(res.discrepancy, 0);
    assert.match(res.validationMessage || '', /must total 100%/i);
  });

  it('By Shares mode: handles uneven ratio 2:3:5 across 3 participants on ₹100.00', () => {
    const participants: SplitParticipantInput[] = [
      { borrowerId: USER_BORROWER_ID, name: 'You', isPayer: true, shares: 2 },
      { borrowerId: 'b1', name: 'Friend 1', shares: 3 },
      { borrowerId: 'b2', name: 'Friend 2', shares: 5 },
    ];

    // Total shares = 10 -> 20%, 30%, 50%
    const res = calculateSplit(100.0, 'shares', participants);
    assert.equal(res.isValid, true);
    assert.equal(res.discrepancy, 0);
    assert.equal(res.payerShare.amount, 20.0);
    assert.equal(res.friendShares[0].amount, 30.0);
    assert.equal(res.friendShares[1].amount, 50.0);
    assert.equal(res.sum, 100.0);
  });

  it('By Shares mode: splits ₹1234.56 across 7 participants with different shares with zero remainder lost', () => {
    const participants: SplitParticipantInput[] = [
      { borrowerId: USER_BORROWER_ID, name: 'You', isPayer: true, shares: 3 },
      { borrowerId: 'b1', name: 'P1', shares: 1 },
      { borrowerId: 'b2', name: 'P2', shares: 2 },
      { borrowerId: 'b3', name: 'P3', shares: 1 },
      { borrowerId: 'b4', name: 'P4', shares: 4 },
      { borrowerId: 'b5', name: 'P5', shares: 2 },
      { borrowerId: 'b6', name: 'P6', shares: 1 },
    ];

    const res = calculateSplit(1234.56, 'shares', participants);
    assert.equal(res.isValid, true);
    assert.equal(res.discrepancy, 0);

    const sum = Number(
      (
        res.payerShare.amount +
        res.friendShares.reduce((acc, f) => acc + f.amount, 0)
      ).toFixed(2)
    );
    assert.equal(sum, 1234.56);
  });

  it('Custom mode: balances correctly when exact amounts are provided', () => {
    const participants: SplitParticipantInput[] = [
      { borrowerId: USER_BORROWER_ID, name: 'You', isPayer: true, customAmount: 50.0 },
      { borrowerId: 'b1', name: 'Friend 1', customAmount: 30.0 },
      { borrowerId: 'b2', name: 'Friend 2', customAmount: 20.0 },
    ];

    const res = calculateSplit(100.0, 'custom', participants);
    assert.equal(res.isValid, true);
    assert.equal(res.discrepancy, 0);
    assert.equal(res.payerShare.amount, 50.0);
    assert.equal(res.friendShares[0].amount, 30.0);
    assert.equal(res.friendShares[1].amount, 20.0);
  });

  it('Custom mode: auto-calculates payer share when payer customAmount is left blank', () => {
    const participants: SplitParticipantInput[] = [
      { borrowerId: USER_BORROWER_ID, name: 'You', isPayer: true }, // left blank
      { borrowerId: 'b1', name: 'Friend 1', customAmount: 40.0 },
      { borrowerId: 'b2', name: 'Friend 2', customAmount: 25.0 },
    ];

    // Total 100, friends take 65, payer takes remaining 35
    const res = calculateSplit(100.0, 'custom', participants);
    assert.equal(res.isValid, true);
    assert.equal(res.discrepancy, 0);
    assert.equal(res.payerShare.amount, 35.0);
    assert.equal(res.friendShares[0].amount, 40.0);
    assert.equal(res.friendShares[1].amount, 25.0);
  });

  it('Custom mode: detects under-allocation and flags discrepancy', () => {
    const participants: SplitParticipantInput[] = [
      { borrowerId: USER_BORROWER_ID, name: 'You', isPayer: true, customAmount: 20.0 },
      { borrowerId: 'b1', name: 'Friend 1', customAmount: 30.0 },
      { borrowerId: 'b2', name: 'Friend 2', customAmount: 20.0 },
    ];

    // Total 100, sum 70, remaining 30
    const res = calculateSplit(100.0, 'custom', participants);
    assert.equal(res.isValid, false);
    assert.equal(res.discrepancy, 30.0);
    assert.match(res.validationMessage || '', /30\.00 remaining/i);
  });
});

describe('Split Engine - Transactional Execution & Safe Undo Guard', () => {
  let db: SQLiteDBConnection;
  const EXPENSE_ID = 'exp_dinner_100';
  const BORROWER_1 = 'bor_rohan';
  const BORROWER_2 = 'bor_priya';

  before(async () => {
    db = await createTestDatabase();

    // 1. Seed account and category
    await db.run(
      `INSERT INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at)
       VALUES ('acc_main', 'Main Account', 'bank', 50000, '₹', 1, 1000, 1000);`
    );
    await db.run(
      `INSERT INTO categories (id, name, icon, color, type, is_default, sort_order)
       VALUES ('cat_food', 'Food', 'ForkKnife', 'var(--semantic-success)', 'expense', 1, 1);`
    );

    // 2. Seed borrowers
    await db.run(
      `INSERT INTO borrowers (id, name, phone, created_at, updated_at)
       VALUES (?, 'Rohan Sharma', '9876543210', 1000, 1000);`,
      [BORROWER_1]
    );
    await db.run(
      `INSERT INTO borrowers (id, name, phone, created_at, updated_at)
       VALUES (?, 'Priya Patel', '9876543211', 1000, 1000);`,
      [BORROWER_2]
    );

    // 3. Seed original expense: ₹600.00
    await db.run(
      `INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at)
       VALUES (?, 'acc_main', 'cat_food', 600.00, 'Team Dinner', 1000, 'upi', 0, 1000, 1000);`,
      [EXPENSE_ID]
    );
  });

  it('executes transactional split: creates split group, shares, and linked lendings while keeping original expense full', async () => {
    const participants: SplitParticipantInput[] = [
      { borrowerId: USER_BORROWER_ID, name: 'You', isPayer: true },
      { borrowerId: BORROWER_1, name: 'Rohan Sharma' },
      { borrowerId: BORROWER_2, name: 'Priya Patel' },
    ];

    const result = await executeSplit(
      {
        expenseId: EXPENSE_ID,
        total: 600.0,
        mode: 'equal',
        participants,
        note: 'Team Dinner split',
      },
      db
    );

    assert.ok(result.group.id);
    assert.equal(result.group.total, 600.0);
    assert.equal(result.group.mode, 'equal');

    // 1. Check original expense retains full amount
    const expRes = await db.query('SELECT amount FROM expenses WHERE id = ?;', [EXPENSE_ID]);
    assert.equal(Number(expRes.values![0].amount), 600.0);

    // 2. Check split_shares records
    const sharesRes = await db.query(
      'SELECT * FROM split_shares WHERE group_id = ? ORDER BY borrower_id;',
      [result.group.id]
    );
    assert.equal(sharesRes.values!.length, 3);

    // 3. Check created lendings
    const lendingsRes = await db.query('SELECT * FROM lendings;');
    // Exactly 2 lendings created for the 2 friends (none for payer)
    assert.equal(lendingsRes.values!.length, 2);

    lendingsRes.values!.forEach((loan: any) => {
      assert.equal(loan.type, 'lent');
      assert.equal(loan.status, 'pending');
      assert.equal(Number(loan.amount), 200.0);
      assert.match(loan.note, /Team Dinner/);
    });

    // 4. Test getSplitByExpenseId query
    const details = await getSplitByExpenseId(EXPENSE_ID, db);
    assert.ok(details);
    assert.equal(details.total, 600.0);
    assert.equal(details.payerShare.share, 200.0);
    assert.equal(details.friendShares.length, 2);
    assert.equal(details.canUndo, true);

    // 5. Test getSplitByLendingId query
    const firstFriendLendingId = details.friendShares[0].lending_id!;
    const reverseDetails = await getSplitByLendingId(firstFriendLendingId, db);
    assert.ok(reverseDetails);
    assert.equal(reverseDetails.expense_id, EXPENSE_ID);
  });

  it('Safe Undo Guard: BLOCKS deletion when a payment has been recorded against a linked lending', async () => {
    const details = await getSplitByExpenseId(EXPENSE_ID, db);
    assert.ok(details);

    const rohanShare = details.friendShares.find((s) => s.borrower_id === BORROWER_1);
    assert.ok(rohanShare?.lending_id);

    // Record a payment of ₹100 against Rohan's linked loan
    await db.run(
      `INSERT INTO payments (id, lending_id, amount, payment_date, note, created_at)
       VALUES ('pmt_rohan_1', ?, 100.0, 2000, 'Partial repayment', 2000);`,
      [rohanShare.lending_id]
    );

    // Check canUndoSplit
    const canUndo = await canUndoSplit(EXPENSE_ID, db);
    assert.equal(canUndo.canUndo, false);
    assert.equal(canUndo.totalPaid, 100.0);
    assert.equal(canUndo.paymentsCount, 1);
    assert.match(canUndo.message || '', /already paid something back/);
    // Shown in a toast, so it must not give away amounts that are hidden on screen.
    assert.doesNotMatch(canUndo.message || '', /\d/);
    assert.match(canUndo.message || '', /Rohan Sharma/);

    // Attempting to undoSplit MUST throw an informative error!
    await assert.rejects(
      async () => {
        await undoSplit(EXPENSE_ID, db);
      },
      (err: Error) => {
        assert.match(err.message, /Cannot undo split: .* already paid something back/);
        return true;
      }
    );

    // Verify records were NOT deleted
    const groupCheck = await db.query('SELECT * FROM split_groups WHERE expense_id = ?;', [
      EXPENSE_ID,
    ]);
    assert.equal(groupCheck.values!.length, 1);

    const lendingsCheck = await db.query('SELECT * FROM lendings;');
    assert.equal(lendingsCheck.values!.length, 2);
  });

  it('Safe Undo Guard: allows undo and cleans up linked loans once payment is removed', async () => {
    // Delete the recorded payment
    await db.run('DELETE FROM payments WHERE id = ?;', ['pmt_rohan_1']);

    // Now canUndoSplit should be true
    const canUndo = await canUndoSplit(EXPENSE_ID, db);
    assert.equal(canUndo.canUndo, true);
    assert.equal(canUndo.paymentsCount, 0);

    // Execute undoSplit
    const undoRes = await undoSplit(EXPENSE_ID, db);
    assert.equal(undoRes.success, true);
    assert.equal(undoRes.deletedLendingsCount, 2);
    assert.equal(undoRes.deletedSharesCount, 3);

    // Verify all split and lending records are deleted
    const groupCheck = await db.query('SELECT * FROM split_groups WHERE expense_id = ?;', [
      EXPENSE_ID,
    ]);
    assert.equal(groupCheck.values!.length, 0);

    const sharesCheck = await db.query('SELECT * FROM split_shares;');
    assert.equal(sharesCheck.values!.length, 0);

    const lendingsCheck = await db.query('SELECT * FROM lendings;');
    assert.equal(lendingsCheck.values!.length, 0);

    // Original expense remains completely untouched!
    const expRes = await db.query('SELECT amount, note FROM expenses WHERE id = ?;', [EXPENSE_ID]);
    assert.equal(Number(expRes.values![0].amount), 600.0);
    assert.equal(expRes.values![0].note, 'Team Dinner');
  });

  it('Safe Edit: re-executing split safely updates lendings and shares when no payments exist', async () => {
    // 1. Initial split: ₹600 equal between You and Rohan (2 people, ₹300 each)
    const initialParticipants: SplitParticipantInput[] = [
      { borrowerId: USER_BORROWER_ID, name: 'You', isPayer: true },
      { borrowerId: BORROWER_1, name: 'Rohan Sharma' },
    ];

    await executeSplit(
      {
        expenseId: EXPENSE_ID,
        total: 600.0,
        mode: 'equal',
        participants: initialParticipants,
      },
      db
    );

    let details = await getSplitByExpenseId(EXPENSE_ID, db);
    assert.equal(details?.shares.length, 2);
    assert.equal(details?.payerShare.share, 300.0);

    // 2. Edit split: re-split with You, Rohan, AND Priya (3 people, ₹200 each)
    const updatedParticipants: SplitParticipantInput[] = [
      { borrowerId: USER_BORROWER_ID, name: 'You', isPayer: true },
      { borrowerId: BORROWER_1, name: 'Rohan Sharma' },
      { borrowerId: BORROWER_2, name: 'Priya Patel' },
    ];

    await executeSplit(
      {
        expenseId: EXPENSE_ID,
        total: 600.0,
        mode: 'equal',
        participants: updatedParticipants,
      },
      db
    );

    details = await getSplitByExpenseId(EXPENSE_ID, db);
    assert.equal(details?.shares.length, 3);
    assert.equal(details?.payerShare.share, 200.0);
    assert.equal(details?.friendShares.length, 2);

    // 3. Add payment to Rohan
    const rohanShare = details?.friendShares.find((s) => s.borrower_id === BORROWER_1);
    await db.run(
      `INSERT INTO payments (id, lending_id, amount, payment_date, note, created_at)
       VALUES ('pmt_rohan_edit_test', ?, 50.0, 3000, 'Test payment', 3000);`,
      [rohanShare!.lending_id]
    );

    // 4. Attempting to edit again MUST be blocked!
    await assert.rejects(
      async () => {
        await executeSplit(
          {
            expenseId: EXPENSE_ID,
            total: 600.0,
            mode: 'equal',
            participants: initialParticipants,
          },
          db
        );
      },
      (err: Error) => {
        assert.match(err.message, /Cannot undo split|Cannot modify split/);
        return true;
      }
    );

    // Clean up test payment and undo split
    await db.run('DELETE FROM payments WHERE id = ?;', ['pmt_rohan_edit_test']);
    await undoSplit(EXPENSE_ID, db);
  });
});
