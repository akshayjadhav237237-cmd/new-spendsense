# SpendSense v2 — Quick-Add Queue Contract

## 1. Overview
The Quick-Add Queue allows zero-latency expense logging from outside the main React WebView — specifically from the Android Home Screen AppWidget and the persistent Quick-Add notification with RemoteInput.

Because Android background components (AppWidgetProvider, Notification Receiver) execute independently of the Capacitor WebView process, they communicate with the local database via an atomic, crash-safe SharedPreferences staging queue.

---

## 2. Storage Specifications

- **SharedPreferences Name**: `SpendSensePrefs` (or default preference file)
- **Queue Key**: `"ss_quick_queue"`
- **Data Type**: Stringified JSON Array (`JSONArray`)
- **Item Schema**:
  ```json
  {
    "id": "qa_1700000000000_abc123",
    "amount": 250.0,
    "category_id": "cat_food",
    "note": "Lunch with team",
    "payment_mode": "cash",
    "timestamp": 1700000000000,
    "source": "widget | notification"
  }
  ```

---

## 3. Producer Contract (Android Native / Kotlin)

1. **Atomic Write**:
   - Access `SharedPreferences` in `Context.MODE_PRIVATE`.
   - Read the existing `"ss_quick_queue"` JSON string (defaulting to `"[]"`).
   - Parse into `JSONArray`, append the new item.
   - Commit synchronously or via `.apply()`:
     ```kotlin
     val prefs = context.getSharedPreferences("SpendSensePrefs", Context.MODE_PRIVATE)
     synchronized(LOCK) {
         val currentStr = prefs.getString("ss_quick_queue", "[]") ?: "[]"
         val arr = JSONArray(currentStr)
         arr.put(newItemJson)
         prefs.edit().putString("ss_quick_queue", arr.toString()).commit()
     }
     ```
2. **Notification & Widget Update**:
   - Update widget spend total or post notification acknowledgement without launching the heavy activity unless clicked.

---

## 4. Consumer Contract (React / TypeScript App)

1. **Trigger Points**:
   - App initial launch (`App.tsx` mount).
   - App resume / foreground transition (`appStateChange` with `isActive: true`).
2. **Drain Protocol**:
   - Read queued items via `QuickAddPlugin.drainQueue()`.
   - Inside a **single SQLite transaction**:
     - Check `quick_add_queue_meta` and expense IDs for deduplication (idempotent).
     - Run categorizer on `note` if `category_id` is missing or default.
     - Insert into `expenses` table (`account_id: 'acc_default_cash'`).
     - Log import record in `quick_add_queue_meta`.
   - Clear drained items in native SharedPreferences via `QuickAddPlugin.clearQueue(drainedIds)` only AFTER successful transaction commit.
   - Show a toast: `"N quick-adds imported"`.
   - Refresh active data hooks via `eventBus.emit('expenses:changed')`.

---

## 5. Crash Safety & Deduplication Guarantee

- If the app crashes mid-drain before transaction commits, the SQLite rollback leaves DB intact; items remain in SharedPreferences and are re-attempted on next launch.
- If SQLite commits but crash happens before clearing SharedPreferences, each item's unique `id` and `timestamp` are checked against `expenses.id` / `quick_add_queue_meta`, skipping already imported items.
