/**
 * SpendSense v2 - SMS Inbox SQLite Repository
 * Type-safe CRUD for the `sms_inbox` table with idempotent insertion
 * and hash + semantic duplicate prevention.
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { getConnection } from '../../db/connection';
import type { SmsInboxItem, SmsLinkedType, SmsStatus } from '../../db/types';
import type { ParsedSmsResult, SmsDirection } from './parser/types';

/**
 * Stored in raw_body for messages read from the phone's inbox. The SMS text itself is
 * never stored; NULL means the row came from the background receiver.
 */
export const SCANNED_MARKER = 'scan';

/** Sender shown for a message the user pasted in. */
export const PASTED_SENDER = 'Pasted message';

const REFERENCE_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;
const PASTED_WINDOW_MS = 24 * 60 * 60 * 1000;

/** An expense already in the app that might be the same payment as an SMS. */
export interface SameAmountExpense {
  id: string;
  date: number;
  note: string | null;
  is_recurring: number;
}

export interface UpdateSmsItemInput {
  amount?: number;
  merchant?: string | null;
  status?: SmsStatus;
  account_last4?: string | null;
  linked_type?: SmsLinkedType | null;
  linked_id?: string | null;
}

export interface DuplicateCheckCandidate {
  id?: string;
  hash: string;
  /** Hash used by 2.13.1 and older for the same message. */
  legacyHash?: string;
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

function merchantsAgree(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = normalizeMerchantForDedup(a);
  const y = normalizeMerchantForDedup(b);
  return !x || !y || x.includes(y) || y.includes(x);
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
   * 1. Exact body_hash / id match, or the hash an older version stored for it.
   * 2. Reference number (sms_id) + amount + direction match within 3 days.
   * 3. Cross-source semantic match (PII-free queue row without raw_body vs Telephony inbox
   *    scan row with raw_body) within a 2-minute window when timestamps differ slightly.
   * 4. A message the user already pasted in.
   */
  async findDuplicate(
    candidate: DuplicateCheckCandidate,
    txDb?: SQLiteDBConnection
  ): Promise<SmsInboxItem | null> {
    const db = await this.getClient(txDb);

    // 1. Exact hash or primary key match
    const hashRes = await db.query(
      'SELECT * FROM sms_inbox WHERE body_hash = ? OR id = ? OR body_hash = ? LIMIT 1;',
      [candidate.hash, candidate.id || candidate.hash, candidate.legacyHash || candidate.hash]
    );
    if (hashRes.values && hashRes.values.length > 0) {
      return hashRes.values[0] as SmsInboxItem;
    }

    // 2. Reference / UTR match
    if (candidate.referenceNumber && candidate.referenceNumber.trim().length >= 6) {
      const refRes = await db.query(
        'SELECT * FROM sms_inbox WHERE sms_id = ? AND ABS(amount - ?) < 0.01 AND direction = ? AND ABS(parsed_at - ?) <= ? LIMIT 1;',
        [
          candidate.referenceNumber.trim(),
          candidate.amount,
          candidate.direction,
          candidate.date,
          REFERENCE_WINDOW_MS,
        ]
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
    const crossMatch = rows.find((row) => merchantsAgree(candidate.merchant, row.merchant));
    if (crossMatch) return crossMatch;

    // 4. Pasted by hand before the real message was read, or the other way round
    const near = await this.findSameAmount(
      candidate.amount,
      candidate.direction,
      candidate.date - PASTED_WINDOW_MS,
      candidate.date + PASTED_WINDOW_MS,
      db
    );
    return (
      near.find(
        (row) =>
          (row.sender === PASTED_SENDER) !== (candidate.sender === PASTED_SENDER) &&
          (row.account_last4 || '') === normLast4 &&
          merchantsAgree(candidate.merchant, row.merchant)
      ) ?? null
    );
  }

  /** Inbox rows for the same amount and direction in a time window. */
  async findSameAmount(
    amount: number,
    direction: SmsDirection,
    from: number,
    to: number,
    txDb?: SQLiteDBConnection
  ): Promise<SmsInboxItem[]> {
    const db = await this.getClient(txDb);
    const res = await db.query(
      `SELECT * FROM sms_inbox WHERE ABS(amount - ?) < 0.01 AND direction = ? AND parsed_at BETWEEN ? AND ?;`,
      [amount, direction, from, to]
    );
    return (res.values || []) as SmsInboxItem[];
  }

  /**
   * Pending payments that look like one already in the app: an expense for the same
   * amount within a day, or another SMS for the same amount within 10 minutes.
   */
  async getPossibleDuplicateIds(): Promise<string[]> {
    const db = await this.getClient();
    const res = await db.query(
      `SELECT s.id AS id FROM sms_inbox s
       WHERE s.status = 'pending' AND s.direction = 'debit' AND (
         EXISTS (
           SELECT 1 FROM expenses e
           WHERE e.date BETWEEN s.parsed_at - 86400000 AND s.parsed_at + 86400000
             AND ABS(e.amount - s.amount) < 0.01
         ) OR EXISTS (
           SELECT 1 FROM sms_inbox o
           WHERE o.rowid < s.rowid AND o.status <> 'rejected' AND o.direction = 'debit'
             AND ABS(o.amount - s.amount) < 0.01
             AND ABS(o.parsed_at - s.parsed_at) <= 600000
             AND (o.sms_id IS NULL OR s.sms_id IS NULL OR o.sms_id = s.sms_id)
         )
       );`
    );
    return ((res.values || []) as Array<{ id: string }>).map((r) => r.id);
  }

  /** Expenses for the same amount in a time window, whoever added them. */
  async findSameAmountExpenses(
    amount: number,
    from: number,
    to: number,
    txDb?: SQLiteDBConnection
  ): Promise<SameAmountExpense[]> {
    const db = await this.getClient(txDb);
    const res = await db.query(
      `SELECT id, date, note, is_recurring FROM expenses WHERE ABS(amount - ?) < 0.01 AND date BETWEEN ? AND ?;`,
      [amount, from, to]
    );
    return (res.values || []) as SameAmountExpense[];
  }

  /**
   * Idempotent insert of a single parsed SMS item.
   * If `body_hash` already exists, insertion is safely ignored.
   * The SMS text is never stored: raw_body only says where the message came from.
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
      parsed.body ? SCANNED_MARKER : null,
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
          legacyHash: item.legacyHash,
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

  /** Messages the app added something for, newest first. */
  async getAdded(limit = 200): Promise<SmsInboxItem[]> {
    const db = await this.getClient();
    const res = await db.query(
      `SELECT * FROM sms_inbox
       WHERE status = 'auto_added' OR (status = 'approved' AND linked_id IS NOT NULL)
       ORDER BY parsed_at DESC LIMIT ?;`,
      [limit]
    );
    return (res.values || []) as SmsInboxItem[];
  }

  /**
   * Updates an item's review status (pending -> approved | rejected | auto_added).
   */
  async updateStatus(id: string, status: SmsStatus, txDb?: SQLiteDBConnection): Promise<void> {
    const db = await this.getClient(txDb);
    await db.run('UPDATE sms_inbox SET status = ? WHERE id = ?;', [status, id]);
  }

  /**
   * Marks the given pending items as rejected in bounded batches so large review queues work safely.
   */
  async rejectPending(ids: string[], txDb?: SQLiteDBConnection): Promise<number> {
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (unique.length === 0) return 0;
    const db = await this.getClient(txDb);
    let updated = 0;
    const chunkSize = 400;
    for (let i = 0; i < unique.length; i += chunkSize) {
      const chunk = unique.slice(i, i + chunkSize);
      const placeholders = chunk.map(() => '?').join(', ');
      const res = await db.run(
        `UPDATE sms_inbox SET status = 'rejected' WHERE status = 'pending' AND id IN (${placeholders});`,
        chunk
      );
      updated += res.changes?.changes ?? 0;
    }
    return updated;
  }

  /**
   * Updates an item's status and linked ledger record atomically.
   */
  async setLink(
    id: string,
    status: SmsStatus,
    linkedType: SmsLinkedType | null,
    linkedId: string | null,
    txDb?: SQLiteDBConnection
  ): Promise<void> {
    const db = await this.getClient(txDb);
    await db.run(
      'UPDATE sms_inbox SET status = ?, linked_type = ?, linked_id = ? WHERE id = ?;',
      [status, linkedType, linkedId, id]
    );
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
    if (updates.linked_type !== undefined) {
      setClauses.push('linked_type = ?');
      params.push(updates.linked_type);
    }
    if (updates.linked_id !== undefined) {
      setClauses.push('linked_id = ?');
      params.push(updates.linked_id);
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
