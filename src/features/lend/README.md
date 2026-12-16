# SpendSense v2.2.0 - Lending Feature Module (`src/features/lend`)

The Lending module manages peer-to-peer debt tracking ("Lend & Borrow") with full offline SQLite persistence, partial payments, automated WhatsApp reminders, iOS swipe actions, and confetti celebrations.

---

## Design Reset v2.2.0 Specifications

1. **Liquid Glass & Minimalist Geometry**:
   - Concentric radii: card 24px (`rounded-[24px]`), inner elements 16px (`rounded-[16px]`), controls/buttons 12px (`rounded-[12px]`).
   - 16px screen padding (`px-4`), 52px row height and min 44px touch targets.
   - 1px specular top edge highlight on glass surfaces.

2. **Strict Design Tokens**:
   - Zero hardcoded colors (no hex, no rgba, no raw Tailwind color classes).
   - Only semantic tokens: `var(--text-primary)`, `var(--text-secondary)`, `var(--text-tertiary)`, `var(--border-hairline)`, `var(--bg-glass)`, `var(--accent)`, `var(--accent-subtle)`, `var(--semantic-expense)`, `var(--semantic-success)`, `var(--semantic-warning)`.

3. **Phosphor Icons**:
   - 100% standardized on `@phosphor-icons/react`.
   - Regular weight inactive, Fill weight active.
   - Zero emojis anywhere in the interface.

4. **Typography & Tabular Numerals**:
   - Strict 7-step scale: `.type-large-title` (32px), `.type-title` (22px), `.type-headline` (17px), `.type-body` (16px), `.type-subhead` (15px), `.type-footnote` (13px), `.type-caption` (12px).
   - `.font-tabular` for all financial figures and amounts.

5. **Interactions**:
   - iOS swipe actions with rubber-band spring constraints (revealing Quick Settle / Undo action trays).
   - Horizontal slide-out animation on quick settle before database commit.
   - Spring accordion for payment history.
   - Full checkmark styling (`Full ✓`) with semantic success indicators.

---

## Canonical Status Architecture & Clean Mapping

To maintain strict database integrity while delivering an intuitive user experience, SpendSense enforces a canonical separation between the database storage model and UI presentation:

### 1. Database Storage: `LENDING_DB_STATUS`
- SQLite schema: `CHECK(status IN ('pending', 'settled', 'overdue'))`
- The database **always** stores `'settled'` when a debt is fully cleared.

```typescript
export const LENDING_DB_STATUS = {
  PENDING: 'pending',
  SETTLED: 'settled',
  OVERDUE: 'overdue',
} as const;
export type LendingDbStatus = (typeof LENDING_DB_STATUS)[keyof typeof LENDING_DB_STATUS];
```

### 2. UI Presentation: `LENDING_UI_STATUS`
- The user interface uses friendly terms: `'pending'`, `'partial'`, `'returned'`, and `'overdue'`.
- The filter tab in `LendList` is `'returned'`.
- Status badges render **"Returned"**, **"Partial"**, **"Pending"**, or **"Overdue"**.

```typescript
export const LENDING_UI_STATUS = {
  PENDING: 'pending',
  PARTIAL: 'partial',
  RETURNED: 'returned',
  OVERDUE: 'overdue',
} as const;
export type LendingUiStatus = (typeof LENDING_UI_STATUS)[keyof typeof LENDING_UI_STATUS];
```

### 3. Canonical Helper & Mapping Functions

All exported from `src/features/lend/types.ts`, `src/core/data/status.ts`, and `src/db/types.ts`:

- **`getLendingUiStatus(lending)`**:
  Calculates the current UI display status (`LendingUiStatus`) based on the record's database status and payment progress.
- **`formatLendingStatusLabel(uiStatus)`**:
  Maps `'returned'` -> `'Returned'`, `'partial'` -> `'Partial'`, `'pending'` -> `'Pending'`, `'overdue'` -> `'Overdue'`.
- **`isLendingSettled(statusOrLending)`**:
  Universal predicate that returns `true` if the status is `'settled'` (DB), `'returned'` (UI), or if the lending record's remaining balance is `<= 0`.
- **`mapUiStatusToDbStatus(uiStatus)`**:
  Translates UI status to canonical DB status (`'returned'` -> `'settled'`).
- **`mapDbStatusToUiStatus(dbStatus)`**:
  Translates DB status to UI status (`'settled'` -> `'returned'`).

---

## Components

- **`LendScreen`**: Primary container coordinating the summary banner, tab filters, FAB, sheets, and celebratory confetti.
- **`LendList`**: Filterable list supporting "Pending", "Returned", and "All" tabs with count badges and batch reminders.
- **`LendingCard`**: Individual loan card with deterministic initials avatar, status pill token, stable progress bar, one-tap quick settle, iOS swipe actions, and collapsible payment history.
- **`PaymentSheet`**: Bottom sheet for recording partial or full loan payments.
- **`PaymentHistory`**: Collapsible transaction list of partial payments with atomic deletion and status re-evaluation.
- **`LendingFormSheet`**: Add/Edit bottom sheet for loans.
- **`reminders.ts`**: WhatsApp reminder builder, clipboard fallback, and staggered batch reminder sender.
