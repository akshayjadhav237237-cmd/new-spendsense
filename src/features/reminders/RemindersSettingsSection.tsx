/**
 * SpendSense v2 - RemindersSettingsSection Component
 * 
 * Global settings section and management hub for lending reminders:
 * - Master global kill switch for all reminders
 * - Ethical policy cards: Quiet hours (21:00 to 09:00), 7-day cooldown, consent gate
 * - Aggregate stats: active schedules, total sent
 * - "View Reminder History" button launching ReminderLogModal
 * - "Evaluate Due Reminders" button to trigger immediate cron evaluation
 * - List of active lending reminder rules with quick edit/view sheet
 * - Liquid Glass styling with tokens and Phosphor icons
 */

import React, { useState, useEffect } from 'react';
import {
  Bell,
  Clock,
  CheckCircle2,
  Moon,
  ArrowsClockwise,
  FileText,
  Calendar,
  WarningCircle,
  CheckCircle,
  Power,
} from '@/ui/icons';
import { Button } from '../../ui/button';
import { EmptyState } from '../../ui/EmptyState';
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

export const RemindersSettingsSection: React.FC<RemindersSettingsSectionProps> = ({
  onOpenLendingReminder,
  currencySymbol = '₹',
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
      .catch((err) => {
        console.warn('[RemindersSettingsSection] load lendings error:', err);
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
        toast.success('Automated reminders resumed');
      } else {
        toast.show('Automated reminders paused', { variant: 'info' });
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update switch');
    }
  };

  // Trigger manual evaluation
  const handleEvaluateNow = async () => {
    setIsEvaluating(true);
    try {
      const results = await evaluateDue();
      const sentCount = results.filter((r) => r.actionTaken === 'sent').length;
      const skippedCount = results.filter((r) => r.actionTaken === 'skipped').length;

      if (sentCount > 0) {
        toast.success(`${sentCount} reminder(s) dispatched`);
      } else if (skippedCount > 0) {
        toast.info(`All ${skippedCount} items paused or not due`);
      } else {
        toast.info('No active rules to evaluate');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to evaluate reminders');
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
      toast.error('Associated loan not found');
    }
  };

  // Quick toggle active state
  const handleToggleRuleEnabled = async (rule: ReminderRule) => {
    if (rule.consent_confirmed !== 1) {
      toast.error('Cannot enable without borrower consent');
      return;
    }

    try {
      const nextEnabled = rule.enabled === 1 ? 0 : 1;
      await saveRule({
        ...rule,
        enabled: nextEnabled,
      });
      toast.success(
        nextEnabled === 1 ? 'Reminder activated' : 'Reminder paused'
      );
    } catch (err: any) {
      toast.error(err?.message || 'Failed to toggle rule');
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Header & Master Kill Switch Card */}
      <div className="p-4 rounded-[24px] border border-[var(--border-hairline)] bg-[var(--bg-glass)] shadow-xs space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-[16px] flex items-center justify-center shrink-0 ${
                globalEnabled
                  ? 'bg-[var(--accent-subtle)] text-[var(--accent)]'
                  : 'bg-[var(--bg-glass-elevated)] text-[var(--text-tertiary)]'
              }`}
            >
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <h3 className="type-headline text-[var(--text-primary)]">
                Lending Reminders
              </h3>
              <p className="type-caption text-[var(--text-secondary)]">
                Ethical weekly nudges
              </p>
            </div>
          </div>

          {/* Master Global Switch */}
          <div className="flex items-center gap-2">
            <Switch
              checked={globalEnabled}
              onChange={handleToggleGlobal}
              ariaLabel="Master Lending Reminders Switch"
            />
          </div>
        </div>

        {/* Global Status Banner */}
        {!globalEnabled && (
          <div className="p-3 rounded-[16px] border border-[var(--semantic-warning)] bg-[var(--semantic-warning-subtle)] text-[var(--semantic-warning)] type-caption flex items-center gap-2">
            <Power className="w-4 h-4 shrink-0" />
            <span>
              All reminders are suspended. No nudges will be dispatched until re-enabled.
            </span>
          </div>
        )}

        {/* Ethical Guardrail Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
          {/* Quiet Hours */}
          <div className="p-2.5 rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)] flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <Moon className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <div className="type-caption font-semibold text-[var(--text-primary)] truncate">
                Quiet Hours
              </div>
              <div className="type-footnote text-[var(--text-secondary)] truncate">
                21:00 – 09:00 IST
              </div>
            </div>
          </div>

          {/* Rate Limit */}
          <div className="p-2.5 rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)] flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-[var(--semantic-success-subtle)] text-[var(--semantic-success)] flex items-center justify-center shrink-0">
              <Clock className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <div className="type-caption font-semibold text-[var(--text-primary)] truncate">
                Cooldown
              </div>
              <div className="type-footnote text-[var(--text-secondary)] truncate">
                Max 1 / 7 days
              </div>
            </div>
          </div>

          {/* Consent Gate */}
          <div className="p-2.5 rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)] flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <CheckCircle2 size={20} />
            </div>
            <div className="min-w-0">
              <div className="type-caption font-semibold text-[var(--text-primary)] truncate">
                Consent
              </div>
              <div className="type-footnote text-[var(--text-secondary)] truncate">
                Mandatory
              </div>
            </div>
          </div>
        </div>

        {/* Quick Stats & Primary Action Buttons */}
        <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-4 type-caption text-[var(--text-secondary)]">
            <div>
              <span className="font-semibold text-[var(--text-primary)] font-tabular">
                {stats?.activeRules || 0}
              </span>{' '}
              Active
            </div>
            <div>•</div>
            <div>
              <span className="font-semibold text-[var(--text-primary)] font-tabular">
                {stats?.totalLogs || 0}
              </span>{' '}
              Sent
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-[38px] type-caption px-3 border-[var(--border-hairline)]"
              onClick={() => setIsLogModalOpen(true)}
            >
              <FileText className="w-3.5 h-3.5 mr-1.5" />
              History
            </Button>

            <Button
              type="button"
              variant="primary"
              className="min-h-[38px] type-caption px-3"
              onClick={handleEvaluateNow}
              disabled={isEvaluating || !globalEnabled}
              isLoading={isEvaluating}
            >
              <ArrowsClockwise className="w-3.5 h-3.5 mr-1.5" />
              Evaluate
            </Button>
          </div>
        </div>
      </div>

      {/* 2. Configured Reminder Schedules List */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <div className="type-caption font-semibold text-[var(--text-secondary)]">
            Schedules ({rules.length})
          </div>
        </div>

        {rules.length === 0 ? (
          <div className="p-6 rounded-[24px] border border-dashed border-[var(--border-hairline)] bg-[var(--bg-glass)] text-center">
            <EmptyState
              icon={<Clock className="w-7 h-7" />}
              title="No Reminders Scheduled"
              description="Open any pending loan from the Lend screen to configure reminders."
            />
          </div>
        ) : (
          <div className="space-y-2">
            {rules.map((rule) => {
              const lending = lendingsMap[rule.lending_id];
              const borrowerName = lending?.borrower_name || 'Borrower';
              const remainingAmount =
                lending?.remaining_amount !== undefined
                  ? lending.remaining_amount
                  : lending?.amount || 0;

              const weekdayObj = WEEKDAYS.find((w) => w.value === rule.weekday);
              const isRuleActive = rule.enabled === 1 && rule.consent_confirmed === 1;

              return (
                <div
                  key={rule.id}
                  className="p-3.5 rounded-[24px] border border-[var(--border-hairline)] bg-[var(--bg-glass)] text-[var(--text-primary)] hover:border-[var(--accent)] transition-colors flex items-center justify-between gap-3"
                >
                  {/* Left: Borrower & Schedule */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <div className="type-body font-semibold text-[var(--text-primary)] truncate">
                        {borrowerName}
                      </div>

                      {/* Status Tag */}
                      <span
                        className={`type-caption font-semibold px-2 py-0.5 rounded-full border inline-flex items-center gap-1 ${
                          isRuleActive
                            ? 'bg-[var(--semantic-success-subtle)] text-[var(--semantic-success)] border-[var(--semantic-success)]'
                            : 'bg-[var(--bg-glass-elevated)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                        }`}
                      >
                        {isRuleActive ? (
                          <CheckCircle className="w-2.5 h-2.5" weight="bold" />
                        ) : (
                          <WarningCircle className="w-2.5 h-2.5" weight="bold" />
                        )}
                        <span>{isRuleActive ? 'Active' : 'Paused'}</span>
                      </span>

                      {rule.consent_confirmed === 1 && (
                        <span className="type-caption text-[var(--text-secondary)] flex items-center gap-0.5">
                          <CheckCircle2 size={20} className="text-[var(--accent)]" />
                          <span>Consent OK</span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 type-footnote text-[var(--text-secondary)] mt-1 font-tabular">
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        <span>Every {weekdayObj?.label || 'Mon'} at {rule.time_hhmm}</span>
                      </span>
                      <span>•</span>
                      <span className="font-medium text-[var(--text-primary)]">
                        {currencySymbol}
                        {remainingAmount.toLocaleString('en-IN')} outstanding
                      </span>
                    </div>

                    {rule.last_sent_at && (
                      <div className="type-caption text-[var(--text-secondary)] mt-0.5 font-tabular">
                        Last sent: {formatIndianDate(rule.last_sent_at, 'medium')}
                      </div>
                    )}
                  </div>

                  {/* Right Actions: Quick toggle & Edit */}
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleRuleEnabled(rule)}
                      className="min-h-[38px] px-2.5 rounded-[16px] border border-[var(--border-hairline)] type-caption font-medium transition-colors bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-glass)]"
                      title={rule.enabled === 1 ? 'Pause' : 'Resume'}
                    >
                      {rule.enabled === 1 ? 'Pause' : 'Resume'}
                    </button>

                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-[38px] type-caption px-3 border-[var(--border-hairline)]"
                      onClick={() => handleEditRule(rule)}
                    >
                      Edit
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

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
