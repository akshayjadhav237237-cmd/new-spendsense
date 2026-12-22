# SpendSense v2.2.9 — Native Android SQLite Transaction Path Audit

> **Historical record** from v2.2.9, before the app was renamed to Sovane.

**Plugin Audited:** `@capacitor-community/sqlite` **`7.0.3`** (`android/src/main/java/...`, `src/web.ts`, `src/definitions.ts`)  
**Connection Runner:** `src/db/connection.ts` (`runInTransaction`, `executeTransactionInternal`, `getManagedDbProxy`)  
**Decision:** **v2.2.9 (`versionCode 14`) required & released.** Audit found: (1) `connection.ts` v2.2.8 did not verify `isTransactionActive()` + re-read written rows on `"No transaction active"` commit errors to distinguish an already-committed early close from an aborted/rolled-back transaction, and (2) `accountsEngine.ts` `saveTransfers()` swallowed SQLite write errors inside `executeTransfer` / `reverseTransfer` and mutated `inMemoryTransfers` pre-commit, risking partial balance updates on mid-transaction failure.

---

## 1. Quoted Plugin Semantics (`@capacitor-community/sqlite` v7.0.3)

### Normal vs. Error Conditions
1. **`beginTransaction` (`Database.java:157-173`, `CapacitorSQLite.java:460-482`, `CapacitorSQLitePlugin.java:380-401`)**
   - `Database.java:148-150`: `public boolean isAvailTrans() { return _db.inTransaction(); }`
   - `Database.java:160-168`: If `isAvailTrans()` is already `true`, throws `new Exception("Already in transaction")`, wrapped to `"Failed in beginTransactionAlready in transaction"`, and `CapacitorSQLitePlugin.java:395` rejects with `"BeginTransaction: Failed in beginTransactionAlready in transaction"`. If `!_db.isOpen()`, throws `"Database not opened"` (`Database.java:171`).
2. **`commitTransaction` (`Database.java:180-198`, `CapacitorSQLite.java:491-513`, `CapacitorSQLitePlugin.java:410-431`)**
   - `Database.java:183-194`:
     ```java
     if (!isAvailTrans()) {
         throw new Exception("No transaction active");
     }
     _db.setTransactionSuccessful();
     return 0;
     ...
     } catch (Exception e) {
         String msg = "Failed in commitTransaction" + e.getMessage();
         Log.v(TAG, msg);
         throw new Exception(msg);
     } finally {
         _db.endTransaction();
     }
     ```
   - **Native behavior when already committed or never began (`!isAvailTrans()`):** Throws `Exception("No transaction active")`, wrapped to `"CommitTransaction: Failed in commitTransactionNo transaction active"` (and `finally` still calls `_db.endTransaction()`, keeping `_db.inTransaction() == false` or throwing `IllegalStateException` if Android rejects `endTransaction()` outside a tx). On Web (`jeep-sqlite.cjs.entry.js:3827-3839`), runs `db.exec('COMMIT TRANSACTION')` -> `"CommitTransaction: CommitTransaction: cannot commit - no transaction is active"`.
3. **`rollbackTransaction` (`Database.java:205-220`, `CapacitorSQLitePlugin.java:440-461`)**
   - `Database.java:208-211`: `if (isAvailTrans()) { _db.endTransaction(); } return 0;` — **no-op returning `0`** (never throws) when `!isAvailTrans()` (unlike `jeep-sqlite`, which executes `ROLLBACK TRANSACTION` directly and throws if closed).
4. **`isTransactionActive` (`Database.java:148-150`, `CapacitorSQLite.java:553-565`, `CapacitorSQLitePlugin.java:470-487`)**
   - Returns `{ result: _db.inTransaction() }`.
5. **`execute` / `executeSet` / `run` (`Database.java:404-436, 445-488, 615-639`; `CapacitorSQLitePlugin.java:946, 1007, 1056`)**
   - All three default `transaction` to `true`. When `transaction == true`:
     - `execute` (`411, 424, 434`), `executeSet` (`453, 473, 486`), and `runSQL` (`622, 625, 637`) call `beginTransaction()`, execute statements, call `commitTransaction()`, and in `finally` run `if (_db != null && transaction && _db.inTransaction()) rollbackTransaction();`.
     - **Critical rule:** Calling `execute` / `executeSet` / `run` with `transaction=true` inside an already-open transaction causes `beginTransaction()` to throw `"Already in transaction"` and the `finally` block to call `rollbackTransaction()`, rolling back the outer transaction. App `txDb` prevents this on native and web by overriding `run`, `execute`, and `executeSet` to default `transaction ?? false`.
   - `src/web.ts:184-275`: All JS-to-web calls delegate directly to `jeepSqliteElement.*` and rethrow caught errors as `new Error(String(err))`. `src/definitions.ts:2087-2201` (`SQLiteDBConnection` wrapper) defaults `transaction = true` on `execute`, `run`, and `executeSet` before calling `this.sqlite.*`.

---

## 2. `runInTransaction` Native Path Table (`src/db/connection.ts`)

| Case | Branch Taken in `connection.ts` | Result on Native Android | Normal Native Write Can Hit? |
| :--- | :--- | :--- | :--- |
| **Normal commit** | `isTxActive === false` -> `db.beginTransaction()` -> `fn(txDb)` -> `activeBeforeCommit === true` -> `db.commitTransaction()` -> `saveStoreIfWeb()` (native no-op) | SQLite `_db.setTransactionSuccessful()` + `_db.endTransaction()`; `inTransaction() === false`; rows durable | Yes (every normal write) |
| **`executeFn` throws** | `fn(txDb)` throws -> `catch (error)` -> `isTransactionActive()` (`true`) -> `db.rollbackTransaction()` (`_db.endTransaction()`) -> `throw error` | Full rollback; `txActive === false`; error surfaced loudly | Only on SQL/constraint/logic error |
| **Commit throws `"No transaction active"` (data committed)** | `!activeBeforeCommit` OR `catch (commitErr)` matching `isNoActiveTransactionError` -> `verifyTxCommittedInDb(db, txWriteProbes, verifyCommitted)` checks `isTransactionActive() === false` and re-reads written rows/value -> `verified === true` -> returns `result` | Treated as committed only when `isTransactionActive() === false` AND written row/value verified present | No (all app writes pass `transaction=false`; defensive guard) |
| **Commit throws `"No transaction active"` (data missing/aborted)** | Same as above, except re-read finds missing row (`verified === false`) -> skips recovery -> attempts rollback if active -> `throw commitErr` | Rethrows loudly; never silently masks missing/partial writes | No (defensive guard) |
| **Real commit error (`SQLITE_FULL`, `SQLITE_BUSY`)** | `catch (commitErr)` -> `isNoActiveTransactionError === false` -> checks `isTransactionActive()`, calls `rollbackTransaction()` if active -> `throw commitErr` | Rolls back if still open; `txActive === false`; error rethrown; subsequent write succeeds | Only on storage/OS fault |
| **Nested `runInTransaction(..., txDb)`** | `(existingTxDb as any).__inSpendSenseTx === true` -> bypasses `enqueueDbOperation` & returns `await fn(existingTxDb)` inside outer tx | Shares outer `_db` transaction; single `begin`/`commit`; no `"Already in transaction"` | Yes (safe) |
| **Concurrent `runInTransaction` / `getDb()` writes** | Both route through `enqueueDbOperation` (`txMutexChain` FIFO promise queue) | Strict serial execution (`maxConcurrentTx === 1`); zero `"Already in transaction"` collisions | Yes (safe) |

---

## 3. JVM Plugin Unit Test Feasibility (Step 4)

Skipped adding a JVM unit test against `@capacitor-community/sqlite`'s `Database.java`:
- `Database.java` lives inside the third-party `:capacitor-community-sqlite` module (outside `:app`) and invokes `System.loadLibrary("sqlcipher")` directly in its constructor (`Database.java:103, 118`) along with `android.content.Context.getDatabasePath()` (`94`), `android.util.Log.v()` (`110`), `androidx.sqlite.db.SupportSQLiteDatabase` (`57`), and SQLCipher native `.so` bindings. None of `libsqlcipher.so`, Android framework classes, or Robolectric exist on desktop JVM without adding heavy test dependencies. Native semantics were therefore tested via `src/db/__tests__/nativeTxAudit.test.ts` injecting directly through `@capacitor/core`'s `Capacitor.nativePromise` bridge backed by real `sql.js`.

---

## 4. Verification Summary

- **`src/db/__tests__/nativeTxAudit.test.ts`**: **6/6 checks passed** (`Capacitor.isNativePlatform() === true`, 200 consecutive writes across expense/lending/payment/split/transfer, `executeFn` rollback, `"No transaction active"` verified-present vs missing-rethrow, `SQLITE_FULL` recovery, nested/concurrent serialization, and native account transfers + mid-transaction settings write rollback).
- **`src/db/__tests__/transactionLifecycle.test.ts`**: **4/4 checks passed** (including Web mode transfer/reversal/invalid-account/mid-tx failure rollback).
- Registered in `scripts/run-all-unit.ts` (included in `npm run test:unit` and `npm test`, **25/25 unit suites**).
