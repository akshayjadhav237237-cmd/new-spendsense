/**
 * SpendSense v2 - SMS Send Utilities
 *
 * Pure helpers for:
 * - GSM-7 vs UCS-2 (Hindi / ₹ / Unicode) SMS encoding & multipart segment calculation
 * - Dual-SIM card selection and graceful fallback when READ_PHONE_STATE is unavailable
 * - SEND_SMS permission-denied fallback routing (WhatsApp / Clipboard)
 * - Delivery log status normalization
 */

export type SmsEncoding = 'GSM-7' | 'UCS-2';

export interface SmsSegmentAnalysis {
  encoding: SmsEncoding;
  isUnicode: boolean;
  hasRupeeSymbol: boolean;
  segments: number;
  partCount: number;
  unitsUsed: number;
  charCount: number;
  singleSegmentLimit: number;
  multipartSegmentLimit: number;
  remainingInCurrentSegment: number;
  parts: string[];
  nonGsmChars: string[];
}

export interface SimCardInfo {
  subscriptionId: number;
  simSlotIndex: number;
  displayName: string;
  carrierName?: string;
  isDefaultSms?: boolean;
  isEmbedded?: boolean;
}

export interface GetSimCardsResponse {
  sims?: SimCardInfo[];
  defaultSubscriptionId?: number | null;
  canReadSimInfo?: boolean;
  permissionFallback?: boolean;
  reason?: string;
}

export interface NormalizedSimCardsState {
  sims: SimCardInfo[];
  defaultSubscriptionId: number | null;
  canReadSimInfo: boolean;
  permissionFallback: boolean;
  isDualSim: boolean;
  reason: string | null;
}

export type SimFallbackReason =
  | 'none'
  | 'sim_info_unavailable'
  | 'no_sims_found'
  | 'requested_sim_not_found'
  | 'default_sms_sim';

export interface SimSelectionResult {
  subscriptionId: number | null;
  simSlotIndex: number | null;
  selectedSim: SimCardInfo | null;
  usedFallback: boolean;
  fallbackReason: SimFallbackReason;
  label: string;
}

export type FallbackChannel = 'none' | 'whatsapp' | 'clipboard' | 'whatsapp_or_clipboard';

export interface SmsPluginSendResult {
  sent?: boolean;
  success?: boolean;
  permissionDenied?: boolean;
  permanentlyDenied?: boolean;
  fallback?: string;
  error?: string;
  messageId?: string;
  partsSent?: number;
  partCount?: number;
  encoding?: SmsEncoding | string;
  subscriptionId?: number | null;
  simSlotIndex?: number | null;
  simFallbackUsed?: boolean;
  deliveryStatus?: string;
}

export type SmsFallbackReason =
  | 'sent'
  | 'permission_denied'
  | 'permission_permanently_denied'
  | 'send_failed'
  | 'unavailable';

export interface SmsFallbackDecision {
  sent: boolean;
  shouldFallback: boolean;
  reason: SmsFallbackReason;
  recommendedChannel: FallbackChannel;
  autoCopyToClipboard: boolean;
  canOpenWhatsApp: boolean;
  userMessage: string;
}

export interface FallbackDispatchDeps {
  copyText: (text: string) => Promise<boolean>;
  openUrl?: (url: string) => boolean | void;
  buildWhatsAppUrl: (phone: string | undefined | null, text: string) => string;
}

export interface FallbackDispatchOutcome {
  clipboardCopied: boolean;
  whatsappOpened: boolean;
  whatsappUrl: string;
  channelUsed: FallbackChannel;
}

export type NormalizedDeliveryPhase =
  | 'queued'
  | 'sending'
  | 'sent'
  | 'partially_sent'
  | 'delivered'
  | 'partially_delivered'
  | 'failed'
  | 'permission_denied'
  | 'unknown';

export interface RawDeliveryStatusInput {
  status?: string | null;
  action?: 'sent' | 'delivered' | string | null;
  resultCode?: number | null;
  errorCode?: number | null;
  errorReason?: string | null;
  permissionDenied?: boolean;
  totalParts?: number;
  sentPartsOk?: number;
  sentPartsFailed?: number;
  deliveredPartsOk?: number;
  deliveredPartsFailed?: number;
}

export interface NormalizedDeliveryStatus {
  phase: NormalizedDeliveryPhase;
  isTerminal: boolean;
  isSuccess: boolean;
  isFailure: boolean;
  shouldOfferFallback: boolean;
  label: string;
  errorReason: string | null;
  partSummary: string | null;
}

// 3GPP TS 23.038 GSM 7-bit default alphabet (1 septet each)
const GSM7_BASIC_CHARS = new Set<string>([
  '@', '£', '$', '¥', 'è', 'é', 'ù', 'ì', 'ò', 'Ç', '\n', 'Ø', 'ø', '\r', 'Å', 'å',
  'Δ', '_', 'Φ', 'Γ', 'Λ', 'Ω', 'Π', 'Ψ', 'Σ', 'Θ', 'Ξ', 'Æ', 'æ', 'ß', 'É',
  ' ', '!', '"', '#', '¤', '%', '&', "'", '(', ')', '*', '+', ',', '-', '.', '/',
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', ':', ';', '<', '=', '>', '?',
  '¡', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O',
  'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', 'Ä', 'Ö', 'Ñ', 'Ü', '§',
  '¿', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o',
  'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z', 'ä', 'ö', 'ñ', 'ü', 'à',
]);

// GSM 7-bit extension table (2 septets each: ESC + code)
const GSM7_EXTENDED_CHARS = new Set<string>([
  '\f', '^', '{', '}', '\\', '[', '~', ']', '|', '€',
]);

export const GSM7_SINGLE_LIMIT = 160;
export const GSM7_MULTIPART_LIMIT = 153;
export const UCS2_SINGLE_LIMIT = 70;
export const UCS2_MULTIPART_LIMIT = 67;

export function getGsm7SeptetCost(char: string): number {
  if (GSM7_BASIC_CHARS.has(char)) return 1;
  if (GSM7_EXTENDED_CHARS.has(char)) return 2;
  return 0;
}

export function isGsm7Char(char: string): boolean {
  return getGsm7SeptetCost(char) > 0;
}

/**
 * Splits a message into exact GSM-7 or UCS-2 SMS segments, preserving surrogate pairs
 * and avoiding splitting GSM-7 escape sequences across segment boundaries.
 */
export function analyzeSmsSegments(message: string): SmsSegmentAnalysis {
  const safeMessage = message ?? '';
  const hasRupeeSymbol = safeMessage.includes('₹');
  const charCount = safeMessage.length;

  if (charCount === 0) {
    return {
      encoding: 'GSM-7',
      isUnicode: false,
      hasRupeeSymbol: false,
      segments: 0,
      partCount: 0,
      unitsUsed: 0,
      charCount: 0,
      singleSegmentLimit: GSM7_SINGLE_LIMIT,
      multipartSegmentLimit: GSM7_MULTIPART_LIMIT,
      remainingInCurrentSegment: GSM7_SINGLE_LIMIT,
      parts: [],
      nonGsmChars: [],
    };
  }

  let gsmSeptets = 0;
  const nonGsmSet = new Set<string>();

  for (const ch of safeMessage) {
    const cost = getGsm7SeptetCost(ch);
    if (cost === 0) {
      nonGsmSet.add(ch);
    } else {
      gsmSeptets += cost;
    }
  }

  const isUnicode = nonGsmSet.size > 0;

  if (!isUnicode) {
    if (gsmSeptets <= GSM7_SINGLE_LIMIT) {
      return {
        encoding: 'GSM-7',
        isUnicode: false,
        hasRupeeSymbol,
        segments: 1,
        partCount: 1,
        unitsUsed: gsmSeptets,
        charCount,
        singleSegmentLimit: GSM7_SINGLE_LIMIT,
        multipartSegmentLimit: GSM7_MULTIPART_LIMIT,
        remainingInCurrentSegment: GSM7_SINGLE_LIMIT - gsmSeptets,
        parts: [safeMessage],
        nonGsmChars: [],
      };
    }

    const parts = splitGsm7Multipart(safeMessage, GSM7_MULTIPART_LIMIT);
    const lastPartSeptets = countGsm7Septets(parts[parts.length - 1] ?? '');

    return {
      encoding: 'GSM-7',
      isUnicode: false,
      hasRupeeSymbol,
      segments: parts.length,
      partCount: parts.length,
      unitsUsed: gsmSeptets,
      charCount,
      singleSegmentLimit: GSM7_SINGLE_LIMIT,
      multipartSegmentLimit: GSM7_MULTIPART_LIMIT,
      remainingInCurrentSegment: Math.max(0, GSM7_MULTIPART_LIMIT - lastPartSeptets),
      parts,
      nonGsmChars: [],
    };
  }

  // UCS-2 / UTF-16 code units (charCount === safeMessage.length)
  if (charCount <= UCS2_SINGLE_LIMIT) {
    return {
      encoding: 'UCS-2',
      isUnicode: true,
      hasRupeeSymbol,
      segments: 1,
      partCount: 1,
      unitsUsed: charCount,
      charCount,
      singleSegmentLimit: UCS2_SINGLE_LIMIT,
      multipartSegmentLimit: UCS2_MULTIPART_LIMIT,
      remainingInCurrentSegment: UCS2_SINGLE_LIMIT - charCount,
      parts: [safeMessage],
      nonGsmChars: Array.from(nonGsmSet),
    };
  }

  const parts = splitUcs2Multipart(safeMessage, UCS2_MULTIPART_LIMIT);
  const lastPartUnits = parts[parts.length - 1]?.length ?? 0;

  return {
    encoding: 'UCS-2',
    isUnicode: true,
    hasRupeeSymbol,
    segments: parts.length,
    partCount: parts.length,
    unitsUsed: charCount,
    charCount,
    singleSegmentLimit: UCS2_SINGLE_LIMIT,
    multipartSegmentLimit: UCS2_MULTIPART_LIMIT,
    remainingInCurrentSegment: Math.max(0, UCS2_MULTIPART_LIMIT - lastPartUnits),
    parts,
    nonGsmChars: Array.from(nonGsmSet),
  };
}

function countGsm7Septets(text: string): number {
  let total = 0;
  for (const ch of text) {
    total += getGsm7SeptetCost(ch);
  }
  return total;
}

function splitGsm7Multipart(text: string, maxSeptets: number): string[] {
  const parts: string[] = [];
  let current = '';
  let currentSeptets = 0;

  for (const ch of text) {
    const cost = getGsm7SeptetCost(ch);
    if (currentSeptets + cost > maxSeptets && current.length > 0) {
      parts.push(current);
      current = ch;
      currentSeptets = cost;
    } else {
      current += ch;
      currentSeptets += cost;
    }
  }

  if (current.length > 0) {
    parts.push(current);
  }
  return parts;
}

function splitUcs2Multipart(text: string, maxUnits: number): string[] {
  const parts: string[] = [];
  let offset = 0;

  while (offset < text.length) {
    let end = Math.min(offset + maxUnits, text.length);

    // Never split a UTF-16 surrogate pair across SMS parts
    if (end < text.length && end > offset) {
      const lastCode = text.charCodeAt(end - 1);
      if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
        end -= 1;
        if (end === offset) {
          end = Math.min(offset + 2, text.length);
        }
      }
    }

    parts.push(text.slice(offset, end));
    offset = end;
  }

  return parts;
}

export function normalizeSimCardsResponse(raw: unknown): NormalizedSimCardsState {
  if (!raw || typeof raw !== 'object') {
    return {
      sims: [],
      defaultSubscriptionId: null,
      canReadSimInfo: false,
      permissionFallback: true,
      isDualSim: false,
      reason: 'SIM_INFO_UNAVAILABLE',
    };
  }

  const payload = raw as GetSimCardsResponse;
  const canReadSimInfo = payload.canReadSimInfo !== false && !payload.permissionFallback;
  const permissionFallback = Boolean(payload.permissionFallback) || !canReadSimInfo;

  const rawSims = Array.isArray(payload.sims) ? payload.sims : [];
  const sims: SimCardInfo[] = rawSims
    .filter((item): item is SimCardInfo => {
      return (
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.subscriptionId === 'number' &&
        Number.isFinite(item.subscriptionId) &&
        item.subscriptionId >= 0
      );
    })
    .map((item, idx) => ({
      subscriptionId: item.subscriptionId,
      simSlotIndex:
        typeof item.simSlotIndex === 'number' && Number.isFinite(item.simSlotIndex)
          ? item.simSlotIndex
          : idx,
      displayName:
        typeof item.displayName === 'string' && item.displayName.trim().length > 0
          ? item.displayName.trim()
          : `SIM ${(typeof item.simSlotIndex === 'number' ? item.simSlotIndex : idx) + 1}`,
      carrierName: typeof item.carrierName === 'string' ? item.carrierName.trim() : '',
      isDefaultSms: Boolean(item.isDefaultSms),
      isEmbedded: Boolean(item.isEmbedded),
    }));

  const defaultSubscriptionId =
    typeof payload.defaultSubscriptionId === 'number' &&
    Number.isFinite(payload.defaultSubscriptionId) &&
    payload.defaultSubscriptionId >= 0
      ? payload.defaultSubscriptionId
      : null;

  return {
    sims,
    defaultSubscriptionId,
    canReadSimInfo,
    permissionFallback,
    isDualSim: sims.length > 1,
    reason: typeof payload.reason === 'string' ? payload.reason : null,
  };
}

export function selectSimForSending(
  response: GetSimCardsResponse | NormalizedSimCardsState | null | undefined,
  options?: {
    preferredSubscriptionId?: number | null;
    preferredSlotIndex?: number | null;
  }
): SimSelectionResult {
  const normalized = normalizeSimCardsResponse(response);
  const preferredSubId = options?.preferredSubscriptionId ?? null;
  const preferredSlotIndex = options?.preferredSlotIndex ?? null;

  // When READ_PHONE_STATE is absent / SecurityException occurred
  if (normalized.permissionFallback || !normalized.canReadSimInfo) {
    return {
      subscriptionId: normalized.defaultSubscriptionId,
      simSlotIndex: null,
      selectedSim: null,
      usedFallback: true,
      fallbackReason: 'sim_info_unavailable',
      label: 'Default SMS SIM',
    };
  }

  if (normalized.sims.length === 0) {
    return {
      subscriptionId: normalized.defaultSubscriptionId,
      simSlotIndex: null,
      selectedSim: null,
      usedFallback: true,
      fallbackReason: 'no_sims_found',
      label: 'Default SMS SIM',
    };
  }

  const defaultSim =
    normalized.sims.find((s) => s.isDefaultSms) ??
    (normalized.defaultSubscriptionId !== null
      ? normalized.sims.find((s) => s.subscriptionId === normalized.defaultSubscriptionId)
      : undefined) ??
    normalized.sims[0];

  if (preferredSubId !== null && preferredSubId >= 0) {
    const match = normalized.sims.find((s) => s.subscriptionId === preferredSubId);
    if (match) {
      return {
        subscriptionId: match.subscriptionId,
        simSlotIndex: match.simSlotIndex,
        selectedSim: match,
        usedFallback: false,
        fallbackReason: 'none',
        label: formatSimLabel(match),
      };
    }

    return {
      subscriptionId: defaultSim.subscriptionId,
      simSlotIndex: defaultSim.simSlotIndex,
      selectedSim: defaultSim,
      usedFallback: true,
      fallbackReason: 'requested_sim_not_found',
      label: formatSimLabel(defaultSim),
    };
  }

  if (preferredSlotIndex !== null && preferredSlotIndex >= 0) {
    const match = normalized.sims.find((s) => s.simSlotIndex === preferredSlotIndex);
    if (match) {
      return {
        subscriptionId: match.subscriptionId,
        simSlotIndex: match.simSlotIndex,
        selectedSim: match,
        usedFallback: false,
        fallbackReason: 'none',
        label: formatSimLabel(match),
      };
    }

    return {
      subscriptionId: defaultSim.subscriptionId,
      simSlotIndex: defaultSim.simSlotIndex,
      selectedSim: defaultSim,
      usedFallback: true,
      fallbackReason: 'requested_sim_not_found',
      label: formatSimLabel(defaultSim),
    };
  }

  return {
    subscriptionId: defaultSim.subscriptionId,
    simSlotIndex: defaultSim.simSlotIndex,
    selectedSim: defaultSim,
    usedFallback: false,
    fallbackReason: 'default_sms_sim',
    label: formatSimLabel(defaultSim),
  };
}

function formatSimLabel(sim: SimCardInfo): string {
  const slotPrefix = `SIM ${sim.simSlotIndex + 1}`;
  if (sim.displayName && !sim.displayName.toLowerCase().startsWith('sim ')) {
    return `${slotPrefix} · ${sim.displayName}`;
  }
  if (sim.carrierName) {
    return `${slotPrefix} · ${sim.carrierName}`;
  }
  return sim.displayName || slotPrefix;
}

export function isPermissionDeniedErrorMessage(error?: string | null): boolean {
  if (!error || typeof error !== 'string') return false;
  const lower = error.toLowerCase();
  return (
    lower.includes('send_sms') ||
    lower.includes('permission denied') ||
    lower.includes('permission not granted') ||
    lower.includes('permanently denied')
  );
}

export function resolveSmsFallbackDecision(
  result: SmsPluginSendResult | null | undefined,
  options?: {
    hasPhoneNumber?: boolean;
    isNativeSmsAvailable?: boolean;
  }
): SmsFallbackDecision {
  const hasPhoneNumber = Boolean(options?.hasPhoneNumber);
  const recommendedChannel: FallbackChannel = hasPhoneNumber
    ? 'whatsapp_or_clipboard'
    : 'clipboard';

  if (options?.isNativeSmsAvailable === false && !result) {
    return {
      sent: false,
      shouldFallback: true,
      reason: 'unavailable',
      recommendedChannel,
      autoCopyToClipboard: true,
      canOpenWhatsApp: true,
      userMessage: hasPhoneNumber
        ? 'Direct SMS is unavailable on this device. Message copied — send via WhatsApp or paste manually.'
        : 'Direct SMS is unavailable on this device. Message copied to clipboard.',
    };
  }

  if (result && (result.sent === true || (result.success === true && result.sent !== false))) {
    return {
      sent: true,
      shouldFallback: false,
      reason: 'sent',
      recommendedChannel: 'none',
      autoCopyToClipboard: false,
      canOpenWhatsApp: hasPhoneNumber,
      userMessage: 'Reminder sent via SMS.',
    };
  }

  const errorText = result?.error ?? '';
  const permissionDenied =
    result?.permissionDenied === true ||
    result?.fallback === 'whatsapp_or_clipboard' ||
    isPermissionDeniedErrorMessage(errorText);

  if (permissionDenied) {
    const permanentlyDenied =
      result?.permanentlyDenied === true ||
      errorText.toLowerCase().includes('permanently');

    return {
      sent: false,
      shouldFallback: true,
      reason: permanentlyDenied ? 'permission_permanently_denied' : 'permission_denied',
      recommendedChannel,
      autoCopyToClipboard: true,
      canOpenWhatsApp: true,
      userMessage: permanentlyDenied
        ? 'SMS permission is permanently denied in Settings. Message copied — send via WhatsApp or paste anywhere.'
        : 'SMS permission was denied. Message copied — send via WhatsApp or paste anywhere.',
    };
  }

  return {
    sent: false,
    shouldFallback: true,
    reason: 'send_failed',
    recommendedChannel,
    autoCopyToClipboard: true,
    canOpenWhatsApp: true,
    userMessage:
      errorText.trim().length > 0
        ? `Could not send SMS (${errorText.trim()}). Message copied — use WhatsApp or paste manually.`
        : 'Could not send SMS. Message copied — use WhatsApp or paste manually.',
  };
}

export async function executeSmsPermissionFallback(
  params: {
    phoneNumber?: string | null;
    message: string;
    decision: SmsFallbackDecision;
    preferWhatsApp?: boolean;
  },
  deps: FallbackDispatchDeps
): Promise<FallbackDispatchOutcome> {
  const whatsappUrl = deps.buildWhatsAppUrl(params.phoneNumber, params.message);

  if (!params.decision.shouldFallback) {
    return {
      clipboardCopied: false,
      whatsappOpened: false,
      whatsappUrl,
      channelUsed: 'none',
    };
  }

  let clipboardCopied = false;
  if (params.decision.autoCopyToClipboard) {
    try {
      clipboardCopied = await deps.copyText(params.message);
    } catch {
      clipboardCopied = false;
    }
  }

  let whatsappOpened = false;
  if (params.preferWhatsApp && params.decision.canOpenWhatsApp && deps.openUrl) {
    try {
      const opened = deps.openUrl(whatsappUrl);
      whatsappOpened = opened !== false;
    } catch {
      whatsappOpened = false;
    }
  }

  let channelUsed: FallbackChannel = 'none';
  if (whatsappOpened && clipboardCopied) {
    channelUsed = 'whatsapp_or_clipboard';
  } else if (whatsappOpened) {
    channelUsed = 'whatsapp';
  } else if (clipboardCopied) {
    channelUsed = 'clipboard';
  }

  return {
    clipboardCopied,
    whatsappOpened,
    whatsappUrl,
    channelUsed,
  };
}

const ANDROID_SMS_ERROR_MESSAGES: Record<number, string> = {
  1: 'Carrier rejected SMS (generic failure)',
  2: 'Cellular radio is off or in Airplane mode',
  3: 'Malformed SMS payload (null PDU)',
  4: 'No cellular network service available',
  5: 'SMS sending rate limit exceeded',
  6: 'Blocked by Fixed Dialing Number (FDN) list',
  7: 'Short code SMS is not allowed',
  8: 'Short code SMS is permanently blocked',
  9: 'Cellular radio is unavailable',
  10: 'SMS rejected by carrier network',
};

const STRING_ERROR_LABELS: Record<string, string> = {
  generic_failure: 'Carrier rejected SMS (generic failure)',
  radio_off: 'Cellular radio is off or in Airplane mode',
  null_pdu: 'Malformed SMS payload (null PDU)',
  no_service: 'No cellular network service available',
  limit_exceeded: 'SMS sending rate limit exceeded',
  fdn_check_failure: 'Blocked by Fixed Dialing Number (FDN) list',
  short_code_not_allowed: 'Short code SMS is not allowed',
  short_code_never_allowed: 'Short code SMS is permanently blocked',
  radio_not_available: 'Cellular radio is unavailable',
  network_reject: 'SMS rejected by carrier network',
  carrier_delivery_rejected: 'Recipient carrier rejected SMS delivery',
  delivery_failed: 'SMS delivery failed',
};

export function mapAndroidSmsResultError(
  resultCode?: number | null,
  errorReason?: string | null
): string | null {
  if (errorReason && STRING_ERROR_LABELS[errorReason]) {
    return STRING_ERROR_LABELS[errorReason];
  }
  if (typeof resultCode === 'number' && resultCode !== -1) {
    return ANDROID_SMS_ERROR_MESSAGES[resultCode] ?? `SMS error (code ${resultCode})`;
  }
  if (errorReason && errorReason !== 'ok' && errorReason.trim().length > 0) {
    return errorReason.trim();
  }
  return null;
}

export function normalizeDeliveryStatus(input: RawDeliveryStatusInput): NormalizedDeliveryStatus {
  const totalParts = typeof input.totalParts === 'number' && input.totalParts > 0 ? input.totalParts : 0;
  const sentOk = Math.max(0, input.sentPartsOk ?? 0);
  const sentFailed = Math.max(0, input.sentPartsFailed ?? 0);
  const deliveredOk = Math.max(0, input.deliveredPartsOk ?? 0);
  const deliveredFailed = Math.max(0, input.deliveredPartsFailed ?? 0);

  const partSummary =
    totalParts > 0
      ? deliveredOk > 0
        ? `${deliveredOk}/${totalParts} parts delivered`
        : `${sentOk}/${totalParts} parts sent`
      : null;

  if (input.permissionDenied || input.status === 'permission_denied') {
    return {
      phase: 'permission_denied',
      isTerminal: true,
      isSuccess: false,
      isFailure: true,
      shouldOfferFallback: true,
      label: 'SMS permission denied',
      errorReason: 'SEND_SMS permission denied',
      partSummary,
    };
  }

  const statusLower = (input.status ?? '').trim().toLowerCase();
  const mappedError = mapAndroidSmsResultError(input.resultCode, input.errorReason);

  // Explicit terminal failure statuses or part failures
  if (
    statusLower === 'send_failed' ||
    statusLower === 'delivery_failed' ||
    statusLower === 'failed' ||
    statusLower === 'timeout' ||
    deliveredFailed > 0 ||
    (sentFailed > 0 && sentOk === 0) ||
    (typeof input.resultCode === 'number' && input.resultCode !== -1 && input.action)
  ) {
    const label =
      statusLower === 'timeout'
        ? 'Confirmation timed out'
        : statusLower === 'delivery_failed' || deliveredFailed > 0
          ? 'Delivery failed'
          : 'Send failed';
    return {
      phase: 'failed',
      isTerminal: true,
      isSuccess: false,
      isFailure: true,
      shouldOfferFallback: true,
      label,
      errorReason: mappedError ?? (statusLower === 'timeout' ? 'Timed out waiting for confirmation' : label),
      partSummary,
    };
  }

  if (statusLower === 'partially_sent' || (sentFailed > 0 && sentOk > 0)) {
    return {
      phase: 'partially_sent',
      isTerminal: true,
      isSuccess: false,
      isFailure: true,
      shouldOfferFallback: true,
      label: 'Partially sent',
      errorReason: mappedError ?? 'One or more SMS parts failed to send',
      partSummary,
    };
  }

  if (
    statusLower === 'delivered' ||
    (totalParts > 0 && deliveredOk >= totalParts) ||
    (input.action === 'delivered' && input.resultCode === -1 && totalParts === 0)
  ) {
    return {
      phase: 'delivered',
      isTerminal: true,
      isSuccess: true,
      isFailure: false,
      shouldOfferFallback: false,
      label: 'Delivered',
      errorReason: null,
      partSummary,
    };
  }

  if (statusLower === 'partially_delivered' || (deliveredOk > 0 && totalParts > 0 && deliveredOk < totalParts)) {
    return {
      phase: 'partially_delivered',
      isTerminal: false,
      isSuccess: true,
      isFailure: false,
      shouldOfferFallback: false,
      label: 'Partially delivered',
      errorReason: null,
      partSummary,
    };
  }

  if (
    statusLower === 'sent' ||
    (totalParts > 0 && sentOk >= totalParts) ||
    (input.action === 'sent' && input.resultCode === -1 && totalParts === 0)
  ) {
    return {
      phase: 'sent',
      isTerminal: false,
      isSuccess: true,
      isFailure: false,
      shouldOfferFallback: false,
      label: 'Sent',
      errorReason: null,
      partSummary,
    };
  }

  if (statusLower === 'sending' || (sentOk > 0 && totalParts > 0 && sentOk < totalParts)) {
    return {
      phase: 'sending',
      isTerminal: false,
      isSuccess: false,
      isFailure: false,
      shouldOfferFallback: false,
      label: 'Sending...',
      errorReason: null,
      partSummary,
    };
  }

  if (statusLower === 'dispatched' || statusLower === 'queued') {
    return {
      phase: 'queued',
      isTerminal: false,
      isSuccess: false,
      isFailure: false,
      shouldOfferFallback: false,
      label: 'Dispatched',
      errorReason: null,
      partSummary,
    };
  }

  return {
    phase: 'unknown',
    isTerminal: false,
    isSuccess: false,
    isFailure: false,
    shouldOfferFallback: false,
    label: 'Pending',
    errorReason: mappedError,
    partSummary,
  };
}
