/**
 * Swaps an expense's receipt. The new one is saved first, so if that fails
 * (no space, broken photo) the old receipt is still there.
 */

import { deleteReceipt } from '@/core/files';
import { emitDataChange } from '@/core/data';
import { logWarn } from '@/core/logging';
import { receiptsRepo, type Receipt } from '@/db';
import { saveExpenseReceipt } from './receiptHelper';

export interface ReplaceReceiptDeps {
  list: (expenseId: string) => Promise<Receipt[]>;
  save: (expenseId: string, file: Blob | File | string) => Promise<Receipt>;
  deleteFile: (filePath: string) => Promise<unknown>;
  deleteRow: (id: string) => Promise<void>;
}

const defaultDeps: ReplaceReceiptDeps = {
  list: (expenseId) => receiptsRepo.getByExpenseId(expenseId),
  save: (expenseId, file) => saveExpenseReceipt(expenseId, file),
  deleteFile: (filePath) => deleteReceipt(filePath),
  deleteRow: (id) => receiptsRepo.delete(id),
};

export async function replaceExpenseReceipts(
  expenseId: string,
  file: Blob | File | string,
  deps: ReplaceReceiptDeps = defaultDeps
): Promise<Receipt> {
  const old = await deps.list(expenseId);
  const saved = await deps.save(expenseId, file);
  for (const receipt of old) {
    // Row first: a leftover file is harmless, a row pointing at nothing isn't.
    await deps.deleteRow(receipt.id);
    if (receipt.file_path === saved.file_path) continue;
    try {
      await deps.deleteFile(receipt.file_path);
    } catch {
      void logWarn('APP', 'Old receipt file could not be deleted', { where: 'replaceReceipt.replaceExpenseReceipts' });
    }
  }
  if (old.length > 0) emitDataChange('expenses:changed', { expenseId, receiptId: saved.id });
  return saved;
}
