/**
 * SpendSense v2 - SMS Feature Module
 * Public exports for SMS parsing, queue synchronization, reactive inbox hooks, and review UI components.
 */

// Public Components
export { SmsInboxSheet } from './components/SmsInboxSheet';
export type { SmsInboxSheetProps } from './components/SmsInboxSheet';
export { SmsActivityView } from './components/SmsActivityView';
export type { SmsActivityViewProps } from './components/SmsActivityView';
export { RepaymentSuggestionCard } from './components/RepaymentSuggestionCard';
export { SmsItemCard } from './components/SmsItemCard';
export {
  ignoreSmsEntry,
  moveSmsEntryToExpense,
  moveSmsEntryToLending,
  moveSmsEntryToRepayment,
  resolveLinkedRecord,
  undoSmsEntry,
} from './smsActivityService';
export type { SmsActivityDeps, ResolvedLink, MoveToLendingInput, MoveToExpenseInput } from './smsActivityService';
export { looksLikePersonTransfer } from './repaymentMatch';

// Public Hooks, Repositories & Queue Sync
export { useSmsInbox, SAMPLE_SCAN_MESSAGES } from './useSmsInbox';
export type {
  UseSmsInboxResult,
  RepaymentSuggestion,
  ApproveItemOverrides,
} from './useSmsInbox';
export { smsInboxRepo, SmsInboxRepository } from './smsInboxRepo';
export type { UpdateSmsItemInput, DuplicateCheckCandidate } from './smsInboxRepo';
export {
  capacitorSmsBridge,
  drainPendingSmsQueue,
  importPastedSms,
  scanNativeSmsInbox,
  syncNativeSms,
  normalizeQueuedMetadataItem,
  queuedMetadataToParsedResult,
  sanitizeQueuedMetadataForStorage,
  normalizeCategoryId,
  SMS_LAST_SCAN_SETTING_KEY,
  DEFAULT_SCAN_LOOKBACK_MS,
  INCREMENTAL_SCAN_OVERLAP_MS,
} from './smsQueueSync';
export type {
  SmsReaderPluginNative,
  SmsNativeBridge,
  SmsSyncRepoLike,
  SmsSyncDependencies,
  DrainQueueResult,
  PasteResult,
  ScanInboxResult,
  SyncNativeSmsResult,
} from './smsQueueSync';

// Public Parser Engine
export {
  parseSms,
  parseSmsBatch,
  assembleSmsParts,
  parseSmsParts,
  extractDateFromSms,
  cleanMerchant,
  hashSms,
  identifyBank,
  inferCategory,
} from './parser';
export type {
  RawSmsMessage,
  SmsPduPart,
  QueuedSmsMetadata,
  SmsQueueAckResult,
  ParsedSmsResult,
  SmsDirection,
  BankOrProvider,
  IgnoreReason,
} from './parser';
export { useSmsBackgroundSync } from './useSmsBackgroundSync';
