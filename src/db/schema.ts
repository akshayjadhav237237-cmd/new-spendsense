/**
 * SpendSense v2 - Database Schema Definition
 */

export const MIGRATIONS_TABLE = `
CREATE TABLE IF NOT EXISTS _migrations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version INTEGER NOT NULL UNIQUE,
  name TEXT NOT NULL,
  applied_at INTEGER NOT NULL
);
`;

export const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  balance REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT '₹',
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  icon TEXT NOT NULL,
  color TEXT NOT NULL,
  type TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL REFERENCES categories(id),
  amount REAL NOT NULL,
  note TEXT,
  date INTEGER NOT NULL,
  payment_mode TEXT NOT NULL,
  is_recurring INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS receipts (
  id TEXT PRIMARY KEY,
  expense_id TEXT NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  file_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS borrowers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  notes TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS lendings (
  id TEXT PRIMARY KEY,
  borrower_id TEXT NOT NULL REFERENCES borrowers(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('lent', 'borrowed')),
  due_date INTEGER,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'settled', 'overdue')),
  note TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  lending_id TEXT NOT NULL REFERENCES lendings(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  payment_date INTEGER NOT NULL,
  note TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS recurring (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  category_id TEXT NOT NULL REFERENCES categories(id),
  amount REAL NOT NULL,
  frequency TEXT NOT NULL CHECK(frequency IN ('daily', 'weekly', 'monthly', 'yearly')),
  next_due_date INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  note TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS goals (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  target_amount REAL NOT NULL,
  current_amount REAL NOT NULL DEFAULT 0,
  deadline INTEGER,
  color TEXT,
  icon TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'achieved', 'cancelled')),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS chat (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
  content TEXT NOT NULL,
  metadata TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS backups (
  id TEXT PRIMARY KEY,
  file_path TEXT NOT NULL,
  size INTEGER NOT NULL,
  record_count INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(date);
CREATE INDEX IF NOT EXISTS idx_expenses_category_id ON expenses(category_id);
CREATE INDEX IF NOT EXISTS idx_expenses_account_id ON expenses(account_id);
CREATE INDEX IF NOT EXISTS idx_receipts_expense_id ON receipts(expense_id);
CREATE INDEX IF NOT EXISTS idx_lendings_borrower_id ON lendings(borrower_id);
CREATE INDEX IF NOT EXISTS idx_lendings_status ON lendings(status);
CREATE INDEX IF NOT EXISTS idx_payments_lending_id ON payments(lending_id);
CREATE INDEX IF NOT EXISTS idx_recurring_active ON recurring(is_active, next_due_date);
`;

export const SCHEMA_V2 = `
CREATE TABLE IF NOT EXISTS sms_inbox (
  id TEXT PRIMARY KEY,
  sms_id TEXT,
  sender TEXT NOT NULL,
  body_hash TEXT NOT NULL UNIQUE,
  amount REAL NOT NULL,
  merchant TEXT,
  direction TEXT NOT NULL DEFAULT 'debit',
  parsed_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  raw_body TEXT,
  account_last4 TEXT,
  linked_type TEXT,
  linked_id TEXT
);

CREATE TABLE IF NOT EXISTS merchant_map (
  token TEXT PRIMARY KEY,
  category_id TEXT NOT NULL,
  hits INTEGER NOT NULL DEFAULT 1,
  last_used INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS reminder_rules (
  id TEXT PRIMARY KEY,
  lending_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  weekday INTEGER NOT NULL DEFAULT 1,
  time_hhmm TEXT NOT NULL DEFAULT '10:00',
  last_sent_at INTEGER,
  consent_confirmed INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS reminder_log (
  id TEXT PRIMARY KEY,
  lending_id TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  status TEXT NOT NULL,
  message TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS category_budgets (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL,
  period TEXT NOT NULL DEFAULT 'monthly',
  "limit" REAL NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS streak_state (
  id TEXT PRIMARY KEY,
  xp INTEGER NOT NULL DEFAULT 0,
  level INTEGER NOT NULL DEFAULT 1,
  badges_json TEXT NOT NULL DEFAULT '[]',
  last_log_date TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS split_groups (
  id TEXT PRIMARY KEY,
  expense_id TEXT NOT NULL,
  total REAL NOT NULL,
  mode TEXT NOT NULL DEFAULT 'equal',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS split_shares (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  borrower_id TEXT NOT NULL,
  share REAL NOT NULL,
  lending_id TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  merchant TEXT NOT NULL,
  amount REAL NOT NULL,
  interval_days INTEGER NOT NULL DEFAULT 30,
  next_due INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  category_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS quick_add_queue_meta (
  id TEXT PRIMARY KEY,
  imported_at INTEGER NOT NULL,
  item_count INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_sms_inbox_status ON sms_inbox(status);
CREATE INDEX IF NOT EXISTS idx_sms_inbox_parsed_at ON sms_inbox(parsed_at);
CREATE INDEX IF NOT EXISTS idx_sms_inbox_linked ON sms_inbox(linked_type, linked_id);
CREATE INDEX IF NOT EXISTS idx_merchant_map_category ON merchant_map(category_id);
CREATE INDEX IF NOT EXISTS idx_reminder_rules_lending ON reminder_rules(lending_id);
CREATE INDEX IF NOT EXISTS idx_reminder_log_lending ON reminder_log(lending_id);
CREATE INDEX IF NOT EXISTS idx_category_budgets_category ON category_budgets(category_id);
CREATE INDEX IF NOT EXISTS idx_split_groups_expense ON split_groups(expense_id);
CREATE INDEX IF NOT EXISTS idx_split_shares_group ON split_shares(group_id);
CREATE INDEX IF NOT EXISTS idx_split_shares_borrower ON split_shares(borrower_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_status ON subscriptions(status);
`;

/**
 * Tables added after v1 that hold the user's own data. Erase and factory reset clear these
 * (children before parents) on top of the v1 tables they already clear.
 */
export const EXTRA_USER_DATA_TABLES = [
  'split_shares',
  'split_groups',
  'reminder_log',
  'reminder_rules',
  'sms_inbox',
  'subscriptions',
  'category_budgets',
  'merchant_map',
  'streak_state',
  'quick_add_queue_meta',
] as const;

export const PRAGMAS = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
`;
