# SpendSense v2 - Data Layer & Reactive Hooks

The SpendSense v2 Data Layer provides an event-bus driven reactive architecture over atomic SQLite repositories with zero-data-loss guarantees.

## Architecture

1. **SQLite Native Repositories**: Low-level database operations executed via `@capacitor-community/sqlite` with WAL mode and SQL.js in-memory fallback for web environments.
2. **Transaction Runner (`runInTransaction`)**: All write operations (insert, update, delete, bulk actions) run inside atomic SQLite transactions that auto-commit on success and safely rollback on error.
3. **Event Bus (`dataEvents`)**: A typed pub/sub event bus emitting data change notifications (`'expenses:changed'`, `'lendings:changed'`, `'payments:changed'`, `'goals:changed'`, `'settings:changed'`, `'recurring:changed'`, `'accounts:changed'`, `'chat:changed'`).
4. **Reactive Hooks**: Custom React hooks that automatically listen to relevant events, re-fetch state, and provide typed mutation functions wrapped in transactions.

---

## Events

```typescript
export type DataChangeEvent =
  | 'expenses:changed'
  | 'lendings:changed'
  | 'payments:changed'
  | 'goals:changed'
  | 'settings:changed'
  | 'recurring:changed'
  | 'accounts:changed'
  | 'chat:changed';
```

### Event Utilities

- `emitDataChange(event: DataChangeEvent, data?: any): void`
  Dispatches an event to all active hook listeners.
- `subscribeDataChange(event: DataChangeEvent, callback: (payload) => void): () => void`
  Subscribes to an event and returns an unsubscription callback.

---

## Reactive Hooks API

### 1. `useExpenses(filters?: ExpenseFilters)`

Provides reactive access to expense records, filter querying, account balance updates, and monthly aggregates.

```typescript
const {
  expenses,             // ExpenseWithDetails[]
  loading,              // boolean
  error,                // Error | null
  refresh,              // () => Promise<void>
  addExpense,           // (input: CreateExpenseInput) => Promise<Expense>
  updateExpense,        // (input: UpdateExpenseInput) => Promise<Expense>
  deleteExpense,        // (id: string) => Promise<void>
  bulkDeleteExpenses,   // (ids: string[]) => Promise<void>
  getMonthlyStats,      // (year: number, month: number) => Promise<MonthlyStats>
} = useExpenses(filters);
```

### 2. `useLendings(status?: LendingDbStatus | LendingUiStatus)`

Manages peer-to-peer lending and borrowing records, calculating total lent, borrowed, and pending balances.

```typescript
const {
  lendings,             // LendingWithDetails[]
  summary,              // LendingSummary | null
  loading,              // boolean
  error,                // Error | null
  refresh,              // () => Promise<void>
  addLending,           // (input: CreateLendingInput) => Promise<Lending>
  updateLending,        // (input: UpdateLendingInput) => Promise<Lending>
  deleteLending,        // (id: string) => Promise<void>
  markReturned,         // (id: string, note?: string) => Promise<void>
  undoReturned,         // (id: string) => Promise<void>
} = useLendings(status);
```

#### Canonical Lending Status Architecture

SpendSense formalizes an explicit boundary between persistent database storage and user interface presentation:

1. **Canonical Database Enum (`LENDING_DB_STATUS`)**:
   - SQLite table schema constraint: `CHECK(status IN ('pending', 'settled', 'overdue'))`
   - In SQLite, settled loans always store `'settled'`.
   ```typescript
   export const LENDING_DB_STATUS = {
     PENDING: 'pending',
     SETTLED: 'settled',
     OVERDUE: 'overdue',
   } as const;
   export type LendingDbStatus = typeof LENDING_DB_STATUS[keyof typeof LENDING_DB_STATUS];
   ```

2. **Canonical UI Display Status (`LENDING_UI_STATUS`)**:
   - The user-facing UI displays clear progress states: `'pending'`, `'partial'`, `'returned'`, `'overdue'`.
   - The UI filter tab is `'returned'`, and status badges display **"Returned"**, **"Partial"**, **"Pending"**, or **"Overdue"**.
   ```typescript
   export const LENDING_UI_STATUS = {
     PENDING: 'pending',
     PARTIAL: 'partial',
     RETURNED: 'returned',
     OVERDUE: 'overdue',
   } as const;
   export type LendingUiStatus = typeof LENDING_UI_STATUS[keyof typeof LENDING_UI_STATUS];
   ```

3. **Canonical Mapping & Helper Functions**:
   - `getLendingUiStatus(lending)`: Resolves an item's UI status from its database status and repayment progress (`'returned'` if settled or fully paid, `'partial'` if partial payments made, `'overdue'` if marked overdue, `'pending'` otherwise).
   - `formatLendingStatusLabel(uiStatus)`: Maps `'returned'` -> `'Returned'`, `'partial'` -> `'Partial'`, `'pending'` -> `'Pending'`, `'overdue'` -> `'Overdue'`.
   - `isLendingSettled(statusOrLending)`: Type-safe predicate returning `true` for `'settled'` (DB), `'returned'` (UI), or lending records with remaining balance `<= 0`.
   - `mapUiStatusToDbStatus(uiStatus)`: Maps `'returned'` -> `'settled'`, `'partial'|'pending'` -> `'pending'`, `'overdue'` -> `'overdue'`.
   - `mapDbStatusToUiStatus(dbStatus)`: Maps `'settled'` -> `'returned'`, `'pending'` -> `'pending'`, `'overdue'` -> `'overdue'`.


### 3. `usePayments(lendingId?: string)`

Tracks installments for loans. Enforces transaction safety and prevents overpayment beyond the outstanding balance.

```typescript
const {
  payments,             // Payment[]
  loading,              // boolean
  error,                // Error | null
  refresh,              // () => Promise<void>
  addPayment,           // (input: CreatePaymentInput) => Promise<Payment>
  deletePayment,        // (id: string) => Promise<void>
} = usePayments(lendingId);
```

### 4. `useGoals()`

Tracks savings goals, deadlines, current progress, and auto-marks goals as achieved when target amounts are reached.

```typescript
const {
  goals,                // Goal[]
  loading,              // boolean
  error,                // Error | null
  refresh,              // () => Promise<void>
  addGoal,              // (input: CreateGoalInput) => Promise<Goal>
  updateGoal,           // (input: UpdateGoalInput) => Promise<Goal>
  deleteGoal,           // (id: string) => Promise<void>
  addFunds,             // (id: string, amount: number) => Promise<Goal>
} = useGoals();
```

### 5. `useSettings()`

Accesses and mutates application preferences, theme tokens, and performs zero-data-loss database resets.

```typescript
const {
  settings,             // Record<string, string>
  loading,              // boolean
  error,                // Error | null
  refresh,              // () => Promise<void>
  getSetting,           // (key: string, defaultValue?: string) => string | undefined
  setSetting,           // (key: string, value: string) => Promise<void>
  clearAllData,         // () => Promise<void>
} = useSettings();
```

### 6. `useRecurring()`

Manages scheduled recurring expenses (subscriptions, rent, bills) and processes due items.

```typescript
const {
  recurring,            // RecurringTransaction[]
  loading,              // boolean
  error,                // Error | null
  refresh,              // () => Promise<void>
  addRecurring,         // (input: CreateRecurringInput) => Promise<RecurringTransaction>
  updateRecurring,      // (input: UpdateRecurringInput) => Promise<RecurringTransaction>
  deleteRecurring,      // (id: string) => Promise<void>
  toggleActive,         // (id: string, isActive?: boolean) => Promise<RecurringTransaction>
  processDueRecurring,  // () => Promise<{ processedCount: number; createdExpenses: Expense[] }>
} = useRecurring();
```

### 7. `useAccounts()`

Manages wallets, bank accounts, and balances.

```typescript
const {
  accounts,             // Account[]
  defaultAccount,       // Account | null
  loading,              // boolean
  error,                // Error | null
  refresh,              // () => Promise<void>
  addAccount,           // (input: CreateAccountInput) => Promise<Account>
  updateAccount,        // (input: UpdateAccountInput) => Promise<Account>
  deleteAccount,        // (id: string) => Promise<void>
  setDefaultAccount,    // (id: string) => Promise<void>
} = useAccounts();
```

### 8. `useChat(limit?: number)`

Stores and loads AI financial advisor chat history in SQLite.

```typescript
const {
  messages,             // ChatMessage[]
  loading,              // boolean
  error,                // Error | null
  refresh,              // () => Promise<void>
  addMessage,           // (role: ChatRole, content: string, metadata?: string) => Promise<ChatMessage>
  clearChat,            // () => Promise<void>
} = useChat(limit);
```
