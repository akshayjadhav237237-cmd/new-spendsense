/**
 * SpendSense v2 - LendingReminderSheet Component
 * 
 * Per-lending reminder configuration sheet featuring:
 * - Mandatory per-borrower consent toggle ("Borrower agreed to receive reminders")
 * - Automated schedule toggle with Mon..Sun weekday picker and HH:mm time picker
 * - Quiet hours (21:00 to 09:00) warning indicator
 * - Wave 1 itemized message template editor with placeholder chips and live preview
 * - Cooldown rate limit status indicator (max 1 message per borrower per 7 days)
 * - "Send Now" test button
 * - Direct WhatsApp link and Copy to Clipboard fallbacks
 * - Liquid Glass styling with tokens and Phosphor icons
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Bell,
  Clock,
  Calendar,
  CheckCircle2,
  CheckCircle,
  PaperPlaneRight,
  Copy,
  ArrowSquareOut,
  ChatCircleDots,
  Moon,
  ArrowCounterClockwise,
  Info,
} from '@/ui/icons';
import { BottomSheet } from '../../ui/BottomSheet';
import { Button } from '../../ui/button';
import { toast } from '../../ui/useToast';
import { formatINR } from '../../core/format/currency';
import { formatIndianDate } from '../../core/format/date';
import {
  reminderRulesRepo,
  isQuietHours,
  isCooldownActive,
  getCooldownRemainingDays,
  DEFAULT_REMINDER_TEMPLATE,
  buildItemizedReminderMessage,
  getWhatsAppReminderUrl,
  copyToClipboard,
  sendReminder,
  WEEKDAYS,
  type ReminderRule,
} from './reminderEngine';
import {
  analyzeSmsSegments,
  normalizeSimCardsResponse,
  selectSimForSending,
  resolveSmsFallbackDecision,
  executeSmsPermissionFallback,
  normalizeDeliveryStatus,
  type NormalizedSimCardsState,
  type SmsFallbackDecision,
  type SmsPluginSendResult,
  type NormalizedDeliveryStatus,
} from './smsSendUtils';
import type { LendingReminderSheetProps } from './types';

interface NativeSmsSenderBridge {
  checkPermission?: () => Promise<{
    granted?: boolean;
    permissionDenied?: boolean;
    permanentlyDenied?: boolean;
    fallback?: string;
  }>;
  getSimCards?: () => Promise<unknown>;
  addListener?: (
    eventName: string,
    listenerFunc: (event: Record<string, unknown>) => void
  ) => Promise<{ remove: () => Promise<void> }>;
}

function getNativeSmsBridge(): NativeSmsSenderBridge | null {
  if (typeof window === 'undefined') return null;
  const cap = (
    window as unknown as {
      Capacitor?: { Plugins?: { SmsSender?: NativeSmsSenderBridge } };
    }
  ).Capacitor;
  return cap?.Plugins?.SmsSender ?? null;
}

export const LendingReminderSheet: React.FC<LendingReminderSheetProps> = ({
  isOpen,
  onClose,
  lending,
  onRuleSaved,
}) => {
  const [rule, setRule] = useState<ReminderRule | null>(null);
  const [enabled, setEnabled] = useState<boolean>(false);
  const [weekday, setWeekday] = useState<number>(1); // Mon by default
  const [timeHhmm, setTimeHhmm] = useState<string>('10:00');
  const [consentConfirmed, setConsentConfirmed] = useState<boolean>(false);
  const [template, setTemplate] = useState<string>(DEFAULT_REMINDER_TEMPLATE);

  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isSending, setIsSending] = useState<boolean>(false);
  const [simCardsState, setSimCardsState] = useState<NormalizedSimCardsState | null>(null);
  const [selectedSubId, setSelectedSubId] = useState<number | null>(null);
  const [smsFallbackDecision, setSmsFallbackDecision] = useState<SmsFallbackDecision | null>(null);
  const [fallbackCopied, setFallbackCopied] = useState<boolean>(false);
  const [deliveryStatus, setDeliveryStatus] = useState<NormalizedDeliveryStatus | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const activeMessageIdRef = useRef<string | null>(null);

  // Load existing reminder rule for this lending
  useEffect(() => {
    if (!isOpen || !lending) return;

    let isMounted = true;
    setSmsFallbackDecision(null);
    setFallbackCopied(false);
    setDeliveryStatus(null);
    activeMessageIdRef.current = null;

    reminderRulesRepo
      .getByLendingId(lending.id)
      .then((existingRule) => {
        if (!isMounted) return;
        if (existingRule) {
          setRule(existingRule);
          setConsentConfirmed(existingRule.consent_confirmed === 1);
          setEnabled(existingRule.enabled === 1 && existingRule.consent_confirmed === 1);
          setWeekday(existingRule.weekday || 1);
          setTimeHhmm(existingRule.time_hhmm || '10:00');
          setTemplate(existingRule.template || DEFAULT_REMINDER_TEMPLATE);
        } else {
          setRule(null);
          setConsentConfirmed(false);
          setEnabled(false);
          setWeekday(1);
          setTimeHhmm('10:00');
          setTemplate(DEFAULT_REMINDER_TEMPLATE);
        }
      })
      .catch((err) => {
        console.warn('[LendingReminderSheet] load error:', err);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, lending]);

  // Probe available SIM cards safely without requesting READ_PHONE_STATE
  useEffect(() => {
    if (!isOpen || !lending) return;
    let isMounted = true;
    const bridge = getNativeSmsBridge();

    if (!bridge?.getSimCards) {
      setSimCardsState(null);
      setSelectedSubId(null);
      return;
    }

    bridge
      .getSimCards()
      .then((raw) => {
        if (!isMounted) return;
        const normalized = normalizeSimCardsResponse(raw);
        setSimCardsState(normalized);
        const defaultSelection = selectSimForSending(normalized);
        setSelectedSubId(defaultSelection.subscriptionId);
      })
      .catch(() => {
        if (!isMounted) return;
        setSimCardsState(
          normalizeSimCardsResponse({
            canReadSimInfo: false,
            permissionFallback: true,
            reason: 'READ_PHONE_STATE_UNAVAILABLE',
          })
        );
        setSelectedSubId(null);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, lending]);

  // Listen to native SMS sent/delivery status updates while sheet is open
  useEffect(() => {
    if (!isOpen || !lending) return;
    const bridge = getNativeSmsBridge();
    if (!bridge?.addListener) return;

    let active = true;
    let listenerHandle: { remove: () => Promise<void> } | null = null;

    bridge
      .addListener('smsStatusChanged', (event) => {
        if (!active) return;
        const eventMsgId = typeof event.messageId === 'string' ? event.messageId : null;
        if (
          activeMessageIdRef.current &&
          eventMsgId &&
          eventMsgId !== activeMessageIdRef.current
        ) {
          return;
        }

        const normalized = normalizeDeliveryStatus({
          status: typeof event.status === 'string' ? event.status : null,
          resultCode: typeof event.lastResultCode === 'number' ? event.lastResultCode : null,
          errorCode: typeof event.lastErrorCode === 'number' ? event.lastErrorCode : null,
          errorReason: typeof event.errorReason === 'string' ? event.errorReason : null,
          totalParts: typeof event.totalParts === 'number' ? event.totalParts : undefined,
          sentPartsOk: typeof event.sentPartsOk === 'number' ? event.sentPartsOk : undefined,
          sentPartsFailed:
            typeof event.sentPartsFailed === 'number' ? event.sentPartsFailed : undefined,
          deliveredPartsOk:
            typeof event.deliveredPartsOk === 'number' ? event.deliveredPartsOk : undefined,
          deliveredPartsFailed:
            typeof event.deliveredPartsFailed === 'number' ? event.deliveredPartsFailed : undefined,
        });

        setDeliveryStatus(normalized);
        if (normalized.shouldOfferFallback) {
          const decision = resolveSmsFallbackDecision(
            {
              sent: false,
              success: false,
              error: normalized.errorReason ?? normalized.label,
            },
            { hasPhoneNumber: Boolean(lending.borrower_phone?.trim()) }
          );
          setSmsFallbackDecision(decision);
        }
      })
      .then((sub) => {
        if (active) {
          listenerHandle = sub;
        } else {
          sub.remove().catch(() => {});
        }
      })
      .catch(() => {});

    return () => {
      active = false;
      listenerHandle?.remove().catch(() => {});
    };
  }, [isOpen, lending]);

  // Derived financial & status metrics
  const remainingBalance = useMemo(() => {
    if (!lending) return 0;
    const amount = lending.amount || 0;
    const repaid = lending.total_paid || 0;
    return Math.max(0, amount - repaid);
  }, [lending]);

  const isLoanSettled = remainingBalance === 0;

  // Real-time message template resolver & SMS segment analysis
  const resolvedPreviewMessage = useMemo(() => {
    if (!lending) return '';
    return buildItemizedReminderMessage(lending, template);
  }, [lending, template]);

  const smsAnalysis = useMemo(() => {
    return analyzeSmsSegments(resolvedPreviewMessage);
  }, [resolvedPreviewMessage]);

  const selectedSimInfo = useMemo(() => {
    if (!simCardsState) return null;
    return selectSimForSending(simCardsState, {
      preferredSubscriptionId: selectedSubId,
    });
  }, [simCardsState, selectedSubId]);

  // Ethical Guard status flags
  const inCooldown = useMemo(() => {
    return isCooldownActive(rule?.last_sent_at);
  }, [rule?.last_sent_at]);

  const cooldownDaysRemaining = useMemo(() => {
    return getCooldownRemainingDays(rule?.last_sent_at);
  }, [rule?.last_sent_at]);

  const selectedTimeInQuietHours = useMemo(() => {
    return isQuietHours(timeHhmm);
  }, [timeHhmm]);

  // Consent Toggle Handler
  const handleConsentToggle = (checked: boolean) => {
    setConsentConfirmed(checked);
    if (!checked) {
      setEnabled(false);
    }
  };

  // Insert placeholder tag into template at cursor position
  const handleInsertTag = (tag: string) => {
    if (!textareaRef.current) {
      setTemplate((prev) => `${prev} ${tag}`);
      return;
    }
    const elem = textareaRef.current;
    const start = elem.selectionStart ?? template.length;
    const end = elem.selectionEnd ?? template.length;
    const newText = template.substring(0, start) + tag + template.substring(end);
    setTemplate(newText);
    setTimeout(() => {
      elem.focus();
      elem.setSelectionRange(start + tag.length, start + tag.length);
    }, 0);
  };

  const handleResetTemplate = () => {
    setTemplate(DEFAULT_REMINDER_TEMPLATE);
  };

  // Save Reminder Rule
  const handleSave = async () => {
    if (!lending) return;

    if (enabled && !consentConfirmed) {
      toast.error('Borrower consent is required to enable reminders');
      return;
    }

    try {
      setIsSaving(true);
      const saved = await reminderRulesRepo.save({
        lending_id: lending.id,
        enabled: enabled ? 1 : 0,
        weekday,
        time_hhmm: timeHhmm,
        consent_confirmed: consentConfirmed ? 1 : 0,
        template: template.trim() || DEFAULT_REMINDER_TEMPLATE,
      });

      setRule(saved);
      toast.success(
        enabled
          ? 'Reminder schedule saved and active'
          : 'Reminder settings saved'
      );
      onRuleSaved?.(saved);
      onClose();
    } catch (err: any) {
      console.error('[LendingReminderSheet] save error:', err);
      toast.error(err?.message || 'Failed to save reminder rule');
    } finally {
      setIsSaving(false);
    }
  };

  // Trigger WhatsApp / Clipboard fallback cleanly when direct SMS is denied or fails
  const activateFallback = async (rawResult: SmsPluginSendResult) => {
    if (!lending) return;
    const decision = resolveSmsFallbackDecision(rawResult, {
      hasPhoneNumber: Boolean(lending.borrower_phone?.trim()),
    });
    setSmsFallbackDecision(decision);

    const outcome = await executeSmsPermissionFallback(
      {
        phoneNumber: lending.borrower_phone,
        message: resolvedPreviewMessage,
        decision,
        preferWhatsApp: false,
      },
      {
        copyText: copyToClipboard,
        buildWhatsAppUrl: getWhatsAppReminderUrl,
      }
    );

    setFallbackCopied(outcome.clipboardCopied);
    if (outcome.clipboardCopied) {
      toast.info(decision.userMessage);
    } else {
      toast.error(decision.userMessage);
    }
  };

  // Immediate "Send Now" Test Dispatch
  const handleSendNow = async () => {
    if (!lending) return;

    if (!consentConfirmed) {
      toast.error('Cannot send reminder: borrower consent not recorded');
      return;
    }

    if (inCooldown) {
      toast.error(
        `Cooldown active: Please wait ${cooldownDaysRemaining} more days before sending another reminder.`
      );
      return;
    }

    if (selectedTimeInQuietHours) {
      toast.info(
        'Warning: Currently in quiet hours (21:00 to 09:00). Sending as manual override.'
      );
    }

    try {
      setIsSending(true);
      setSmsFallbackDecision(null);
      setFallbackCopied(false);

      const res = await sendReminder({
        lending,
        rule: rule || {
          id: 'temp',
          lending_id: lending.id,
          enabled: 1,
          weekday,
          time_hhmm: timeHhmm,
          last_sent_at: null,
          consent_confirmed: 1,
          template,
        },
        force: true,
      });

      const rawResult = res as unknown as SmsPluginSendResult;

      if (res.success && rawResult.sent !== false) {
        if (typeof rawResult.messageId === 'string') {
          activeMessageIdRef.current = rawResult.messageId;
        }
        setDeliveryStatus(
          normalizeDeliveryStatus({
            status: rawResult.deliveryStatus ?? 'sent',
            totalParts: rawResult.partCount ?? rawResult.partsSent ?? smsAnalysis.partCount,
            sentPartsOk: rawResult.partCount ?? rawResult.partsSent ?? smsAnalysis.partCount,
          })
        );
        toast.success(`Reminder sent to ${lending.borrower_name}!`);
        const updated = await reminderRulesRepo.getByLendingId(lending.id);
        if (updated) setRule(updated);
      } else {
        let effectiveResult: SmsPluginSendResult = {
          ...rawResult,
          sent: false,
          success: false,
          error: res.error,
        };

        if (!effectiveResult.permissionDenied) {
          const bridge = getNativeSmsBridge();
          const permCheck = await bridge?.checkPermission?.().catch(() => null);
          if (permCheck && permCheck.granted === false) {
            effectiveResult = {
              ...effectiveResult,
              permissionDenied: true,
              permanentlyDenied: permCheck.permanentlyDenied,
              fallback: permCheck.fallback ?? 'whatsapp_or_clipboard',
            };
          }
        }

        const isPermDenied =
          Boolean(effectiveResult.permissionDenied) ||
          effectiveResult.fallback === 'whatsapp_or_clipboard';

        setDeliveryStatus(
          normalizeDeliveryStatus({
            status: isPermDenied ? 'permission_denied' : 'failed',
            permissionDenied: isPermDenied,
            errorReason: effectiveResult.error ?? null,
          })
        );

        await activateFallback(effectiveResult);
      }
    } catch (err: unknown) {
      console.error('[LendingReminderSheet] sendNow error:', err);
      const message = err instanceof Error ? err.message : 'Failed to dispatch reminder';
      setDeliveryStatus(
        normalizeDeliveryStatus({
          status: 'failed',
          errorReason: message,
        })
      );
      await activateFallback({
        sent: false,
        success: false,
        error: message,
      });
    } finally {
      setIsSending(false);
    }
  };

  // Direct WhatsApp Link
  const handleOpenWhatsApp = () => {
    if (!lending) return;
    const phone = lending.borrower_phone;
    const waUrl = getWhatsAppReminderUrl(phone, resolvedPreviewMessage);

    if (typeof window !== 'undefined') {
      const opened = window.open(waUrl, '_blank', 'noopener,noreferrer');
      if (!opened) {
        window.location.href = waUrl;
      }
    }
    copyToClipboard(resolvedPreviewMessage);
    toast.success('Opened WhatsApp & copied message');
  };

  // Direct Clipboard Copy
  const handleCopyClipboard = async () => {
    const success = await copyToClipboard(resolvedPreviewMessage);
    if (success) {
      toast.show('Reminder copied to clipboard', { variant: 'info' });
    } else {
      toast.error('Unable to copy to clipboard');
    }
  };

  if (!lending) return null;

  const borrowerName = lending.borrower_name?.trim() || 'Friend';
  const borrowerPhone = lending.borrower_phone || 'No phone recorded';

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center shrink-0">
            <Bell className="w-4 h-4" />
          </div>
          <div>
            <h2 className="type-headline text-[var(--text-primary)]">Payment Reminders</h2>
            <p className="type-caption text-[var(--text-secondary)]">
              Schedule nudges for {borrowerName}
            </p>
          </div>
        </div>
      }
      maxHeight="92vh"
      footer={
        <div className="flex items-center gap-2.5 w-full">
          <Button
            type="button"
            variant="outline"
            className="flex-1 min-h-[44px]"
            onClick={onClose}
            disabled={isSaving || isSending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            className="flex-1 min-h-[44px]"
            onClick={handleSave}
            disabled={isSaving || isSending || isLoanSettled}
            isLoading={isSaving}
          >
            Save Schedule
          </Button>
        </div>
      }
    >
      <div className="space-y-4 pb-4">
        {/* Loan Summary Badge */}
        <div className="p-3.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-glass)] flex items-center justify-between">
          <div>
            <div className="type-caption text-[var(--text-secondary)]">Outstanding</div>
            <div className="type-title font-bold text-[var(--text-primary)] font-tabular">
              {formatINR(remainingBalance, { showDecimals: false })}
            </div>
          </div>
          <div className="text-right">
            <div className="type-caption text-[var(--text-secondary)]">{borrowerPhone}</div>
            <div className="type-footnote text-[var(--text-tertiary)]">
              Date: {formatIndianDate(lending.created_at, 'medium')}
            </div>
          </div>
        </div>

        {/* Loan Settled Alert */}
        {isLoanSettled && (
          <div className="p-3 rounded-2xl border border-[var(--semantic-success)] bg-[var(--semantic-success-subtle)] text-[var(--semantic-success)] flex items-center gap-2.5 type-footnote">
            <CheckCircle className="w-4 h-4 shrink-0" weight="bold" />
            <span>This loan has already been fully repaid.</span>
          </div>
        )}

        {/* 1. MANDATORY PER-BORROWER CONSENT GATE */}
        <div className="p-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-glass)]">
          <label htmlFor="consent-toggle" className="flex items-start gap-3 cursor-pointer select-none min-h-[44px]">
            <input
              type="checkbox"
              id="consent-toggle"
              checked={consentConfirmed}
              onChange={(e) => handleConsentToggle(e.target.checked)}
              disabled={isLoanSettled}
              className="mt-1 h-5 w-5 rounded-md border-[var(--border-glass)] text-[var(--accent)] cursor-pointer shrink-0"
            />
            <div>
              <div className="flex items-center gap-1.5 type-subhead font-semibold text-[var(--text-primary)]">
                <CheckCircle2 size={20} className="text-[var(--accent)]" />
                <span>Borrower agreed to receive reminders</span>
              </div>
              <p className="type-caption text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                Confirm that {borrowerName} agreed to receiving friendly payment nudges.
              </p>
            </div>
          </label>

          {!consentConfirmed && (
            <div className="mt-3 p-2.5 rounded-xl bg-[var(--bg-glass-elevated)] border border-[var(--border-hairline)] flex items-center gap-2 type-caption text-[var(--text-secondary)]">
              <Info className="w-3.5 h-3.5 shrink-0 text-[var(--accent)]" />
              <span>Check consent before enabling automated scheduling.</span>
            </div>
          )}
        </div>

        {/* 2. AUTOMATED SCHEDULE TOGGLE */}
        <div
          className={`p-4 rounded-2xl border transition-all ${
            consentConfirmed && !isLoanSettled
              ? 'border-[var(--border-hairline)] bg-[var(--bg-glass)]'
              : 'border-[var(--border-hairline)] bg-[var(--bg-glass)]/40 opacity-60 pointer-events-none'
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4" />
              </div>
              <div>
                <div className="type-subhead font-semibold text-[var(--text-primary)]">
                  Weekly Schedule
                </div>
                <div className="type-caption text-[var(--text-secondary)]">
                  Send reminder once every week
                </div>
              </div>
            </div>

            {/* Toggle switch */}
            <label className="relative inline-flex items-center cursor-pointer min-h-[36px] min-w-[36px]">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                disabled={!consentConfirmed || isLoanSettled}
                className="sr-only peer"
              />
              <div className="w-10 h-6 bg-[var(--bg-glass-elevated)] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[6px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[var(--accent)]"></div>
            </label>
          </div>

          {/* Weekday & Time pickers */}
          {enabled && (
            <div className="mt-4 pt-4 border-t border-[var(--border-hairline)] space-y-4">
              {/* Weekday Picker */}
              <div>
                <label className="block type-caption text-[var(--text-secondary)] mb-2 flex items-center gap-1.5 uppercase tracking-wider">
                  <Calendar className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  <span>Day of Week</span>
                </label>
                <div className="grid grid-cols-7 gap-1">
                  {WEEKDAYS.map((day) => {
                    const isSelected = weekday === day.value;
                    return (
                      <button
                        key={day.value}
                        type="button"
                        onClick={() => setWeekday(day.value)}
                        className={`min-h-[38px] rounded-xl type-caption font-semibold flex flex-col items-center justify-center transition-all ${
                          isSelected
                            ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs'
                            : 'bg-[var(--bg-glass-elevated)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-glass)]'
                        }`}
                        title={day.full}
                      >
                        <span>{day.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Time Picker */}
              <div>
                <label className="block type-caption text-[var(--text-secondary)] mb-1.5 flex items-center gap-1.5 uppercase tracking-wider">
                  <Clock className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  <span>Time (24-Hour)</span>
                </label>
                <div className="relative">
                  <input
                    type="time"
                    value={timeHhmm}
                    onChange={(e) => setTimeHhmm(e.target.value || '10:00')}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] type-subhead font-medium font-tabular focus:outline-none"
                  />
                </div>

                {/* Quiet Hours Warning */}
                {selectedTimeInQuietHours && (
                  <div className="mt-2 p-2.5 rounded-xl bg-[var(--semantic-warning-subtle)] border border-[var(--semantic-warning)] text-[var(--semantic-warning)] type-caption flex items-center gap-2">
                    <Moon className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Quiet Hours: Reminders are paused between 21:00 and 09:00. Choose between 09:00 and 20:00.
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* 3. COOLDOWN INDICATOR */}
        {inCooldown && (
          <div className="p-3 rounded-2xl border border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--text-primary)] type-caption flex items-start gap-2.5">
            <Clock className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-[var(--accent)]">Cooldown Active</div>
              <div className="text-[var(--text-secondary)] mt-0.5">
                Max 1 reminder per 7 days ({cooldownDaysRemaining} day{cooldownDaysRemaining === 1 ? '' : 's'} remaining).
              </div>
            </div>
          </div>
        )}

        {/* 4. MESSAGE TEMPLATE EDITOR */}
        <div className="p-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-glass)] space-y-3">
          <div className="flex items-center justify-between">
            <label className="type-caption text-[var(--text-secondary)] uppercase tracking-wider flex items-center gap-1.5">
              <ChatCircleDots className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
              <span>Template</span>
            </label>
            <button
              type="button"
              onClick={handleResetTemplate}
              className="type-caption text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1 min-h-[32px] px-2 rounded-md hover:bg-[var(--bg-glass-elevated)] transition-colors"
              title="Reset template"
            >
              <ArrowCounterClockwise className="w-3 h-3" />
              <span>Reset</span>
            </button>
          </div>

          <textarea
            ref={textareaRef}
            rows={3}
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
            placeholder="Type reminder template..."
            className="w-full p-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] type-caption leading-relaxed focus:outline-none resize-y"
          />

          {/* Quick placeholder tags chips */}
          <div>
            <div className="type-caption text-[var(--text-secondary)] mb-1.5">Tags:</div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { tag: '{name}', desc: 'Name' },
                { tag: '{amount}', desc: 'Amount' },
                { tag: '{reason}', desc: 'Reason' },
                { tag: '{date}', desc: 'Date' },
                { tag: '{repaid}', desc: 'Repaid' },
              ].map(({ tag, desc }) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => handleInsertTag(tag)}
                  className="min-h-[32px] px-2 py-1 rounded-lg type-caption font-mono border border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] hover:border-[var(--accent)] transition-colors"
                >
                  <span className="font-semibold text-[var(--accent)]">{tag}</span>
                  <span className="text-[var(--text-secondary)] text-[12px] ml-1">({desc})</span>
                </button>
              ))}
            </div>
          </div>

          {/* Live Message Preview */}
          <div className="mt-3 pt-3 border-t border-[var(--border-hairline)]">
            <div className="flex items-center justify-between gap-2 mb-1">
              <div className="type-caption text-[var(--text-secondary)] flex items-center gap-1">
                <Info className="w-3 h-3" />
                <span>Preview</span>
              </div>
              <div className="type-caption text-[var(--text-tertiary)] font-tabular">
                {smsAnalysis.encoding} · {smsAnalysis.partCount}{' '}
                {smsAnalysis.partCount === 1 ? 'SMS' : 'SMS parts'} · {smsAnalysis.unitsUsed}/
                {smsAnalysis.partCount <= 1
                  ? smsAnalysis.singleSegmentLimit
                  : smsAnalysis.partCount * smsAnalysis.multipartSegmentLimit}
              </div>
            </div>
            <div className="p-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] type-caption leading-relaxed whitespace-pre-wrap select-text">
              {resolvedPreviewMessage}
            </div>
            {smsAnalysis.isUnicode && (
              <div className="mt-1.5 type-footnote text-[var(--text-tertiary)]">
                {smsAnalysis.hasRupeeSymbol
                  ? '₹ symbol uses Unicode (UCS-2): 70 chars first SMS, 67 chars per multipart segment.'
                  : 'Unicode (UCS-2) characters detected: 70 chars first SMS, 67 chars per multipart segment.'}
              </div>
            )}
          </div>
        </div>

        {/* 5. INSTANT ACTION & FALLBACK BUTTONS */}
        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between gap-2">
            <div className="type-caption text-[var(--text-secondary)] uppercase tracking-wider">
              Manual Dispatch
            </div>
            {deliveryStatus && (
              <div
                className={`px-2 py-0.5 rounded-lg type-footnote font-medium ${
                  deliveryStatus.isFailure
                    ? 'bg-[var(--semantic-warning-subtle)] text-[var(--semantic-warning)]'
                    : deliveryStatus.isSuccess
                      ? 'bg-[var(--semantic-success-subtle)] text-[var(--semantic-success)]'
                      : 'bg-[var(--bg-glass-elevated)] text-[var(--text-secondary)]'
                }`}
              >
                {deliveryStatus.label}
                {deliveryStatus.partSummary ? ` · ${deliveryStatus.partSummary}` : ''}
              </div>
            )}
          </div>

          {/* Dual-SIM selector or graceful fallback info */}
          {simCardsState && simCardsState.sims.length > 1 && (
            <div className="p-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-glass)] space-y-1.5">
              <div className="type-footnote text-[var(--text-secondary)]">
                Active SIM: {selectedSimInfo?.label ?? 'Default SMS SIM'}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {simCardsState.sims.map((sim) => {
                  const isActive = selectedSimInfo?.subscriptionId === sim.subscriptionId;
                  return (
                    <button
                      key={sim.subscriptionId}
                      type="button"
                      onClick={() => setSelectedSubId(sim.subscriptionId)}
                      className={`min-h-[32px] px-2.5 py-1 rounded-lg type-caption font-medium transition-colors ${
                        isActive
                          ? 'bg-[var(--accent)] text-[var(--accent-foreground)]'
                          : 'bg-[var(--bg-glass-elevated)] border border-[var(--border-hairline)] text-[var(--text-primary)]'
                      }`}
                    >
                      SIM {sim.simSlotIndex + 1} · {sim.displayName}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {simCardsState?.permissionFallback && (
            <div className="type-footnote text-[var(--text-tertiary)]">
              Sending via device default SMS SIM.
            </div>
          )}

          {/* Permission-denied / SMS failure WhatsApp & Clipboard fallback banner */}
          {smsFallbackDecision?.shouldFallback && (
            <div
              role="alert"
              className="p-3.5 rounded-2xl border border-[var(--semantic-warning)] bg-[var(--semantic-warning-subtle)] text-[var(--text-primary)] space-y-2.5"
            >
              <div className="flex items-start gap-2">
                <Info className="w-4 h-4 text-[var(--semantic-warning)] shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="type-subhead font-semibold text-[var(--semantic-warning)]">
                    {smsFallbackDecision.reason === 'permission_permanently_denied'
                      ? 'SMS Permission Blocked — Use WhatsApp or Clipboard'
                      : smsFallbackDecision.reason === 'permission_denied'
                        ? 'SMS Permission Denied — Use WhatsApp or Clipboard'
                        : 'SMS Dispatch Failed — Use WhatsApp or Clipboard'}
                  </div>
                  <p className="type-caption text-[var(--text-secondary)] leading-relaxed">
                    {smsFallbackDecision.userMessage}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1 min-h-[40px] type-caption flex items-center justify-center gap-1.5 border-[var(--semantic-success)] text-[var(--semantic-success)] bg-[var(--bg-glass)]"
                  onClick={handleOpenWhatsApp}
                  disabled={isLoanSettled}
                >
                  <ArrowSquareOut className="w-3.5 h-3.5" />
                  <span>Open WhatsApp</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1 min-h-[40px] type-caption flex items-center justify-center gap-1.5 border-[var(--border-hairline)] text-[var(--text-primary)] bg-[var(--bg-glass)]"
                  onClick={handleCopyClipboard}
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{fallbackCopied ? 'Copied — Copy Again' : 'Copy Message'}</span>
                </Button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {/* Send Now Test Button */}
            <Button
              type="button"
              variant="outline"
              className="w-full min-h-[44px] type-caption flex items-center justify-center gap-2 border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent-subtle)]"
              onClick={handleSendNow}
              disabled={isSending || isLoanSettled}
              isLoading={isSending}
            >
              <PaperPlaneRight className="w-3.5 h-3.5" />
              <span>Send Now</span>
            </Button>

            {/* Direct WhatsApp Link Button */}
            <Button
              type="button"
              variant="outline"
              className="w-full min-h-[44px] type-caption flex items-center justify-center gap-2 border-[var(--semantic-success)] text-[var(--semantic-success)] hover:bg-[var(--semantic-success-subtle)]"
              onClick={handleOpenWhatsApp}
              disabled={isLoanSettled}
            >
              <ArrowSquareOut className="w-3.5 h-3.5" />
              <span>WhatsApp</span>
            </Button>

            {/* Copy to Clipboard Button */}
            <Button
              type="button"
              variant="outline"
              className="w-full min-h-[44px] type-caption flex items-center justify-center gap-2 border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-glass-elevated)]"
              onClick={handleCopyClipboard}
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy</span>
            </Button>
          </div>
        </div>
      </div>
    </BottomSheet>
  );
};
