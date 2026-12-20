/**
 * SpendSense v2 - Multi-Account Balance Engine
 * 
 * CORE RESPONSIBILITIES:
 * 1. Computes live balance per account:
 *    opening_balance + total_income - total_expenses - total_transfers_out + total_transfers_in
 * 2. Transfers between accounts:
 *    - Atomically records an internal transfer between source and target account
 *    - Creates transfer records maintaining balance integrity
 * 3. Transfer reversal:
 *    - Atomically reverses an internal transfer, restoring exact balance states
 * 4. Account colors and stroke icons support with persistent metadata
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { getDb, runInTransaction } from '../../db/connection';
import { accountsRepo } from '../../db/repositories/accounts';
import { settingsRepo } from '../../db/repositories/settings';
import { emitDataChange } from '../../core/data/dataEvents';
import type {
  Account,
  AccountMetadata,
  AccountWithBalance,
  AccountTransferRecord,
  TransferFundsInput,
  ReverseTransferInput,
  TransactionSummaryInput,
  TransferSummaryInput,
} from './types';
import { ACCOUNT_PALETTE_COLORS, ACCOUNT_TYPE_CONFIG } from './types';
import { logWarn } from '@/core/logging';

export const TRANSFERS_SETTINGS_KEY = 'spendsense_account_transfers_v2';
export const ACCOUNTS_METADATA_KEY = 'spendsense_accounts_metadata_v2';

/**
 * Cleanly rounds currency values to 2 decimal places to eliminate floating point issues.
 */
export function roundCurrency(val: number): number {
  if (isNaN(val) || !isFinite(val)) return 0;
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

/**
 * Calculates live balance for an account using canonical formula:
 * live_balance = opening_balance + total_income - total_expenses - total_transfers_out + total_transfers_in
 */
export function calculateLiveBalance(params: {
  opening_balance?: number;
  total_income?: number;
  total_expenses?: number;
  total_transfers_out?: number;
  total_transfers_in?: number;
}): number {
  const opening = params.opening_balance ?? 0;
  const income = params.total_income ?? 0;
  const expenses = params.total_expenses ?? 0;
  const transfersOut = params.total_transfers_out ?? 0;
  const transfersIn = params.total_transfers_in ?? 0;

  const result = opening + income - expenses - transfersOut + transfersIn;
  return roundCurrency(result);
}

/**
 * Computes live balance breakdowns for a collection of accounts given transactions and transfers.
 * Pure function: suitable for in-memory calculations and unit tests.
 */
export function computeAccountBalances(
  accounts: Account[],
  transactions: TransactionSummaryInput[] = [],
  transfers: (TransferSummaryInput | AccountTransferRecord)[] = [],
  metadataMap: Record<string, AccountMetadata> = {}
): AccountWithBalance[] {
  // Aggregate transactions by account
  const incomeMap: Record<string, number> = {};
  const expenseMap: Record<string, number> = {};

  for (const tx of transactions) {
    const amt = roundCurrency(tx.amount);
    if (tx.type === 'income') {
      incomeMap[tx.accountId] = (incomeMap[tx.accountId] || 0) + amt;
    } else if (tx.type === 'expense') {
      expenseMap[tx.accountId] = (expenseMap[tx.accountId] || 0) + amt;
    }
  }

  // Aggregate non-reversed transfers
  const transfersOutMap: Record<string, number> = {};
  const transfersInMap: Record<string, number> = {};

  for (const tr of transfers) {
    if (tr.status === 'completed') {
      const amt = roundCurrency(tr.amount);
      const fromId = 'fromAccountId' in tr ? tr.fromAccountId : tr.from_account_id;
      const toId = 'toAccountId' in tr ? tr.toAccountId : tr.to_account_id;
      if (fromId) {
        transfersOutMap[fromId] = (transfersOutMap[fromId] || 0) + amt;
      }
      if (toId) {
        transfersInMap[toId] = (transfersInMap[toId] || 0) + amt;
      }
    }
  }

  return accounts.map((acc) => {
    const meta = metadataMap[acc.id];
    const opening = roundCurrency(meta?.opening_balance ?? acc.balance ?? 0);
    const income = roundCurrency(incomeMap[acc.id] || 0);
    const expenses = roundCurrency(expenseMap[acc.id] || 0);
    const transfersOut = roundCurrency(transfersOutMap[acc.id] || 0);
    const transfersIn = roundCurrency(transfersInMap[acc.id] || 0);

    const liveBalance = calculateLiveBalance({
      opening_balance: opening,
      total_income: income,
      total_expenses: expenses,
      total_transfers_out: transfersOut,
      total_transfers_in: transfersIn,
    });

    const visuals = resolveAccountVisuals(acc, meta);

    return {
      ...acc,
      opening_balance: opening,
      total_income: income,
      total_expenses: expenses,
      total_transfers_out: transfersOut,
      total_transfers_in: transfersIn,
      live_balance: liveBalance,
      color: visuals.color,
      icon: visuals.icon,
    };
  });
}

/**
 * Resolves color and stroke icon name for an account based on user metadata or default type configuration.
 */
export function resolveAccountVisuals(
  account: { type?: string; name?: string },
  metadata?: AccountMetadata | null
): { color: string; icon: string } {
  const accountType = (account.type || 'other').toLowerCase();
  const typeConfig = ACCOUNT_TYPE_CONFIG[accountType] || ACCOUNT_TYPE_CONFIG.other;

  const color = metadata?.color || typeConfig.defaultColor || ACCOUNT_PALETTE_COLORS[0].hex;
  const icon = metadata?.icon || typeConfig.defaultIcon || 'CircleDollarSign';

  return { color, icon };
}

/**
 * In-memory fallback transfer store when SQLite connection is not passed or for local testing.
 */
let inMemoryTransfers: AccountTransferRecord[] = [];
let inMemoryMetadata: Record<string, AccountMetadata> = {};

export function _resetInMemoryStore(): void {
  inMemoryTransfers = [];
  inMemoryMetadata = {};
}

export function _setInMemoryTransfers(transfers: AccountTransferRecord[]): void {
  inMemoryTransfers = [...transfers];
}

export function _setInMemoryMetadata(map: Record<string, AccountMetadata>): void {
  inMemoryMetadata = { ...map };
}

/**
 * Generates an internal transfer ID.
 */
export function generateTransferId(): string {
  const timestamp = Date.now().toString(36);
  const randomStr = Math.random().toString(36).substring(2, 8);
  return `tr_${timestamp}_${randomStr}`;
}

/**
 * Fetches all internal transfers.
 */
export async function getAllTransfers(db?: SQLiteDBConnection): Promise<AccountTransferRecord[]> {
  try {
    const raw = await settingsRepo.get(TRANSFERS_SETTINGS_KEY, db);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        inMemoryTransfers = parsed;
        return parsed;
      }
    }
  } catch (err) {
    void logWarn('APP', '[AccountsEngine] Failed to load transfers from settings, using memory:', { where: 'accountsEngine.getAllTransfers' });
  }
  return [...inMemoryTransfers];
}

/**
 * Saves transfer records to settings storage.
 */
export async function saveTransfers(
  transfers: AccountTransferRecord[],
  db?: SQLiteDBConnection
): Promise<void> {
  if (db) {
    // Propagate DB errors inside active transactions so rollback happens cleanly (never partial commit)
    await settingsRepo.set(TRANSFERS_SETTINGS_KEY, JSON.stringify(transfers), db);
    return;
  }

  inMemoryTransfers = [...transfers];
  try {
    await settingsRepo.set(TRANSFERS_SETTINGS_KEY, JSON.stringify(transfers));
  } catch (err) {
    void logWarn('APP', '[AccountsEngine] Failed to save transfers to settings storage:', { where: 'accountsEngine.saveTransfers' });
  }
}

/**
 * Fetches all account metadata mappings.
 */
export async function getAllAccountsMetadata(
  db?: SQLiteDBConnection
): Promise<Record<string, AccountMetadata>> {
  try {
    const raw = await settingsRepo.get(ACCOUNTS_METADATA_KEY, db);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        inMemoryMetadata = parsed;
        return parsed;
      }
    }
  } catch (err) {
    void logWarn('APP', '[AccountsEngine] Failed to load accounts metadata from settings:', { where: 'accountsEngine.getAllAccountsMetadata' });
  }
  return { ...inMemoryMetadata };
}

/**
 * Saves account metadata for a specific account.
 */
export async function setAccountMetadata(
  accountId: string,
  meta: Partial<AccountMetadata>,
  db?: SQLiteDBConnection
): Promise<AccountMetadata> {
  const current = await getAllAccountsMetadata(db);
  const updated: AccountMetadata = {
    color: meta.color || current[accountId]?.color || 'var(--accent)',
    icon: meta.icon || current[accountId]?.icon || 'Bank',
    opening_balance: meta.opening_balance ?? current[accountId]?.opening_balance ?? 0,
    institution_name: meta.institution_name ?? current[accountId]?.institution_name,
    account_number_last4: meta.account_number_last4 ?? current[accountId]?.account_number_last4,
    notes: meta.notes ?? current[accountId]?.notes,
  };

  current[accountId] = updated;
  inMemoryMetadata = { ...current };

  try {
    await settingsRepo.set(ACCOUNTS_METADATA_KEY, JSON.stringify(current), db);
  } catch (err) {
    void logWarn('APP', '[AccountsEngine] Failed to save metadata to settings:', { where: 'accountsEngine.setAccountMetadata' });
  }

  return updated;
}

/**
 * Validates transfer input parameters.
 */
export function validateTransferInput(input: TransferFundsInput): { valid: boolean; error?: string } {
  if (!input.fromAccountId || !input.toAccountId) {
    return { valid: false, error: 'Source and destination accounts are required.' };
  }
  if (input.fromAccountId === input.toAccountId) {
    return { valid: false, error: 'Source and destination accounts cannot be the same.' };
  }
  if (typeof input.amount !== 'number' || isNaN(input.amount) || input.amount <= 0) {
    return { valid: false, error: 'Transfer amount must be greater than zero.' };
  }
  return { valid: true };
}

/**
 * Atomically executes an internal funds transfer between two accounts:
 * - Validates source and destination accounts
 * - Creates an immutable transfer record
 * - Updates SQLite account balances atomically
 * - Persists transfer record to storage
 * - Emits 'accounts:changed' event for reactive UI updates
 */
export async function executeTransfer(
  input: TransferFundsInput,
  providedDb?: SQLiteDBConnection
): Promise<AccountTransferRecord> {
  const validation = validateTransferInput(input);
  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid transfer input');
  }

  const roundedAmount = roundCurrency(input.amount);
  const now = Date.now();
  const transferId = generateTransferId();

  const transferRecord: AccountTransferRecord = {
    id: transferId,
    from_account_id: input.fromAccountId,
    to_account_id: input.toAccountId,
    amount: roundedAmount,
    date: input.date ?? now,
    note: input.note?.trim() || null,
    status: 'completed',
    created_at: now,
    updated_at: now,
  };

  const action = async (conn: SQLiteDBConnection) => {
    // 1. Verify both accounts exist in database
    const fromAcc = await accountsRepo.getById(input.fromAccountId, conn);
    if (!fromAcc) {
      throw new Error(`Source account with id '${input.fromAccountId}' does not exist.`);
    }

    const toAcc = await accountsRepo.getById(input.toAccountId, conn);
    if (!toAcc) {
      throw new Error(`Destination account with id '${input.toAccountId}' does not exist.`);
    }

    // 2. Atomically adjust account balances
    // Source account: balance - amount
    await conn.run(
      'UPDATE accounts SET balance = balance - ?, updated_at = ? WHERE id = ?;',
      [roundedAmount, now, input.fromAccountId]
    );

    // Target account: balance + amount
    await conn.run(
      'UPDATE accounts SET balance = balance + ?, updated_at = ? WHERE id = ?;',
      [roundedAmount, now, input.toAccountId]
    );

    // 3. Load and update transfers history
    const allTransfers = await getAllTransfers(conn);
    const updatedTransfers = [transferRecord, ...allTransfers];
    await saveTransfers(updatedTransfers, conn);

    return { transferRecord, updatedTransfers };
  };

  // If DB connection was provided by caller, run directly on it; otherwise run in atomic transaction
  const { transferRecord: result, updatedTransfers } = providedDb
    ? await action(providedDb)
    : await runInTransaction(action);

  inMemoryTransfers = [...updatedTransfers];

  emitDataChange('accounts:changed', {
    type: 'transfer',
    transfer: result,
  });

  return result;
}

/**
 * Atomically reverses a previously completed transfer:
 * - Restores source account balance (+ amount)
 * - Restores destination account balance (- amount)
 * - Updates transfer record status to 'reversed'
 * - Emits 'accounts:changed' event
 */
export async function reverseTransfer(
  input: ReverseTransferInput,
  providedDb?: SQLiteDBConnection
): Promise<AccountTransferRecord> {
  const { transferId, reason } = input;
  if (!transferId) {
    throw new Error('Transfer ID is required for reversal.');
  }

  const action = async (conn: SQLiteDBConnection) => {
    const allTransfers = await getAllTransfers(conn);
    const existingIndex = allTransfers.findIndex((t) => t.id === transferId);

    if (existingIndex === -1) {
      throw new Error(`Transfer with ID '${transferId}' was not found.`);
    }

    const existing = allTransfers[existingIndex];
    if (existing.status === 'reversed') {
      throw new Error(`Transfer '${transferId}' has already been reversed.`);
    }

    const now = Date.now();
    const roundedAmount = roundCurrency(existing.amount);

    // 1. Verify accounts exist
    const fromAcc = await accountsRepo.getById(existing.from_account_id, conn);
    const toAcc = await accountsRepo.getById(existing.to_account_id, conn);

    if (!fromAcc || !toAcc) {
      throw new Error('Cannot reverse transfer: one or both associated accounts no longer exist.');
    }

    // 2. Revert account balances atomically:
    // Source gets funds back (+ amount)
    await conn.run(
      'UPDATE accounts SET balance = balance + ?, updated_at = ? WHERE id = ?;',
      [roundedAmount, now, existing.from_account_id]
    );

    // Destination gets funds deducted (- amount)
    await conn.run(
      'UPDATE accounts SET balance = balance - ?, updated_at = ? WHERE id = ?;',
      [roundedAmount, now, existing.to_account_id]
    );

    // 3. Mark transfer as reversed
    const updatedRecord: AccountTransferRecord = {
      ...existing,
      status: 'reversed',
      updated_at: now,
      reversed_at: now,
      note: reason ? `${existing.note ? existing.note + ' ' : ''}[Reversed: ${reason}]` : existing.note,
    };

    allTransfers[existingIndex] = updatedRecord;
    await saveTransfers(allTransfers, conn);

    return { updatedRecord, allTransfers };
  };

  const { updatedRecord: result, allTransfers } = providedDb
    ? await action(providedDb)
    : await runInTransaction(action);

  inMemoryTransfers = [...allTransfers];

  emitDataChange('accounts:changed', {
    type: 'transfer_reversed',
    transfer: result,
  });

  return result;
}

/**
 * Loads all accounts with computed live balances and visual metadata from database.
 */
export async function getAccountsWithLiveBalances(
  db?: SQLiteDBConnection
): Promise<AccountWithBalance[]> {
  const conn = db || (await getDb());

  // 1. Fetch raw accounts
  const accounts = await accountsRepo.getAll(conn);

  // 2. Fetch metadata map
  const metadataMap = await getAllAccountsMetadata(conn);

  // 3. Fetch transfers
  const transfers = await getAllTransfers(conn);

  // 4. Fetch expense/income transactions to compute live balance totals
  const res = await conn.query(`
    SELECT e.account_id as accountId, e.amount, c.type as categoryType
    FROM expenses e
    LEFT JOIN categories c ON e.category_id = c.id;
  `);

  const transactions: TransactionSummaryInput[] = (res.values || []).map((row: any) => ({
    accountId: row.accountId,
    type: row.categoryType === 'income' ? 'income' : 'expense',
    amount: row.amount,
  }));

  return computeAccountBalances(accounts, transactions, transfers, metadataMap);
}
