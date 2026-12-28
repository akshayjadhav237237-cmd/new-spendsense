/**
 * Keeps a split in step with its expense. The friends' shares are loans in Lend,
 * so changing or deleting the expense has to reach them, without ever touching
 * a payment that was already recorded.
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { generateId } from '../utils';
import { lendingsRepo } from './lendings';

const PAYER_ID = 'user';

/** Thrown when a friend has already paid back more than their new share would be. */
export class SplitAlreadyPaidError extends Error {
  constructor(name: string) {
    super(`${name} already paid back more than their new share. Change that payment first.`);
    this.name = 'SplitAlreadyPaidError';
  }
}

export interface ShareToRescale {
  id: string;
  paise: number;
  isPayer: boolean;
}

/**
 * Shares of a new total, in paise, in the same proportions as before. They always
 * add up exactly: the leftover paise goes to the payer, or to the first friend
 * when the payer has no share.
 */
export function rescaleShares(mode: string, newTotalPaise: number, shares: ShareToRescale[]): Map<string, number> {
  const out = new Map<string, number>();
  const oldTotal = shares.reduce((sum, s) => sum + s.paise, 0);
  if (shares.length === 0 || (mode !== 'equal' && oldTotal <= 0)) {
    for (const s of shares) out.set(s.id, s.paise);
    return out;
  }
  let used = 0;
  for (const s of shares) {
    const paise =
      mode === 'equal'
        ? Math.floor(newTotalPaise / shares.length)
        : Number((BigInt(s.paise) * BigInt(newTotalPaise)) / BigInt(oldTotal));
    out.set(s.id, paise);
    used += paise;
  }
  const payer = shares.find((s) => s.isPayer);
  const takesRest =
    payer && (mode === 'equal' || payer.paise > 0) ? payer : shares.find((s) => s.paise > 0) ?? shares[0];
  out.set(takesRest.id, (out.get(takesRest.id) ?? 0) + newTotalPaise - used);
  return out;
}

const toPaise = (n: unknown) => Math.round((Number(n) || 0) * 100);

/** Updates everyone's share, and the friends' loans, after the expense amount changed. */
export async function rescaleSplit(expenseId: string, newAmount: number, conn: SQLiteDBConnection): Promise<void> {
  const groups = await conn.query('SELECT id, mode FROM split_groups WHERE expense_id = ?;', [expenseId]);
  for (const group of groups.values || []) {
    const res = await conn.query(
      `SELECT ss.id, ss.borrower_id, ss.share, ss.lending_id, l.id as loan_id, b.name as borrower_name,
              (SELECT COALESCE(SUM(p.amount), 0) FROM payments p WHERE p.lending_id = ss.lending_id) as paid
       FROM split_shares ss
       LEFT JOIN lendings l ON l.id = ss.lending_id
       LEFT JOIN borrowers b ON b.id = ss.borrower_id
       WHERE ss.group_id = ?
       ORDER BY ss.created_at ASC, ss.id ASC;`,
      [group.id]
    );
    const rows = res.values || [];
    const next = rescaleShares(
      String(group.mode),
      toPaise(newAmount),
      rows.map((r: any) => ({ id: r.id, paise: toPaise(r.share), isPayer: r.borrower_id === PAYER_ID }))
    );

    for (const row of rows) {
      const paise = next.get(row.id) ?? toPaise(row.share);
      const share = paise / 100;
      let lendingId: string | null = row.lending_id || null;

      if (row.loan_id) {
        if (toPaise(row.paid) > paise) throw new SplitAlreadyPaidError(row.borrower_name || 'Your friend');
        if (paise > 0) {
          await lendingsRepo.update({ id: row.loan_id, amount: share }, conn);
        } else {
          await lendingsRepo.delete(row.loan_id, conn);
          lendingId = null;
        }
      } else if (row.borrower_id !== PAYER_ID && !lendingId && toPaise(row.share) === 0 && paise > 0) {
        // The old share was too small to be a loan; now it isn't.
        const loan = await lendingsRepo.create(
          { id: generateId('len'), borrower_id: row.borrower_id, amount: share, type: 'lent', note: 'Split' },
          conn
        );
        lendingId = loan.id;
      }
      await conn.run('UPDATE split_shares SET share = ?, lending_id = ? WHERE id = ?;', [share, lendingId, row.id]);
    }
    await conn.run('UPDATE split_groups SET total = ? WHERE id = ?;', [toPaise(newAmount) / 100, group.id]);
  }
}

/**
 * Removes the split of an expense that is being deleted. Loans nobody has paid
 * anything on go with it; a loan with payments stays in Lend, payments included.
 */
export async function removeSplit(expenseId: string, conn: SQLiteDBConnection): Promise<void> {
  const groups = await conn.query('SELECT id FROM split_groups WHERE expense_id = ?;', [expenseId]);
  for (const group of groups.values || []) {
    const unpaid = await conn.query(
      `SELECT ss.lending_id FROM split_shares ss
       WHERE ss.group_id = ? AND ss.lending_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.lending_id = ss.lending_id);`,
      [group.id]
    );
    for (const row of unpaid.values || []) {
      await lendingsRepo.delete(row.lending_id, conn);
    }
    await conn.run('DELETE FROM split_shares WHERE group_id = ?;', [group.id]);
    await conn.run('DELETE FROM split_groups WHERE id = ?;', [group.id]);
  }
}
