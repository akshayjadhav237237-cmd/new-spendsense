# SpendSense v2 — System Architecture & Technical Specifications

> **Version**: 2.0.0  
> **Platform**: Native Android (Capacitor 7 + API 34 Native SQLite) & Web/PWA  
> **Architecture Level**: Production Technical Reference

---

## Table of Contents

1. [Architectural Overview & Principles](#1-architectural-overview--principles)
2. [Layered System Architecture](#2-layered-system-architecture)
3. [Relational Database Schema (Mermaid ERD)](#3-relational-database-schema-mermaid-erd)
4. [Data Layer, Event Bus & Mutation Flow](#4-data-layer-event-bus--mutation-flow)
5. [Quick-Add Native Staging Queue & Drain Protocol](#5-quick-add-native-staging-queue--drain-protocol)
6. [Dynamic Theme Engine & Token Pipeline](#6-dynamic-theme-engine--token-pipeline)
7. [Receipt File Storage & Deduplication Engine](#7-receipt-file-storage--deduplication-engine)
8. [Cross-Boundary Security & Privacy Invariants](#8-cross-boundary-security--privacy-invariants)

---

## 1. Architectural Overview & Principles

SpendSense v2 is engineered as a **local-first, zero-cloud personal financial management system**. The system is designed around five core technical invariants:

1. **Deterministic Data Durability (ACID)**: Financial transactions must never corrupt or vanish. All mutations execute inside atomic transactions backed by SQLite Write-Ahead Logging (`WAL`).
2. **Hard Offline Boundary**: The application manifest explicitly eliminates the `android.permission.INTERNET` permission, guaranteeing that neither core code nor native plugins can physically establish network connections.
3. **Decoupled Presentation & Persistence**: User interface presentation states (such as partial loan repayment badges or dynamic hybrid surface blur) are decoupled from persistent relational schemas.
4. **Token-Only Design Hierarchy**: Zero hardcoded element styles. All visual presentation (colors, shadows, opacities, borders, blurs) derives from CSS variables computed dynamically by the Theme Engine.
5. **Content-Addressable Media Management**: Receipt images are referenced via SHA-256 content hashes, enabling extreme storage efficiency and byte-identical backup restoration.

---

## 2. Layered System Architecture

SpendSense is organized into four distinct operational layers:

```mermaid
flowchart TD
    subgraph UI_Layer["Layer 1: User Interface & Presentation"]
        Views["Feature Views<br/>Home | Expenses | Lend | Summary | Chat"]
        DesignKit["Shared Token UI Kit<br/>BottomSheet, Button, Input, Pill, Charts"]
        ThemeEngine["Theme & Surface Engine<br/>Glass, Minimal, Hybrid, Palettes"]
    end

    subgraph Core_Layer["Layer 2: Core Data Hooks & Reactive Event Bus"]
        Hooks["Reactive Hooks<br/>useExpenses, useLendings, useAccounts, etc."]
        Bus["Data Event Bus (dataEvents.ts)<br/>Typed Pub/Sub ('expenses:changed', etc.)"]
        Formatters["Indian Locale & Formatters<br/>₹ Lakhs/Crores, Date Helpers"]
    end

    subgraph Storage_Layer["Layer 3: Relational Repositories & SQLite Engine"]
        Repos["Typed Repositories<br/>ExpensesRepo, LendingsRepo, PaymentsRepo, etc."]
        TxRunner["Transaction Runner (runInTransaction)<br/>Connection Mutex Lock"]
        SQLiteEngine["SQLite Native Engine (WAL Mode)<br/>@capacitor-community/sqlite / sql.js Fallback"]
    end

    subgraph Native_Layer["Layer 4: Android Platform & Capacitor Plugins"]
        SmsReceiver["SMS Broadcast Receiver & Reader<br/>14 Banks Regex Extractor"]
        OcrPlugin["Offline OCR Scanner<br/>Google ML Kit Latin Model"]
        VoicePlugin["Voice Recognition Bridge<br/>Hindi, Hinglish & English"]
        QuickAddNative["Quick-Add Widget & Notification<br/>Atomic SharedPreferences Queue"]
        FsBridge["Capacitor Filesystem<br/>Directory.Data Private Storage"]
    end

    UI_Layer --> Core_Layer
    Core_Layer --> Storage_Layer
    UI_Layer -.-> Native_Layer
    Core_Layer -.-> Native_Layer
    Native_Layer -.-> Storage_Layer
```

### Layer Breakdown

1. **User Interface Layer**:
   - Built on React 18 with TypeScript and Tailwind CSS.
   - Strictly utilizes CSS variable tokens (`var(--color-surface)`, `var(--color-accent)`, etc.).
   - Utilizes Framer Motion for spring physics and layout animations while honoring `prefers-reduced-motion`.

2. **Core Data Hooks & Event Bus**:
   - Custom React hooks (`useExpenses`, `useLendings`, `useAccounts`, `useSettings`, `useGoals`, etc.) maintain local state.
   - When a repository executes a mutation, the typed event bus (`dataEvents.emit('expenses:changed')`) triggers listeners, causing active hooks to re-query SQLite without full-page re-renders.

3. **Relational Storage Layer**:
   - Managed by `@capacitor-community/sqlite` on Android and an in-memory `sql.js` WebAssembly engine with IndexedDB persistence for browser previews.
   - Connection mutex ensures single-threaded write access to prevent SQLite database locks.
   - Atomic transaction wrapper (`runInTransaction`) provides automatic commit/rollback semantics.

4. **Capacitor Native Plugins**:
   - Custom Kotlin plugins bridge the Android operating system to the WebView.
   - Independent background services (e.g., `SmsReceiver`, `SpendSenseWidgetProvider`, `QuickAddNotificationReceiver`) execute in background processes and stage data for the WebView.

---

## 3. Relational Database Schema (Mermaid ERD)

The SpendSense SQLite database consists of 11 core tables modeling financial records, accounts, loans, receipts, recurring schedules, and offline chat sessions:

```mermaid
erDiagram
    accounts ||--o{ expenses : "funds"
    categories ||--o{ expenses : "classifies"
    expenses ||--o{ receipts : "attaches"
    accounts ||--o{ recurring : "charges"
    categories ||--o{ recurring : "categorizes"
    borrowers ||--o{ lendings : "participates_in"
    lendings ||--o{ payments : "receives_installments"
    
    settings {
        text key PK
        text value
        integer updated_at
    }

    accounts {
        text id PK
        text name
        text type
        real balance
        text currency
        integer is_default
        integer created_at
        integer updated_at
    }

    categories {
        text id PK
        text name
        text icon
        text color
        text type
        integer is_default
        integer sort_order
    }

    expenses {
        text id PK
        text account_id FK
        text category_id FK
        real amount
        text note
        integer date
        text payment_mode
        integer is_recurring
        integer created_at
        integer updated_at
    }

    receipts {
        text id PK
        text expense_id FK
        text file_path
        text mime_type
        integer file_size
        integer created_at
    }

    borrowers {
        text id PK
        text name
        text phone
        text email
        text notes
        integer created_at
        integer updated_at
    }

    lendings {
        text id PK
        text borrower_id FK
        real amount
        text type
        integer due_date
        text status
        text note
        integer created_at
        integer updated_at
    }

    payments {
        text id PK
        text lending_id FK
        real amount
        integer payment_date
        text note
        integer created_at
    }

    recurring {
        text id PK
        text account_id FK
        text category_id FK
        real amount
        text frequency
        integer next_due_date
        integer is_active
        text note
        integer created_at
    }

    goals {
        text id PK
        text name
        real target_amount
        real current_amount
        integer deadline
        text color
        text icon
        text status
        integer created_at
    }

    chat {
        text id PK
        text role
        text content
        text metadata
        integer created_at
    }
```

### Table Definitions & Constraints

- **`settings`**: Key-value pair configuration table (`key` PK, `value` TEXT, `updated_at` INTEGER).
- **`accounts`**: User wallets, bank accounts, and credit cards. Tracks balance and default account flags.
- **`categories`**: 12 default expense classifications with token color mappings and Lucide icon keys.
- **`expenses`**: Primary transaction records with foreign keys to `accounts` and `categories`. Indexed by `date`, `category_id`, and `account_id`.
- **`receipts`**: Metadata pointers linking captured receipt images to parent expenses (`ON DELETE CASCADE`).
- **`borrowers`**: Contact registry for peer-to-peer lending participants.
- **`lendings`**: Debt records with a strict `CHECK(type IN ('lent', 'borrowed'))` and `CHECK(status IN ('pending', 'settled', 'overdue'))`.
- **`payments`**: Partial and full repayment installments linked to `lendings` (`ON DELETE CASCADE`).
- **`recurring`**: Automated frequency templates (`daily`, `weekly`, `monthly`, `yearly`).
- **`goals`**: Savings milestones with target amounts, current saved balances, and target deadlines.
- **`chat`**: On-device AI financial advisor message logs (`user`, `assistant`, `system`).

---

## 4. Data Layer, Event Bus & Mutation Flow

SpendSense eliminates stale state and race conditions through an integrated mutation pipeline:

```mermaid
sequenceDiagram
    autonumber
    actor User as User Action
    participant UI as Component / Hook
    participant Repos as Repository
    participant Mutex as Connection Mutex
    participant SQLite as SQLite Driver (WAL)
    participant Bus as Data Event Bus
    participant Hooks as Subscribed Hooks

    User->>UI: Tap "Save Expense"
    UI->>Repos: createExpense(input)
    Repos->>Mutex: acquireLock()
    Mutex->>SQLite: BEGIN TRANSACTION
    SQLite->>SQLite: INSERT INTO expenses (...)
    SQLite->>SQLite: UPDATE accounts SET balance = balance - amount
    SQLite->>SQLite: COMMIT
    Mutex-->>Repos: releaseLock()
    Repos->>Bus: emitDataChange('expenses:changed')
    Bus-->>Hooks: dispatch event to active listeners
    Hooks->>SQLite: re-query current dataset
    Hooks-->>UI: reactive state update (re-render)
```

### The Canonical Lending Status Boundary

A key architectural pattern in SpendSense is the clean separation of **Database Status** and **UI Display Status**:

| Conceptual State | Database Status (`lendings.status`) | UI Display Status | Visual Badge |
|---|---|---|---|
| No repayments made, within due date | `'pending'` | `'pending'` | Blue / Gray Pill ("Pending") |
| Partial repayment made, balance remaining | `'pending'` | `'partial'` | Amber Pill ("Partial") |
| Fully repaid (sum of payments &ge; amount) | `'settled'` | `'returned'` | Emerald Pill ("Returned") |
| Past due date with remaining balance | `'overdue'` | `'overdue'` | Rose Pill ("Overdue") |

This separation ensures that SQLite queries remain index-accelerated and simple while the UI provides nuanced, human-friendly feedback.

---

## 5. Quick-Add Native Staging Queue & Drain Protocol

To allow zero-latency expense logging from the **Android Home Screen AppWidget** and the **Notification Shade RemoteInput**, SpendSense uses an out-of-process staging architecture.

Because Android background receivers run outside the WebView process, they cannot directly invoke the JavaScript SQLite bridge. Instead, they utilize an atomic `SharedPreferences` staging queue:

```mermaid
sequenceDiagram
    autonumber
    actor OS as Android System (Widget / Notification)
    participant Native as QuickAddPlugin (Kotlin)
    participant Prefs as SharedPreferences ("ss_quick_queue")
    participant Drainer as quickAddDrainer.ts (React)
    participant DB as SQLite Database
    participant Bus as Window Event Bus

    OS->>Native: Expense submitted ("₹250 Lunch")
    Native->>Prefs: Synchronized append to JSON array
    Native-->>OS: Update widget balance & post confirmation
    Note over Drainer,Prefs: App launched or resumed (appStateChange: active)
    Drainer->>Native: QuickAddPlugin.drainQueue()
    Native-->>Drainer: Return queued items [item1, item2, ...]
    Drainer->>DB: BEGIN TRANSACTION
    loop For each item
        Drainer->>DB: Check deduplication (quick_add_queue_meta)
        Drainer->>DB: INSERT INTO expenses (...)
        Drainer->>DB: UPDATE accounts (...)
    end
    Drainer->>DB: COMMIT TRANSACTION
    Drainer->>Native: QuickAddPlugin.clearQueue([ids])
    Drainer->>Bus: window.dispatchEvent('spendsense:expense-added')
    Drainer->>Bus: dataEvents.emit('expenses:changed')
```

### Crash-Safety Guarantee
- If the application crashes mid-drain before SQLite commits, the transaction rolls back cleanly; items remain in `SharedPreferences` and will be re-processed on next launch.
- If SQLite commits but process death occurs before clearing `SharedPreferences`, each item's unique CUID is checked against `expenses.id` and `quick_add_queue_meta`, guaranteeing idempotence and zero duplicate transactions.

---

## 6. Dynamic Theme Engine & Token Pipeline

SpendSense v2 implements a token-only visual hierarchy driven by CSS variables injected directly into `:root`:

```
Theme Matrix: Surface (3) × Palette (7) × Mode (4) = 84 Total Permutations
```

```mermaid
flowchart TD
    Config["ThemeState<br/>{ surface, blend, palette, mode, activePreset }"] --> Engine["engine.ts: computeThemeTokens()"]
    
    subgraph Token_Generators["Token Generation"]
        S_Glass["Glass Surface Tokens<br/>Blur 24px, Translucent Scrim, Specular Inset"]
        S_Flat["Minimal Flat Tokens<br/>Flat 100% Solid, 1px Hairline Border, Zero Blur"]
        S_Hybrid["Hybrid Interpolator<br/>Blend Slider (0–100%)"]
        P_Tokens["Palette Accent Tokens<br/>Accent, Subtle, Foreground, Ring HSL"]
        M_Tokens["Mode Tokens<br/>Light (#ffffff), Dark (#0b0f19), AMOLED (#000000)"]
    end

    Engine --> S_Glass & S_Flat & S_Hybrid & P_Tokens & M_Tokens
    S_Glass & S_Flat & S_Hybrid & P_Tokens & M_Tokens --> Merger["Merged CSS Variable Dictionary"]
    Merger --> Injector["Apply to document.documentElement.style"]
    Injector --> DomAttributes["Set data-surface, data-mode, data-palette"]
```

### Hybrid Surface Component Routing
In **Hybrid Mode**, UI components dynamically determine their rendering surface using the following architectural rule:
- **Glass Surfaces**: Floating navigation bars (`nav`), bottom sheets (`bottomSheet`), alert banners (`banner`), and modal dialogs (`modal`).
- **Minimal Solid Surfaces**: High-density transaction feeds (`list`), ledger cards (`card`), and balance items (`dataItem`).

### Continuous Blend Interpolation
When the user adjusts the Hybrid Blend slider ($B \in [0, 100]$):
$$\text{Backdrop Blur} = \text{round}\left(\frac{B}{100} \times 32\right)\text{px}$$
$$\text{Surface Opacity} = 0.95 - \left(\frac{B}{100} \times 0.45\right)$$
$$\text{Border Highlight Opacity} = \frac{B}{100} \times 0.25$$

### Contrast Guardrails
All token combinations are validated against WCAG AA standards:
- Normal text contrast &ge; 4.5:1 against its background.
- Large text contrast &ge; 3.0:1 against its background.
- In AMOLED mode, backgrounds are clamped to pure `#000000`, with accents adjusted for optimal legibility.

---

## 7. Receipt File Storage & Deduplication Engine

To avoid database bloat and performance degradation, receipt photos are decoupled from SQLite:

```
Physical Storage:
Directory.Data/receipts/<receipt_id>.<ext>
Directory.Data/backups/receipt_pool/<sha256>.<ext>
```

```mermaid
flowchart LR
    A[Captured Receipt Image] --> B[Compute SHA-256 Hash]
    B --> C[Save Image to Directory.Data/receipts/]
    C --> D[Insert Pointer into receipts Table]
    
    subgraph Backup_Engine["Backup Snapshot Engine"]
        D --> E[Read Receipt Binary Data]
        E --> F{Hash in Pool?}
        F -->|No| G[Copy Binary to receipt_pool/hash.ext]
        F -->|Yes| H[Skip Duplicate Binary Copy]
        G & H --> I[Record Reference in manifest.json]
    end
```

### Storage Efficiency
By decoupling receipt binaries into a content-addressable pool:
- Multiple backups of the same receipt store only a lightweight metadata JSON reference (~50 bytes) instead of duplicating image binaries (typically ~300 KB each).
- 5 rolling backup snapshots containing 200 high-resolution images consume **under 60 MB total disk space**, compared to 300+ MB with traditional file copying or 400+ MB with Base64 JSON strings.

---

## 8. Cross-Boundary Security & Privacy Invariants

SpendSense implements strict defense-in-depth security invariants across all native and web boundaries:

1. **Linux Kernel Sandbox**: The Android OS enforces network isolation via UID rules. With `android.permission.INTERNET` removed from the manifest, socket creation is physically prohibited.
2. **Ephemeral SMS Processing**: Raw SMS strings are received in-memory by `SmsReceiver.kt`, processed by regex tokenizers, and discarded. Only structured financial tokens are written to persistent storage.
3. **Private File Scope**: All receipts and SQLite databases reside within `Context.getFilesDir()`. Android prevents unauthorized third-party apps from reading or indexing this directory.
4. **Sanitized WebView Bridge**: The Capacitor native bridge exposes only strictly typed methods. No arbitrary JavaScript execution or raw shell execution interfaces exist.
5. **Irreversible Data Wipe**: The in-app wipe routine permanently executes `DELETE` statements across all SQLite tables and deletes physical receipt directories, leaving zero orphaned traces.
