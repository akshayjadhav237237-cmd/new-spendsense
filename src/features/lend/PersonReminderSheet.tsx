/**
 * Remind one person about everything they owe.
 *
 * Pick a tone (reminder, ask when, firm) and a length (just the total, or the
 * total with each loan listed). The message opens in WhatsApp or the SMS app
 * with the text filled in; the user presses send. "Nudge me weekly" puts a
 * notification on the user's own phone on the chosen day.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { ChatCircleDots, Copy, PaperPlaneRight } from '@/ui/icons';
import { BottomSheet } from '../../ui/BottomSheet';
import { Button } from '../../ui/button';
import { Switch } from '../../ui/Switch';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { toast } from '../../ui/useToast';
import { formatFit, roundMoney } from '../../core/format/currency';
import { usePrivacy } from '../../core/privacy';
import { hideAmountsInText } from '../../core/format/hideAmounts';
import { Money } from '../../ui/Money';
import type { LendingWithDetails } from '../../db/types';
import { sendWhatsAppMessage, copyToClipboard } from './reminders';
import { sendViaSms, WEEKDAYS } from '../reminders/reminderEngine';
import {
  REMINDER_TONES,
  REMINDER_LENGTHS,
  buildPersonReminder,
  loadReminderStyle,
  saveReminderStyle,
  openLentLoans,
  remainingOf,
  type ReminderTone,
  type ReminderLength,
} from './personReminder';
import { getNudge, saveNudge, removeNudge } from './nudges';
import { logError } from '@/core/logging';

export interface PersonReminderTarget {
  borrowerId: string;
  name: string;
  phone?: string | null;
  loans: LendingWithDetails[];
}

export interface PersonReminderSheetProps {
  isOpen: boolean;
  onClose: () => void;
  target: PersonReminderTarget;
}

export const PersonReminderSheet: React.FC<PersonReminderSheetProps> = ({ isOpen, onClose, target }) => {
  const initial = useMemo(() => loadReminderStyle(), []);
  const [tone, setTone] = useState<ReminderTone>(initial.tone);
  const [length, setLength] = useState<ReminderLength>(initial.length);
  const [message, setMessage] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [isSending, setIsSending] = useState(false);

  const existingNudge = useMemo(() => getNudge(target.borrowerId), [target.borrowerId]);
  const [nudgeOn, setNudgeOn] = useState<boolean>(Boolean(existingNudge));
  const [weekday, setWeekday] = useState<number>(existingNudge?.weekday ?? 1);
  const [time, setTime] = useState<string>(existingNudge?.time ?? '10:00');

  const open = useMemo(() => openLentLoans(target.loans), [target.loans]);
  const total = useMemo(() => roundMoney(open.reduce((s, l) => s + remainingOf(l), 0)), [open]);
  const { isAmountsHidden, isPeeking } = usePrivacy();
  const first = target.name.trim().split(/\s+/)[0] || 'them';

  useEffect(() => {
    setMessage(buildPersonReminder(target.name, target.loans, tone, length));
    setIsEditing(false);
  }, [target.name, target.loans, tone, length]);

  useEffect(() => {
    saveReminderStyle(tone, length);
  }, [tone, length]);

  const applyNudge = async (on: boolean, day: number, hhmm: string) => {
    try {
      if (!on) {
        await removeNudge(target.borrowerId);
        return;
      }
      const res = await saveNudge({ borrowerId: target.borrowerId, name: target.name, weekday: day, time: hhmm });
      if (res === 'no-permission') {
        setNudgeOn(false);
        toast.error('Allow notifications for Sovane in your phone settings to get nudges');
        return;
      }
      const dayName = WEEKDAYS.find((d) => d.value === day)?.full || 'Monday';
      toast.success(`We'll nudge you every ${dayName} at ${hhmm}`);
    } catch (err) {
      void logError('APP', err, { where: 'PersonReminderSheet.applyNudge' });
      toast.error("Couldn't set the nudge. Try again.");
    }
  };

  const handleWhatsApp = async () => {
    setIsSending(true);
    try {
      await sendWhatsAppMessage({
        phone: target.phone,
        message,
        noPhoneToast: `No number saved for ${first}. Message copied.`,
      });
    } finally {
      setIsSending(false);
    }
  };

  const handleSms = async () => {
    if (!target.phone) {
      const ok = await copyToClipboard(message);
      toast.show(ok ? `No number saved for ${first}. Message copied.` : "Couldn't copy", { variant: 'info' });
      return;
    }
    setIsSending(true);
    try {
      const res = await sendViaSms(target.phone, message);
      if (!res.success) {
        const ok = await copyToClipboard(message);
        toast.show(ok ? `${res.error || "Couldn't open SMS"}. Message copied.` : res.error || "Couldn't open SMS", {
          variant: 'info',
        });
      }
    } finally {
      setIsSending(false);
    }
  };

  const handleCopy = async () => {
    const ok = await copyToClipboard(message);
    if (ok) toast.show('Copied', { variant: 'info' });
    else toast.error("Couldn't copy");
  };

  const toneHint = REMINDER_TONES.find((t) => t.value === tone)?.hint;

  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} title={`Remind ${first}`} maxHeight="92vh">
      <div className="space-y-4 pb-4">
        <div className="text-center pt-1">
          <div className="type-footnote text-[var(--text-secondary)] truncate">
            {target.name} owes you
          </div>
          <div className="type-large-title font-semibold text-[var(--text-primary)] font-tabular">
            <Money amount={total} formatter={formatFit} />
          </div>
          <div className="type-footnote text-[var(--text-tertiary)]">
            {open.length === 1 ? '1 open loan' : `${open.length} open loans`}
          </div>
        </div>

        <div className="space-y-2">
          <span className="block type-footnote text-[var(--text-secondary)] px-1">Tone</span>
          <SegmentedControl
            name="reminder-tone"
            options={REMINDER_TONES.map((t) => ({ value: t.value, label: t.label }))}
            value={tone}
            onChange={setTone}
            size="sm"
          />
          {toneHint && <p className="type-caption text-[var(--text-tertiary)] px-1">{toneHint}</p>}
        </div>

        <div className="space-y-2">
          <span className="block type-footnote text-[var(--text-secondary)] px-1">Length</span>
          <SegmentedControl
            name="reminder-length"
            options={REMINDER_LENGTHS}
            value={length}
            onChange={setLength}
            size="sm"
          />
        </div>

        <section className="glass-flat rounded-[24px] p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="type-footnote text-[var(--text-secondary)]">Message</span>
            <button
              type="button"
              onClick={() => setIsEditing((v) => !v)}
              className="type-footnote text-[var(--accent)] min-h-[44px] min-w-[44px] px-2 -mr-2"
            >
              {isEditing ? 'Done' : 'Edit'}
            </button>
          </div>
          {isEditing ? (
            <textarea
              rows={length === 'detailed' ? 10 : 4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              aria-label="Reminder message"
              className="w-full p-3 rounded-[16px] glass-flat text-[var(--text-primary)] type-subhead leading-relaxed focus:outline-none resize-y"
            />
          ) : (
            <div className="type-subhead text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap select-text max-h-[40vh] overflow-y-auto">
              {isAmountsHidden && !isPeeking ? hideAmountsInText(message) : message}
            </div>
          )}
        </section>

        <div className="grid grid-cols-3 gap-2">
          <Button type="button" variant="secondary" className="min-h-[56px]" onClick={handleWhatsApp} disabled={isSending || total <= 0}>
            <span className="flex flex-col items-center gap-0.5">
              <PaperPlaneRight className="w-5 h-5" />
              <span className="type-caption">WhatsApp</span>
            </span>
          </Button>
          <Button type="button" variant="secondary" className="min-h-[56px]" onClick={handleSms} disabled={isSending || total <= 0}>
            <span className="flex flex-col items-center gap-0.5">
              <ChatCircleDots className="w-5 h-5" />
              <span className="type-caption">SMS</span>
            </span>
          </Button>
          <Button type="button" variant="secondary" className="min-h-[56px]" onClick={handleCopy}>
            <span className="flex flex-col items-center gap-0.5">
              <Copy className="w-5 h-5" />
              <span className="type-caption">Copy</span>
            </span>
          </Button>
        </div>
        <p className="type-caption text-[var(--text-tertiary)] text-center -mt-1">
          Opens your messaging app with the text filled in. You press send.
        </p>

        <section className="glass-flat rounded-[24px] divide-y divide-[var(--border-hairline)]">
          <div className="flex items-center justify-between gap-3 p-4 min-h-[56px]">
            <span className="min-w-0">
              <span className="block type-subhead text-[var(--text-primary)]">Nudge me weekly</span>
              <span className="block type-caption text-[var(--text-secondary)]">
                A notification on your phone when it's time to remind {first}
              </span>
            </span>
            <Switch
              checked={nudgeOn}
              onChange={(v) => {
                setNudgeOn(v);
                void applyNudge(v, weekday, time);
              }}
              disabled={total <= 0}
              ariaLabel="Nudge me weekly"
            />
          </div>

          {nudgeOn && (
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
                      onClick={() => {
                        setWeekday(day.value);
                        void applyNudge(true, day.value, time);
                      }}
                      className={`min-h-[44px] rounded-full type-caption font-medium transition-colors ${
                        selected ? 'bg-[var(--accent)] text-[var(--accent-foreground)]' : 'text-[var(--text-secondary)]'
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
                  value={time}
                  onChange={(e) => {
                    const v = e.target.value || '10:00';
                    setTime(v);
                    void applyNudge(true, weekday, v);
                  }}
                  aria-label="Time"
                  className="min-h-[44px] px-3 rounded-[12px] glass-flat text-[var(--text-primary)] type-subhead font-tabular focus:outline-none"
                />
              </div>
            </div>
          )}
        </section>
      </div>
    </BottomSheet>
  );
};

export default PersonReminderSheet;
