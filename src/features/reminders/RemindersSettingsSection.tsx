/**
 * Reminders section in Settings: one switch for all reminders, a "check now"
 * button that lists who is due, and the per-loan schedules.
 */

import { getActiveCurrencySymbol } from '@/core/format/currency';
import React, { useState, useEffect } from 'react';
import { ChevronRight } from '@/ui/icons';
import { Button } from '../../ui/button';
import { Switch } from '../../ui/Switch';
import { toast } from '../../ui/useToast';
import { formatIndianDate } from '../../core/format/date';
import { lendingsRepo } from '../../db/repositories/lendings';
import type { LendingWithDetails } from '../../db/types';
import {
  WEEKDAYS,
  type ReminderRule,
} from './reminderEngine';
import { useReminders } from './useReminders';
import { ReminderLogModal } from './ReminderLogModal';
import { LendingReminderSheet } from './LendingReminderSheet';
import type { RemindersSettingsSectionProps } from './types';
import { logWarn } from '@/core/logging';

export const RemindersSettingsSection: React.FC<RemindersSettingsSectionProps> = ({
  onOpenLendingReminder,
  currencySymbol = getActiveCurrencySymbol(),
}) => {
  const {
    rules,
    stats,
    globalEnabled,
    setGlobalKillSwitch,
    evaluateDue,
    saveRule,
  } = useReminders();

  const [lendingsMap, setLendingsMap] = useState<Record<string, LendingWithDetails>>({});
  const [isLogModalOpen, setIsLogModalOpen] = useState<boolean>(false);
  const [selectedLending, setSelectedLending] = useState<LendingWithDetails | null>(null);
  const [isSheetOpen, setIsSheetOpen] = useState<boolean>(false);
  const [isEvaluating, setIsEvaluating] = useState<boolean>(false);

  // Load all lendings to associate with rules
  useEffect(() => {
    let isMounted = true;
    lendingsRepo
      .getAll()
      .then((allLendings) => {
        if (!isMounted) return;
        const map: Record<string, LendingWithDetails> = {};
        for (const item of allLendings) {
          map[item.id] = item;
        }
        setLendingsMap(map);
      })
      .catch(() => {
        void logWarn('APP', '[RemindersSettingsSection] load lendings error:', { where: 'RemindersSettingsSection.RemindersSettingsSection' });
      });

    return () => {
      isMounted = false;
    };
  }, [rules]);

  // Handle global kill switch toggle
  const handleToggleGlobal = async (nextState: boolean) => {
    try {
      await setGlobalKillSwitch(nextState);
      if (nextState) {
        toast.success('Reminders on');
      } else {
        toast.show('Reminders off', { variant: 'info' });
      }
    } catch (err: any) {
      toast.error("Couldn't change that. Try again.");
    }
  };

  // List who is due right now; the user sends each one themselves.
  const handleEvaluateNow = async () => {
    setIsEvaluating(true);
    try {
      const results = await evaluateDue();
      const due = results.filter((r) => r.actionTaken === 'due');
      if (due.length === 0) {
        toast.info('Nobody to remind right now');
        return;
      }
      const first = lendingsMap[due[0].lendingId];
      const others = due.length - 1;
      toast.show(
        others > 0
          ? `${due[0].borrowerName} and ${others} ${others === 1 ? 'other' : 'others'} are due`
          : `${due[0].borrowerName} is due a reminder`,
        {
          variant: 'info',
          action: first
            ? {
                label: 'Open',
                onClick: () => {
                  if (onOpenLendingReminder) onOpenLendingReminder(first);
                  else {
                    setSelectedLending(first);
                    setIsSheetOpen(true);
                  }
                },
              }
            : undefined,
        }
      );
    } catch {
      toast.error("Couldn't check reminders. Try again.");
    } finally {
      setIsEvaluating(false);
    }
  };

  // Open rule edit sheet
  const handleEditRule = (rule: ReminderRule) => {
    const lending = lendingsMap[rule.lending_id];
    if (lending) {
      if (onOpenLendingReminder) {
        onOpenLendingReminder(lending);
      } else {
        setSelectedLending(lending);
        setIsSheetOpen(true);
      }
    } else {
      toast.error('That loan was deleted');
    }
  };

  // Quick toggle active state
  const handleToggleRuleEnabled = async (rule: ReminderRule) => {
    if (rule.consent_confirmed !== 1) {
      toast.error('Mark that they agreed to reminders first');
      return;
    }

    try {
      const nextEnabled = rule.enabled === 1 ? 0 : 1;
      await saveRule({
        ...rule,
        enabled: nextEnabled,
      });
      toast.success(nextEnabled === 1 ? 'Resumed' : 'Paused');
    } catch (err: any) {
      toast.error("Couldn't change that. Try again.");
    }
  };

  return (
    <div className="space-y-4">
      <div className="glass-flat rounded-[24px] divide-y divide-[var(--border-hairline)]">
        <div className="flex items-center justify-between gap-3 p-4 min-h-[56px]">
          <span className="min-w-0">
            <span className="block type-subhead text-[var(--text-primary)]">Loan reminders</span>
            <span className="block type-caption text-[var(--text-secondary)]">
              {globalEnabled
                ? 'At most one a week per person, never at night'
                : 'Off. No one will be nudged.'}
            </span>
          </span>
          <Switch
            checked={globalEnabled}
            onChange={handleToggleGlobal}
            ariaLabel="Loan reminders"
          />
        </div>
        <div className="flex items-center justify-between gap-3 p-4 min-h-[56px]">
          <span className="type-footnote text-[var(--text-secondary)] font-tabular">
            {stats?.activeRules || 0} scheduled · {stats?.totalLogs || 0} sent
          </span>
          <span className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              className="min-h-[44px] px-3 type-footnote"
              onClick={() => setIsLogModalOpen(true)}
            >
              History
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="min-h-[44px] px-3 type-footnote whitespace-nowrap"
              onClick={handleEvaluateNow}
              disabled={isEvaluating || !globalEnabled}
              isLoading={isEvaluating}
            >
              Check now
            </Button>
          </span>
        </div>
      </div>

      {rules.length === 0 ? (
        <p className="type-footnote text-[var(--text-secondary)] text-center px-6">
          To set one up, open a loan in Lend and tap Remind.
        </p>
      ) : (
        <div className="glass-flat rounded-[24px] divide-y divide-[var(--border-hairline)] overflow-hidden">
          {rules.map((rule) => {
            const lending = lendingsMap[rule.lending_id];
            const borrowerName = lending?.borrower_name || 'Someone';
            const remainingAmount =
              lending?.remaining_amount !== undefined
                ? lending.remaining_amount
                : lending?.amount || 0;
            const day = WEEKDAYS.find((w) => w.value === rule.weekday);
            const active = rule.enabled === 1 && rule.consent_confirmed === 1;

            return (
              <div key={rule.id} className="flex items-center gap-3 p-4 min-h-[64px]">
                <button
                  type="button"
                  onClick={() => handleEditRule(rule)}
                  className="min-w-0 flex-1 text-left"
                  aria-label={`Edit reminder for ${borrowerName}`}
                >
                  <span className="block type-subhead text-[var(--text-primary)] truncate">
                    {borrowerName}
                    <span className="text-[var(--text-secondary)] font-tabular">
                      {' '}· {currencySymbol}
                      {remainingAmount.toLocaleString(currencySymbol === '₹' ? 'en-IN' : 'en-US')}
                    </span>
                  </span>
                  <span className="block type-caption text-[var(--text-secondary)] truncate font-tabular">
                    {active ? `${day?.full || 'Monday'}s at ${rule.time_hhmm}` : 'Paused'}
                    {rule.last_sent_at
                      ? ` · last sent ${formatIndianDate(rule.last_sent_at, 'medium')}`
                      : ''}
                  </span>
                </button>
                <Switch
                  checked={rule.enabled === 1}
                  onChange={() => handleToggleRuleEnabled(rule)}
                  ariaLabel={`Reminders for ${borrowerName}`}
                />
                <ChevronRight className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />
              </div>
            );
          })}
        </div>
      )}

      {/* Audit History Modal */}
      <ReminderLogModal
        isOpen={isLogModalOpen}
        onClose={() => setIsLogModalOpen(false)}
      />

      {/* Per-lending Reminder Sheet */}
      {selectedLending && (
        <LendingReminderSheet
          isOpen={isSheetOpen}
          onClose={() => {
            setIsSheetOpen(false);
            setSelectedLending(null);
          }}
          lending={selectedLending}
        />
      )}
    </div>
  );
};
