/**
 * SpendSense v2 - SMS Inbox SQLite Repository
 * Type-safe CRUD for the `sms_inbox` table with idempotent insertion
 * and hash + semantic duplicate prevention.
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { getConnection } from '../../db/connection';
import type { SmsInboxItem, SmsStatus } from '../../db/types';
import type { ParsedSmsResult, SmsDirection } from './parser/types';

export interface UpdateSmsItemInput {
  amount?: number;
  merchant?: string | null;
  status?: SmsStatus;
  account_last4?: string | null;
}

export interface DuplicateCheckCandidate {
  id?: string;
  hash: string;
  sender: string;
  amount: number;
  direction: SmsDirection;
  accountLast4: string | null;
  merchant: string | null;
  date: number;
  referenceNumber?: string | null;
  hasRawBody: boolean;
}

function normalizeMerchantForDedup(value: string | null | undefined): string {
  return (value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

export class SmsInboxRepository {
  private async getClient(txDb?: SQLiteDBConnection): Promise<SQLiteDBConnection> {
    return txDb || (await getConnection());
  }

  /**
   * Retrieves all SMS items, optionally filtered by status (defaults to pending).
   */
  async getAll(status?: SmsStatus, txDb?: SQLiteDBConnection): Promise<SmsInboxItem[]> {
    const db = await this.getClient(txDb);
    let query = 'SELECT * FROM sms_inbox';
    const params: any[] = [];

    if (status) {
      query += ' WHERE status = ?';
      params.push(status);
    }
    query += ' ORDER BY parsed_at DESC;';

    const res = await db.query(query, params);
    return (res.values || []) as SmsInboxItem[];
  }

  /**
   * Retrieves all pending SMS inbox items.
   */
  async getPending(txDb?: SQLiteDBConnection): Promise<SmsInboxItem[]> {
    return this.getAll('pending', txDb);
  }

  /**
   * Retrieves an item by its ID.
   */
  async getById(id: string, txDb?: SQLiteDBConnection): Promise<SmsInboxItem | null> {
    const db = await this.getClient(txDb);
    const res = await db.query('SELECT * FROM sms_inbox WHERE id = ? LIMIT 1;', [id]);
    return (res.values?.[0] as SmsInboxItem) || null;
  }

  /**
   * Retrieves an item by its body hash.
   */
  async getByHash(bodyHash: string, txDb?: SQLiteDBConnection): Promise<SmsInboxItem | null> {
    const db = await this.getClient(txDb);
    const res = await db.query('SELECT * FROM sms_inbox WHERE body_hash = ? LIMIT 1;', [bodyHash]);
    return (res.values?.[0] as SmsInboxItem) || null;
  }

  /**
   * Checks whether an incoming parsed SMS or queued metadata item already exists in `sms_inbox`.
   * Checks:
   * 1. Exact body_hash / id match.
   * 2. Reference number (sms_id) + amount + direction match when sms_id is present.
   * 3. Cross-source semantic match (PII-free queue row without raw_body vs Telephony inbox
   *    scan row with raw_body) within a 2-minute window when timestamps differ slightly.
   */
  async findDuplicate(
    candidate: DuplicateCheckCandidate,
    txDb?: SQLiteDBConnection
  ): Promise<SmsInboxItem | null> {
    const db = await this.getClient(txDb);

    // 1. Exact hash or primary key match
    const hashRes = await db.query(
      'SELECT * FROM sms_inbox WHERE body_hash = ? OR id = ? LIMIT 1;',
      [candidate.hash, candidate.id || candidate.hash]
    );
    if (hashRes.values && hashRes.values.length > 0) {
      return hashRes.values[0] as SmsInboxItem;
    }

    // 2. Reference / UTR match
    if (candidate.referenceNumber && candidate.referenceNumber.trim().length >= 6) {
      const refRes = await db.query(
        'SELECT * FROM sms_inbox WHERE sms_id = ? AND ABS(amount - ?) < 0.01 AND direction = ? LIMIT 1;',
        [candidate.referenceNumber.trim(), candidate.amount, candidate.direction]
      );
      if (refRes.values && refRes.values.length > 0) {
        return refRes.values[0] as SmsInboxItem;
      }
    }

    // 3. Cross-source semantic dedup (queue row with raw_body IS NULL vs inbox scan with raw_body IS NOT NULL)
    const normSender = (candidate.sender || '').trim().toLowerCase();
    const normLast4 = candidate.accountLast4 || '';
    const crossSourceSql = candidate.hasRawBody
      ? `SELECT * FROM sms_inbox
         WHERE raw_body IS NULL
           AND LOWER(TRIM(sender)) = ?
           AND ABS(amount - ?) < 0.01
           AND direction = ?
           AND COALESCE(account_last4, '') = ?
           AND ABS(parsed_at - ?) <= 120000;`
      : `SELECT * FROM sms_inbox
         WHERE raw_body IS NOT NULL
           AND LOWER(TRIM(sender)) = ?
           AND ABS(amount - ?) < 0.01
           AND direction = ?
           AND COALESCE(account_last4, '') = ?
           AND ABS(parsed_at - ?) <= 120000;`;

    const crossRes = await db.query(crossSourceSql, [
      normSender,
      candidate.amount,
      candidate.direction,
      normLast4,
      candidate.date,
    ]);

    const rows = (crossRes.values || []) as SmsInboxItem[];
    if (rows.length === 0) return null;

    const candMerchant = normalizeMerchantForDedup(candidate.merchant);
    for (const row of rows) {
      if (candidate.referenceNumber && row.sms_id && candidate.referenceNumber !== row.sms_id) continue;
      const rowMerchant = normalizeMerchantForDedup(row.merchant);
      if (!candMerchant || !rowMerchant) {
        return row;
      }
      if (
        candMerchant === rowMerchant ||
        candMerchant.includes(rowMerchant) ||
        rowMerchant.includes(candMerchant)
      ) {
        return row;
      }
    }

    return null;
  }

  /**
   * Idempotent insert of a single parsed SMS item.
   * If `body_hash` already exists, insertion is safely ignored.
   * For PII-free queued items where `parsed.body` is empty, stores `raw_body = null`.
   */
  async insert(
    parsed: ParsedSmsResult,
    status: SmsStatus = 'pending',
    txDb?: SQLiteDBConnection
  ): Promise<boolean> {
    const db = await this.getClient(txDb);
    const sql = `
      INSERT OR IGNORE INTO sms_inbox (
        id, sms_id, sender, body_hash, amount, merchant, direction, parsed_at, status, raw_body, account_last4
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
    `;

    const res = await db.run(sql, [
      parsed.id,
      parsed.referenceNumber || null,
      parsed.sender,
      parsed.hash,
      parsed.amount,
      parsed.merchant,
      parsed.direction,
      parsed.date,
      status,
      parsed.body ? '' : null, // inbox scan vs native queue, without persisting SMS text
      parsed.accountLast4 || null,
    ]);

    return (res.changes?.changes ?? 0) > 0;
  }

  /**
   * Batch insert parsed SMS results idempotently.
   * Returns count of newly inserted rows.
   */
  async insertBatch(
    items: ParsedSmsResult[],
    status: SmsStatus = 'pending',
    txDb?: SQLiteDBConnection
  ): Promise<number> {
    const db = await this.getClient(txDb);
    let inserted = 0;

    for (const item of items) {
      if (item.isIgnored) continue;
      const existing = await this.findDuplicate(
        {
          id: item.id,
          hash: item.hash,
          sender: item.sender,
          amount: item.amount,
          direction: item.direction,
          accountLast4: item.accountLast4,
          merchant: item.merchant,
          date: item.date,
          referenceNumber: item.referenceNumber,
          hasRawBody: Boolean(item.body),
        },
        db
      );
      if (existing) continue;

      const wasInserted = await this.insert(item, status, db);
      if (wasInserted) inserted++;
    }

    return inserted;
  }

  /**
   * Updates an item's review status (pending -> approved | rejected | auto_added).
   */
  async claimPending(id: string, direction: SmsDirection, txDb: SQLiteDBConnection): Promise<boolean> {
    const result = await txDb.run(
      "UPDATE sms_inbox SET status = 'approved' WHERE id = ? AND status = 'pending' AND direction = ?;",
      [id, direction]
    );
    return (result.changes?.changes ?? 0) === 1;
  }

  async updateStatus(id: string, status: SmsStatus, txDb?: SQLiteDBConnection): Promise<void> {
    const db = await this.getClient(txDb);
    await db.run('UPDATE sms_inbox SET status = ? WHERE id = ? AND status = \'pending\';', [status, id]);
  }

  /**
   * Updates fields of an item during review/edit.
   */
  async updateItem(id: string, updates: UpdateSmsItemInput, txDb?: SQLiteDBConnection): Promise<void> {
    const db = await this.getClient(txDb);
    const setClauses: string[] = [];
    const params: any[] = [];

    if (updates.amount !== undefined) {
      setClauses.push('amount = ?');
      params.push(updates.amount);
    }
    if (updates.merchant !== undefined) {
      setClauses.push('merchant = ?');
      params.push(updates.merchant);
    }
    if (updates.status !== undefined) {
      setClauses.push('status = ?');
      params.push(updates.status);
    }
    if (updates.account_last4 !== undefined) {
      setClauses.push('account_last4 = ?');
      params.push(updates.account_last4);
    }

    if (setClauses.length === 0) return;

    params.push(id);
    const sql = `UPDATE sms_inbox SET ${setClauses.join(', ')} WHERE id = ?;`;
    await db.run(sql, params);
  }

  /**
   * Deletes an SMS record.
   */
  async delete(id: string, txDb?: SQLiteDBConnection): Promise<void> {
    const db = await this.getClient(txDb);
    await db.run('DELETE FROM sms_inbox WHERE id = ?;', [id]);
  }

  /**
   * Clears reviewed/rejected items to keep storage lean.
   */
  async clearProcessed(txDb?: SQLiteDBConnection): Promise<void> {
    const db = await this.getClient(txDb);
    await db.run("DELETE FROM sms_inbox WHERE status IN ('approved', 'rejected');");
  }
}

export const smsInboxRepo = new SmsInboxRepository();
