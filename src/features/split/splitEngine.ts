/**
 * SpendSense v2 - Split Engine
 * Modes: Equal, Custom amounts, Percentage, By Shares.
 * Exact paise/cent rounding: ensures the sum of all participant shares equals the expense total exactly;
 * any rounding remainder goes to the payer (user), or to a friend when the payer has no share.
 *
 * Transactional execution:
 * - Creates/links records in `split_groups` and `split_shares`.
 * - Keeps original expense record with full amount.
 * - Automatically creates one `lending` record per friend for their share (type='lent', status='pending', linked to borrower).
 * - Edit / Undo split: safely recomputes or removes linked lendings.
 *   Blocks deletion if payments have already been recorded against any linked lending, providing an informative message.
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { getDb, runInTransaction } from '../../db/connection';
import { generateId } from '../../db/utils';
import { emitDataChange } from '../../core/data/dataEvents';
import { formatINR } from '../../core/format/currency';
import {
  USER_BORROWER_ID,
  type SplitMode,
  type SplitGroup,
  type SplitShare,
  type SplitParticipantInput,
  type SplitResultShare,
  type SplitCalculationResult,
  type SplitShareWithDetails,
  type SplitDetails,
  type ExecuteSplitInput,
  type CanUndoSplitResult,
  type UndoSplitResult,
} from './types';

/** Adds leftover paise to the first person who has a share. */
function giveRemainder(shares: SplitResultShare[], hasShare: (s: SplitResultShare) => boolean, paise: number): void {
  const target = shares.find(hasShare);
  if (!target || paise <= 0) return;
  target.amountPaise += paise;
  target.amount = Number((target.amountPaise / 100).toFixed(2));
  target.remainderPaise = paise;
}

/**
 * Pure mathematical calculation engine for bill splitting.
 * Guarantees exact integer paise precision with remainder absorbed by the payer.
 */
export function calculateSplit(
  total: number,
  mode: SplitMode,
  participants: SplitParticipantInput[],
  payerBorrowerId: string = USER_BORROWER_ID
): SplitCalculationResult {
  const safeTotal = Math.max(0, Number(total) || 0);
  const totalPaise = Math.round(safeTotal * 100);

  if (!participants || participants.length === 0) {
    const emptyPayer: SplitResultShare = {
      borrowerId: payerBorrowerId,
      name: 'You',
      isPayer: true,
      amount: safeTotal,
      amountPaise: totalPaise,
    };
    return {
      total: safeTotal,
      totalPaise,
      mode,
      shares: [emptyPayer],
      payerShare: emptyPayer,
      friendShares: [],
      sum: safeTotal,
      sumPaise: totalPaise,
      discrepancy: 0,
      isValid: false,
      validationMessage: 'Please add at least one participant',
    };
  }

  // Identify payer
  let payerIndex = participants.findIndex(
    (p) => p.isPayer === true || p.borrowerId === payerBorrowerId
  );
  if (payerIndex === -1) {
    payerIndex = 0; // Default first as payer
  }

  const n = participants.length;
  const resultShares: SplitResultShare[] = [];

  switch (mode) {
    case 'equal': {
      // Split totalPaise into n parts.
      // Base integer paise per person:
      const basePaise = Math.floor(totalPaise / n);
      // Remainder goes entirely to payer:
      const remainderPaise = totalPaise - basePaise * n;

      for (let i = 0; i < n; i++) {
        const p = participants[i];
        const isPayer = i === payerIndex;
        const myRemainder = isPayer ? remainderPaise : 0;
        const amountPaise = basePaise + myRemainder;
        const amount = Number((amountPaise / 100).toFixed(2));

        resultShares.push({
          borrowerId: p.borrowerId,
          name: p.name,
          phone: p.phone,
          isPayer,
          amount,
          amountPaise,
          remainderPaise: myRemainder,
        });
      }
      break;
    }

    case 'percentage': {
      const sumPercentages = participants.reduce(
        (acc, p) => acc + (Number(p.percentage) || 0),
        0
      );
      const isPercentSum100 = Math.abs(sumPercentages - 100) < 0.05;

      let friendsPaiseSum = 0;

      // Allocate friend shares first based on percentage
      for (let i = 0; i < n; i++) {
        const p = participants[i];
        const isPayer = i === payerIndex;
        const pct = Number(p.percentage) || 0;

        if (!isPayer) {
          // Rounded down, so friends together never owe more than the bill.
          const friendPaise = isPercentSum100
            ? Math.floor((pct / sumPercentages) * totalPaise + 1e-6)
            : Math.round((pct / 100) * totalPaise);
          friendsPaiseSum += friendPaise;
          resultShares.push({
            borrowerId: p.borrowerId,
            name: p.name,
            phone: p.phone,
            isPayer: false,
            amount: Number((friendPaise / 100).toFixed(2)),
            amountPaise: friendPaise,
            percentage: pct,
          });
        }
      }

      // Payer receives remainder of totalPaise - friendsPaiseSum if percent sum is 100
      const payer = participants[payerIndex];
      const payerPct = Number(payer.percentage) || 0;
      let payerPaise: number;
      let payerRemainder = 0;

      if (isPercentSum100) {
        payerPaise = totalPaise - friendsPaiseSum;
        if (payerPct <= 0) {
          // You're paying nothing, so the odd paisa isn't yours either.
          giveRemainder(resultShares, (s) => (s.percentage ?? 0) > 0, payerPaise);
          payerPaise = 0;
        }
        const expectedPayerPaise = Math.round((payerPct / 100) * totalPaise);
        payerRemainder = payerPaise - expectedPayerPaise;
      } else {
        payerPaise = Math.round((payerPct / 100) * totalPaise);
      }

      const payerShareObj: SplitResultShare = {
        borrowerId: payer.borrowerId,
        name: payer.name,
        phone: payer.phone,
        isPayer: true,
        amount: Number((payerPaise / 100).toFixed(2)),
        amountPaise: payerPaise,
        percentage: payerPct,
        remainderPaise: payerRemainder,
      };

      // Insert payer at original index
      resultShares.splice(payerIndex, 0, payerShareObj);
      break;
    }

    case 'shares': {
      // By shares / ratio weights (e.g. 1 share, 2 shares)
      const totalShares = participants.reduce(
        (acc, p) => acc + Math.max(0, Number(p.shares) || 0),
        0
      );

      const effectiveTotalShares = totalShares > 0 ? totalShares : n;

      let friendsPaiseSum = 0;
      const tempFriendShares: SplitResultShare[] = [];

      for (let i = 0; i < n; i++) {
        const p = participants[i];
        const isPayer = i === payerIndex;
        const s = totalShares > 0 ? Math.max(0, Number(p.shares) || 0) : 1;

        if (!isPayer) {
          const friendPaise = Math.floor((s / effectiveTotalShares) * totalPaise);
          friendsPaiseSum += friendPaise;
          tempFriendShares.push({
            borrowerId: p.borrowerId,
            name: p.name,
            phone: p.phone,
            isPayer: false,
            amount: Number((friendPaise / 100).toFixed(2)),
            amountPaise: friendPaise,
            shares: s,
          });
        }
      }

      const payer = participants[payerIndex];
      const payerWeight = totalShares > 0 ? Math.max(0, Number(payer.shares) || 0) : 1;
      const payerBasePaise = Math.floor((payerWeight / effectiveTotalShares) * totalPaise);
      let remainderPaise = totalPaise - (payerBasePaise + friendsPaiseSum);
      if (payerWeight <= 0) {
        giveRemainder(tempFriendShares, (s) => (s.shares ?? 0) > 0, remainderPaise);
        remainderPaise = 0;
      }
      const payerPaise = payerBasePaise + remainderPaise;

      const payerShareObj: SplitResultShare = {
        borrowerId: payer.borrowerId,
        name: payer.name,
        phone: payer.phone,
        isPayer: true,
        amount: Number((payerPaise / 100).toFixed(2)),
        amountPaise: payerPaise,
        shares: payerWeight,
        remainderPaise,
      };

      let friendIdx = 0;
      for (let i = 0; i < n; i++) {
        if (i === payerIndex) {
          resultShares.push(payerShareObj);
        } else {
          resultShares.push(tempFriendShares[friendIdx++]);
        }
      }
      break;
    }

    case 'custom': {
      let friendsPaiseSum = 0;
      const tempShares: SplitResultShare[] = [];

      for (let i = 0; i < n; i++) {
        const p = participants[i];
        const isPayer = i === payerIndex;
        const val = Number(p.customAmount);
        const hasExplicitAmount = !isNaN(val) && val >= 0;
        const amountPaise = hasExplicitAmount ? Math.round(val * 100) : 0;

        if (!isPayer) {
          friendsPaiseSum += amountPaise;
        }

        tempShares.push({
          borrowerId: p.borrowerId,
          name: p.name,
          phone: p.phone,
          isPayer,
          amount: Number((amountPaise / 100).toFixed(2)),
          amountPaise,
          customAmount: hasExplicitAmount ? val : undefined,
        });
      }

      // If payer has no explicit custom amount, auto-fill remaining
      const payerInput = participants[payerIndex];
      const payerHasExplicit =
        payerInput.customAmount !== undefined &&
        !isNaN(Number(payerInput.customAmount)) &&
        Number(payerInput.customAmount) >= 0;

      if (!payerHasExplicit) {
        const autoPayerPaise = Math.max(0, totalPaise - friendsPaiseSum);
        tempShares[payerIndex] = {
          ...tempShares[payerIndex],
          amountPaise: autoPayerPaise,
          amount: Number((autoPayerPaise / 100).toFixed(2)),
          customAmount: Number((autoPayerPaise / 100).toFixed(2)),
        };
      }

      resultShares.push(...tempShares);
      break;
    }
  }

  // Calculate overall sum and discrepancy
  const sumPaise = resultShares.reduce((acc, s) => acc + s.amountPaise, 0);
  const sum = Number((sumPaise / 100).toFixed(2));
  const discrepancyPaise = totalPaise - sumPaise;
  const discrepancy = Number((discrepancyPaise / 100).toFixed(2));

  const payerShare = resultShares[payerIndex];
  const friendShares = resultShares.filter((_, idx) => idx !== payerIndex);

  let isValid = Math.abs(discrepancyPaise) === 0;
  let validationMessage: string | undefined;

  if (mode === 'percentage') {
    const sumPercentages = participants.reduce(
      (acc, p) => acc + (Number(p.percentage) || 0),
      0
    );
    if (Math.abs(sumPercentages - 100) >= 0.05) {
      isValid = false;
      validationMessage = `Percentages must total 100% (currently ${sumPercentages.toFixed(1)}%)`;
    }
  } else if (mode === 'shares') {
    const totalShares = participants.reduce(
      (acc, p) => acc + Math.max(0, Number(p.shares) || 0),
      0
    );
    if (totalShares <= 0) {
      isValid = false;
      validationMessage = 'At least one participant must have > 0 shares';
    }
  }

  if (discrepancy !== 0) {
    isValid = false;
    if (!validationMessage) {
      validationMessage =
        discrepancy > 0
          ? `${formatINR(discrepancy, { showDecimals: true })} remaining to allocate`
          : `Over-allocated by ${formatINR(Math.abs(discrepancy), { showDecimals: true })}`;
    }
  }

  return {
    total: safeTotal,
    totalPaise,
    mode,
    shares: resultShares,
    payerShare,
    friendShares,
    sum,
    sumPaise,
    discrepancy,
    isValid,
    validationMessage,
  };
}

/**
 * Checks if a split on an expense can be safely undone or edited.
 * Blocks if any payments have been recorded against any of the split's linked lendings.
 */
export async function canUndoSplit(
  expenseId: string,
  db?: SQLiteDBConnection
): Promise<CanUndoSplitResult> {
  const conn = db || (await getDb());

  const groupRes = await conn.query('SELECT id FROM split_groups WHERE expense_id = ?;', [
    expenseId,
  ]);

  if (!groupRes.values || groupRes.values.length === 0) {
    return {
      canUndo: false,
      message: "This expense isn't split",
      paymentsCount: 0,
      totalPaid: 0,
    };
  }

  const groupId = groupRes.values[0].id;

  // Query payments on linked lendings for this split group
  const pmtRes = await conn.query(
    `SELECT 
       ss.lending_id,
       b.name as borrower_name,
       COUNT(p.id) as payment_count,
       COALESCE(SUM(p.amount), 0) as total_paid
     FROM split_shares ss
     JOIN payments p ON ss.lending_id = p.lending_id
     LEFT JOIN borrowers b ON ss.borrower_id = b.id
     WHERE ss.group_id = ? AND ss.lending_id IS NOT NULL
     GROUP BY ss.lending_id;`,
    [groupId]
  );

  let totalPayments = 0;
  let totalPaid = 0;
  const paidBorrowers: string[] = [];

  for (const row of pmtRes.values || []) {
    const count = Number(row.payment_count) || 0;
    const paid = Number(row.total_paid) || 0;
    if (count > 0 && paid > 0) {
      totalPayments += count;
      totalPaid += paid;
      if (row.borrower_name) {
        paidBorrowers.push(row.borrower_name);
      }
    }
  }

  if (totalPayments > 0) {
    const borrowerStr = paidBorrowers.length > 0 ? paidBorrowers.join(', ') : 'a friend';
    return {
      canUndo: false,
      message: `Cannot undo split: ${borrowerStr} already paid something back. Delete ${totalPayments === 1 ? 'that payment' : 'those payments'} in Lend first.`,
      paymentsCount: totalPayments,
      totalPaid,
      paidBorrowers,
    };
  }

  return {
    canUndo: true,
    paymentsCount: 0,
    totalPaid: 0,
    paidBorrowers: [],
  };
}

/**
 * Retrieves full split details for a given expense ID.
 */
export async function getSplitByExpenseId(
  expenseId: string,
  db?: SQLiteDBConnection
): Promise<SplitDetails | null> {
  const conn = db || (await getDb());

  const groupRes = await conn.query(
    'SELECT * FROM split_groups WHERE expense_id = ? ORDER BY created_at DESC LIMIT 1;',
    [expenseId]
  );

  if (!groupRes.values || groupRes.values.length === 0) {
    return null;
  }

  const group: SplitGroup = {
    ...groupRes.values[0],
    total: Number(groupRes.values[0].total),
    created_at: Number(groupRes.values[0].created_at),
  };

  const sharesRes = await conn.query(
    `SELECT 
       ss.id, ss.group_id, ss.borrower_id, ss.share, ss.lending_id, ss.created_at,
       b.name as borrower_name, b.phone as borrower_phone,
       l.status as lending_status, l.amount as lending_amount,
       COUNT(p.id) as payment_count,
       COALESCE(SUM(p.amount), 0) as total_paid
     FROM split_shares ss
     LEFT JOIN borrowers b ON ss.borrower_id = b.id
     LEFT JOIN lendings l ON ss.lending_id = l.id
     LEFT JOIN payments p ON ss.lending_id = p.lending_id
     WHERE ss.group_id = ?
     GROUP BY ss.id
     ORDER BY ss.created_at ASC;`,
    [group.id]
  );

  const shares: SplitShareWithDetails[] = (sharesRes.values || []).map((row: any) => {
    const isPayer = row.borrower_id === USER_BORROWER_ID;
    return {
      id: row.id,
      group_id: row.group_id,
      borrower_id: row.borrower_id,
      share: Number(row.share),
      lending_id: row.lending_id || null,
      created_at: Number(row.created_at),
      borrower_name: isPayer ? 'You' : row.borrower_name || 'Friend',
      borrower_phone: row.borrower_phone || null,
      is_payer: isPayer,
      lending_status: row.lending_status || null,
      lending_amount: row.lending_amount !== null ? Number(row.lending_amount) : null,
      total_paid: Number(row.total_paid || 0),
      payment_count: Number(row.payment_count || 0),
    };
  });

  const payerShare = shares.find((s) => s.is_payer) || shares[0];
  const friendShares = shares.filter((s) => !s.is_payer);

  const undoCheck = await canUndoSplit(expenseId, conn);

  return {
    group,
    shares,
    expense_id: expenseId,
    total: group.total,
    mode: group.mode,
    payerShare,
    friendShares,
    canUndo: undoCheck.canUndo,
    undoReason: undoCheck.message,
    paymentsCount: undoCheck.paymentsCount,
    totalPaid: undoCheck.totalPaid,
  };
}

/**
 * Retrieves split details associated with a lending record ID.
 */
export async function getSplitByLendingId(
  lendingId: string,
  db?: SQLiteDBConnection
): Promise<SplitDetails | null> {
  const conn = db || (await getDb());

  const shareRes = await conn.query(
    'SELECT group_id FROM split_shares WHERE lending_id = ? LIMIT 1;',
    [lendingId]
  );

  if (!shareRes.values || shareRes.values.length === 0) {
    return null;
  }

  const groupId = shareRes.values[0].group_id;
  const groupRes = await conn.query('SELECT expense_id FROM split_groups WHERE id = ?;', [
    groupId,
  ]);

  if (!groupRes.values || groupRes.values.length === 0) {
    return null;
  }

  return await getSplitByExpenseId(groupRes.values[0].expense_id, conn);
}

/**
 * Transactional split execution:
 * 1. Validates exact allocation.
 * 2. If an existing split exists on this expense, safely validates that no payments have been made,
 *    then cleans up old linked lendings and split_shares.
 * 3. Keeps the original expense record with full amount.
 * 4. Inserts split_groups and split_shares records.
 * 5. Automatically creates one lending record per friend (type='lent', status='pending', linked to borrower).
 * 6. Emits dataEvents: 'lendings:changed' and 'expenses:changed'.
 */
export async function executeSplit(
  input: ExecuteSplitInput,
  db?: SQLiteDBConnection
): Promise<{ group: SplitGroup; shares: SplitShare[] }> {
  const executeFn = async (conn: SQLiteDBConnection) => {
    // 1. Verify original expense exists
    const expRes = await conn.query('SELECT * FROM expenses WHERE id = ?;', [input.expenseId]);
    if (!expRes.values || expRes.values.length === 0) {
      throw new Error(`Expense with id ${input.expenseId} not found`);
    }
    const expense = expRes.values[0];
    const expenseNote = expense.note || 'Expense';

    // 2. Validate mathematical split
    const calc = calculateSplit(input.total, input.mode, input.participants);
    if (!calc.isValid) {
      throw new Error(calc.validationMessage || 'Split amounts do not balance with expense total');
    }

    // 3. Handle existing split if editing
    const existing = await getSplitByExpenseId(input.expenseId, conn);
    if (existing) {
      if (!existing.canUndo) {
        throw new Error(
          existing.undoReason ||
            'Cannot modify split: Payments have already been recorded against linked loans.'
        );
      }

      // Safe to replace: delete old linked lendings and shares
      const oldLendingIds = existing.friendShares
        .map((s) => s.lending_id)
        .filter((id): id is string => Boolean(id));

      if (oldLendingIds.length > 0) {
        const placeholders = oldLendingIds.map(() => '?').join(',');
        await conn.run(`DELETE FROM lendings WHERE id IN (${placeholders});`, oldLendingIds);
      }

      await conn.run('DELETE FROM split_shares WHERE group_id = ?;', [existing.group.id]);
      await conn.run('DELETE FROM split_groups WHERE id = ?;', [existing.group.id]);
    }

    const now = Date.now();
    const groupId = generateId('spg');

    // 4. Insert split_group record
    await conn.run(
      `INSERT INTO split_groups (id, expense_id, total, mode, created_at)
       VALUES (?, ?, ?, ?, ?);`,
      [groupId, input.expenseId, calc.total, input.mode, now]
    );

    const splitGroup: SplitGroup = {
      id: groupId,
      expense_id: input.expenseId,
      total: calc.total,
      mode: input.mode,
      created_at: now,
    };

    const createdShares: SplitShare[] = [];

    // 5. Create lendings for friends and record split_shares
    for (const friendShare of calc.friendShares) {
      let lendingId: string | null = null;

      // Only create lending record if friend owes > 0
      if (friendShare.amount > 0) {
        lendingId = generateId('len');
        const lendingNote = input.note || `Split: ${expenseNote}`;

        await conn.run(
          `INSERT INTO lendings (id, borrower_id, amount, type, due_date, status, note, created_at, updated_at)
           VALUES (?, ?, ?, 'lent', NULL, 'pending', ?, ?, ?);`,
          [
            lendingId,
            friendShare.borrowerId,
            friendShare.amount,
            lendingNote,
            now,
            now,
          ]
        );
      }

      const shareId = generateId('sps');
      await conn.run(
        `INSERT INTO split_shares (id, group_id, borrower_id, share, lending_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?);`,
        [shareId, groupId, friendShare.borrowerId, friendShare.amount, lendingId, now]
      );

      createdShares.push({
        id: shareId,
        group_id: groupId,
        borrower_id: friendShare.borrowerId,
        share: friendShare.amount,
        lending_id: lendingId,
        created_at: now,
      });
    }

    // 6. Record payer's share (no lending record)
    const payerShareId = generateId('sps');
    await conn.run(
      `INSERT INTO split_shares (id, group_id, borrower_id, share, lending_id, created_at)
       VALUES (?, ?, ?, ?, NULL, ?);`,
      [payerShareId, groupId, USER_BORROWER_ID, calc.payerShare.amount, now]
    );

    createdShares.push({
      id: payerShareId,
      group_id: groupId,
      borrower_id: USER_BORROWER_ID,
      share: calc.payerShare.amount,
      lending_id: null,
      created_at: now,
    });

    return { group: splitGroup, shares: createdShares };
  };

  const result = db ? await executeFn(db) : await runInTransaction(executeFn);

  // Emit reactive data events strictly AFTER transaction commit
  emitDataChange('lendings:changed', { expenseId: input.expenseId });
  emitDataChange('expenses:changed', { expenseId: input.expenseId });

  return result;
}

/**
 * Safely undoes an expense split:
 * - Checks safe undo guard (blocks if any payments exist on linked loans).
 * - Removes linked lendings, split_shares, and split_groups.
 * - Leaves original expense intact.
 * - Emits reactive data events.
 */
export async function undoSplit(
  expenseId: string,
  db?: SQLiteDBConnection
): Promise<UndoSplitResult> {
  const executeFn = async (conn: SQLiteDBConnection): Promise<UndoSplitResult> => {
    const existing = await getSplitByExpenseId(expenseId, conn);
    if (!existing) {
      throw new Error(`No split record found for expense id ${expenseId}`);
    }

    if (!existing.canUndo) {
      throw new Error(
        existing.undoReason ||
          'Cannot undo split: Payments have already been recorded against linked loans.'
      );
    }

    const lendingIds = existing.friendShares
      .map((s) => s.lending_id)
      .filter((id): id is string => Boolean(id));

    let deletedLendingsCount = 0;
    if (lendingIds.length > 0) {
      const placeholders = lendingIds.map(() => '?').join(',');
      await conn.run(`DELETE FROM lendings WHERE id IN (${placeholders});`, lendingIds);
      deletedLendingsCount = lendingIds.length;
    }

    await conn.run('DELETE FROM split_shares WHERE group_id = ?;', [existing.group.id]);
    await conn.run('DELETE FROM split_groups WHERE id = ?;', [existing.group.id]);

    return {
      success: true,
      deletedGroupId: existing.group.id,
      deletedSharesCount: existing.shares.length,
      deletedLendingsCount,
    };
  };

  const result = db ? await executeFn(db) : await runInTransaction(executeFn);

  emitDataChange('lendings:changed', { expenseId });
  emitDataChange('expenses:changed', { expenseId });

  return result;
}
