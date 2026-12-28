/**
 * Reminder sheet for one loan.
 *
 * SpendSense never texts anyone by itself. Every button here opens the user's
 * own SMS app or WhatsApp with the message typed in, or copies it, and the
 * user decides whether to send it. The weekly schedule only tells the user
 * when a reminder is due.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChatCircleDots, Copy, PaperPlaneRight, ArrowCounterClockwise } from '@/ui/icons';
import { BottomSheet } from '../../ui/BottomSheet';
import { sendWhatsAppMessage } from '../lend/reminders';
import { Button } from '../../ui/button';
import { Switch } from '../../ui/Switch';
import { toast } from '../../ui/useToast';
import { formatFit } from '../../core/format/currency';
import { hideAmountsInText } from '../../core/format/hideAmounts';
import { usePrivacy } from '../../core/privacy';
import { Money } from '../../ui/Money';
import {
  reminderRulesRepo,
  isQuietHours,
  isCooldownActive,
  getCooldownRemainingDays,
  DEFAULT_REMINDER_TEMPLATE,
  buildItemizedReminderMessage,
  copyToClipboard,
  sendReminder,
  WEEKDAYS,
  type ReminderRule,
} from './reminderEngine';
import type { LendingReminderSheetProps } from './types';
import { logError, logWarn } from '@/core/logging';

const TAGS: Array<{ tag: string; label: string }> = [
  { tag: '{name}', label: 'name' },
  { tag: '{remaining}', label: 'amount left' },
  { tag: '{original}', label: 'amount lent' },
  { tag: '{repaid}', label: 'paid back' },
  { tag: '{reason}', label: 'reason' },
  { tag: '{date}', label: 'date' },
];

export const LendingReminderSheet: React.FC<LendingReminderSheetProps> = ({
  isOpen,
  onClose,
  lending,
  onRuleSaved,
}) => {
  const [rule, setRule] = useState<ReminderRule | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [weekday, setWeekday] = useState(1);
  const [timeHhmm, setTimeHhmm] = useState('10:00');
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [template, setTemplate] = useState<string>(DEFAULT_REMINDER_TEMPLATE);
  const [isSaving, setIsSaving] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!isOpen || !lending) return;
    let alive = true;
    reminderRulesRepo
      .getByLendingId(lending.id)
      .then((existing) => {
        if (!alive) return;
        setRule(existing ?? null);
        setConsentConfirmed(existing?.consent_confirmed === 1);
        setEnabled(existing?.enabled === 1 && existing?.consent_confirmed === 1);
        setWeekday(existing?.weekday || 1);
        setTimeHhmm(existing?.time_hhmm || '10:00');
        setTemplate(existing?.template || DEFAULT_REMINDER_TEMPLATE);
      })
      .catch(() => { void logWarn('APP', '[LendingReminderSheet] load error:', { where: 'LendingReminderSheet.LendingReminderSheet' }); });
    return () => {
      alive = false;
    };
  }, [isOpen, lending]);

  const remainingBalance = useMemo(() => {
    if (!lending) return 0;
    return Math.max(0, (lending.amount || 0) - (lending.total_paid || 0));
  }, [lending]);
  const isSettled = remainingBalance === 0;

  const { isAmountsHidden, isPeeking } = usePrivacy();
  const preview = useMemo(
    () => (lending ? buildItemizedReminderMessage(lending, template) : ''),
    [lending, template]
  );

  const inCooldown = isCooldownActive(rule?.last_sent_at);
  const cooldownDays = getCooldownRemainingDays(rule?.last_sent_at);
  const timeInQuietHours = isQuietHours(timeHhmm);

  if (!lending) return null;

  const firstName = lending.borrower_name?.trim().split(/\s+/)[0] || 'them';
  const hasPhone = Boolean(lending.borrower_phone?.trim());

  const insertTag = (tag: string) => {
    const el = textareaRef.current;
    if (!el) {
      setTemplate((prev) => `${prev} ${tag}`);
      return;
    }
    const start = el.selectionStart ?? template.length;
    const end = el.selectionEnd ?? template.length;
    setTemplate(template.slice(0, start) + tag + template.slice(end));
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + tag.length, start + tag.length);
    }, 0);
  };

  const handleSave = async () => {
    if (enabled && !consentConfirmed) {
      toast.error(`Check that ${firstName} is okay with reminders first`);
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
      toast.success('Saved');
      onRuleSaved?.(saved);
      onClose();
    } catch (err: any) {
      void logError('APP', err, { where: 'LendingReminderSheet.handleSave' });
      toast.error(err?.message || "Couldn't save. Try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const tempRule: ReminderRule = rule || {
    id: 'temp',
    lending_id: lending.id,
    enabled: 1,
    weekday,
    time_hhmm: timeHhmm,
    last_sent_at: null,
    consent_confirmed: 1,
    template,
  };

  const handleSms = async () => {
    if (!hasPhone) {
      toast.error(`Add a phone number for ${firstName} first`);
      return;
    }
    try {
      setIsSending(true);
      const res = await sendReminder({
        lending,
        rule: { ...tempRule, template },
        customMessage: preview,
        force: true,
        method: 'auto',
      });
      if (!res.success) {
        toast.error(res.error || "Couldn't open your SMS app");
        return;
      }
      if (res.channel === 'whatsapp') toast.info('Opened WhatsApp instead');
      else if (res.channel === 'clipboard') toast.info('Message copied');
      const updated = await reminderRulesRepo.getByLendingId(lending.id);
      if (updated) setRule(updated);
    } finally {
      setIsSending(false);
    }
  };

  const handleWhatsApp = () => {
    void sendWhatsAppMessage({ phone: lending.borrower_phone, message: preview });
  };

  const handleCopy = async () => {
    const ok = await copyToClipboard(preview);
    if (ok) toast.show('Copied', { variant: 'info' });
    else toast.error("Couldn't copy");
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Remind"
      maxHeight="92vh"
      footer={
        <Button
          type="button"
          variant="primary"
          className="w-full min-h-[48px]"
          onClick={handleSave}
          disabled={isSaving || isSending}
          isLoading={isSaving}
        >
          Save
        </Button>
      }
    >
      <div className="space-y-5 pb-4">
        <div className="text-center pt-1">
          <div className="type-footnote text-[var(--text-secondary)] truncate">
            {lending.borrower_name || 'Someone'} owes you
          </div>
          <div className="type-large-title font-semibold text-[var(--text-primary)] font-tabular">
            <Money amount={remainingBalance} formatter={formatFit} />
          </div>
          {isSettled && (
            <div className="type-footnote text-[var(--semantic-success)] mt-1">All paid back</div>
          )}
        </div>

        {/* Message */}
        <section className="glass-flat rounded-[24px] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="type-footnote text-[var(--text-secondary)]">Message</span>
            {template.trim() !== DEFAULT_REMINDER_TEMPLATE && (
              <button
                type="button"
                onClick={() => setTemplate(DEFAULT_REMINDER_TEMPLATE)}
                className="type-footnote text-[var(--text-secondary)] flex items-center gap-1 min-h-[44px] px-2 -mr-2"
              >
                <ArrowCounterClockwise className="w-3.5 h-3.5" />
                Reset
              </button>
            )}
          </div>
          <div className="type-subhead text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap select-text">
            {isAmountsHidden && !isPeeking ? hideAmountsInText(preview) : preview}
          </div>
          <details className="group">
            <summary className="type-footnote text-[var(--accent)] cursor-pointer list-none min-h-[44px] flex items-center">
              Edit message
            </summary>
            <div className="space-y-2 pt-2">
              <textarea
                ref={textareaRef}
                rows={4}
                value={template}
                onChange={(e) => setTemplate(e.target.value)}
                aria-label="Message template"
                className="w-full p-3 rounded-[16px] glass-flat text-[var(--text-primary)] type-subhead leading-relaxed focus:outline-none resize-y"
              />
              <div className="flex flex-wrap gap-1.5">
                {TAGS.map(({ tag, label }) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => insertTag(tag)}
                    className="min-h-[44px] px-2.5 rounded-full type-caption glass-flat text-[var(--text-secondary)]"
                  >
                    + {label}
                  </button>
                ))}
              </div>
            </div>
          </details>
        </section>

        {/* Send */}
        <div className="grid grid-cols-3 gap-2">
          <Button
            type="button"
            variant="secondary"
            className="min-h-[56px]"
            onClick={handleSms}
            disabled={isSending || isSettled}
            isLoading={isSending}
          >
            <span className="flex flex-col items-center gap-0.5">
              <ChatCircleDots className="w-5 h-5" />
              <span className="type-caption">SMS</span>
            </span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="min-h-[56px]"
            onClick={handleWhatsApp}
            disabled={isSettled}
          >
            <span className="flex flex-col items-center gap-0.5">
              <PaperPlaneRight className="w-5 h-5" />
              <span className="type-caption">WhatsApp</span>
            </span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="min-h-[56px]"
            onClick={handleCopy}
          >
            <span className="flex flex-col items-center gap-0.5">
              <Copy className="w-5 h-5" />
              <span className="type-caption">Copy</span>
            </span>
          </Button>
        </div>
        <p className="type-caption text-[var(--text-tertiary)] text-center -mt-2">
          Opens your messaging app. You press send.
        </p>

        {inCooldown && (
          <p className="type-footnote text-[var(--text-secondary)] text-center">
            You reminded {firstName} recently. Next one in {cooldownDays} {cooldownDays === 1 ? 'day' : 'days'}.
          </p>
        )}

        {/* Weekly nudge */}
        <section className="glass-flat rounded-[24px] divide-y divide-[var(--border-hairline)]">
          <label htmlFor="consent-toggle" className="flex items-center justify-between gap-3 p-4 min-h-[56px]">
            <span className="min-w-0">
              <span className="block type-subhead text-[var(--text-primary)]">
                {firstName} is okay with reminders
              </span>
              <span className="block type-caption text-[var(--text-secondary)]">
                Only remind people who agreed to it
              </span>
            </span>
            <Switch
              id="consent-toggle"
              checked={consentConfirmed}
              onChange={(v) => {
                setConsentConfirmed(v);
                if (!v) setEnabled(false);
              }}
              disabled={isSettled}
              ariaLabel={`${firstName} is okay with reminders`}
            />
          </label>

          <div
            className={`flex items-center justify-between gap-3 p-4 min-h-[56px] ${
              consentConfirmed && !isSettled ? '' : 'opacity-50 pointer-events-none'
            }`}
          >
            <span className="min-w-0">
              <span className="block type-subhead text-[var(--text-primary)]">Nudge me weekly</span>
              <span className="block type-caption text-[var(--text-secondary)]">
                Sovane tells you when it's time
              </span>
            </span>
            <Switch
              checked={enabled}
              onChange={setEnabled}
              disabled={!consentConfirmed || isSettled}
              ariaLabel="Nudge me weekly"
            />
          </div>

          {enabled && (
            <div className="p-4 space-y-3">
              <div className="grid grid-cols-7 gap-1" role="radiogroup" aria-label="Day">
                {WEEKDAYS.map((day) => {
                  const selected = weekday === day.value;
                  return (
                    <button
                      key={day.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-label={day.full}
                      onClick={() => setWeekday(day.value)}
                      className={`min-h-[44px] rounded-full type-caption font-medium transition-colors ${
                        selected
                          ? 'bg-[var(--text-primary)] text-[var(--bg-base)]'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {day.label.slice(0, 2)}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center justify-between">
                <span className="type-subhead text-[var(--text-primary)]">Time</span>
                <input
                  type="time"
                  value={timeHhmm}
                  onChange={(e) => setTimeHhmm(e.target.value || '10:00')}
                  aria-label="Time"
                  className="min-h-[44px] px-3 rounded-[12px] glass-flat text-[var(--text-primary)] type-subhead font-tabular focus:outline-none"
                />
              </div>
              {timeInQuietHours && (
                <p className="type-caption text-[var(--text-secondary)]">
                  That's late. Nudges wait until 9 am.
                </p>
              )}
            </div>
          )}
        </section>
      </div>
    </BottomSheet>
  );
};
